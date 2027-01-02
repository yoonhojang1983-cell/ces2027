// "보낼 기록": everything is written to the device first and sent when the internet is back.
// Each request carries a key; the relay treats a repeated key as the same request, so resending is safe.
import { db, getKv, setKv, type Capture } from "./db";
import { call, RelayError } from "./relay";
import { DOC_LIMIT, onMobileData, resizeImage, THUMB_MAX, toBase64, waitsForWifi } from "./files";
import { lvNow } from "./time";
import { toast } from "../components/ui";

const CHUNK = 3 * 1024 * 1024; // bytes per request before base64 (Apps Script request limit is far above this)
const listeners = new Set<() => void>();
export const onSyncChange = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};
const emit = () => listeners.forEach((f) => f());

export const uid = () => crypto.randomUUID();

/** Show a change to the send queue and start sending (for callers that write the queue themselves). */
export function kick() {
  emit();
  void flush();
}

// A re-score's (or a pick's) local copy learns the outcome of its own request (matched by key, never by clock).
const LOCAL_OF: Record<string, string> = { "eval.save": "evalsLocal", "pick.set": "picksLocal" };
async function markEval(action: string, key: string, patch: { sent?: boolean; sentAt?: number; refused?: boolean }) {
  const name = LOCAL_OF[action];
  if (!name) return;
  await db.transaction("rw", db.kv, async () => {
    const local = await getKv<Record<string, { rev?: string }>>(name, {});
    const k = Object.keys(local).find((x) => local[x].rev === key);
    if (k) await setKv(name, { ...local, [k]: { ...local[k], ...patch } });
  });
}

let order = 0;
/** One request of the queue. Written inside the same transaction as the change it reports, so neither can be lost
 *  or overtaken. Two in the same millisecond keep their order. */
function queue(action: string, payload: Record<string, unknown>, label: string) {
  const key = uid();
  order = Math.max(order + 0.001, Date.now());
  return db.outbox.add({ key, action, payload, label, createdAt: order, tries: 0 }).then(() => key);
}
export async function enqueue(action: string, payload: Record<string, unknown>, label: string) {
  const key = await queue(action, payload, label);
  emit();
  void flush();
  return key;
}

/** Capture id like 0107-M03-k7q-0042: local date (of a file brought in later: the day it was made), member, a tag for this device, running number. */
export async function nextCaptureId(member: string, at?: number) {
  const { tag, n } = await db.transaction("rw", db.kv, async () => {
    let tag = await getKv<string>("deviceTag", "");
    if (!tag) {
      tag = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
      await setKv("deviceTag", tag);
    }
    const n = (await getKv<number>("captureSeq", 0)) + 1;
    await setKv("captureSeq", n);
    return { tag, n };
  });
  const [m, d] = (at ? lvNow(at) : lvNow()).date.split("/");
  return `${m.padStart(2, "0")}${d.padStart(2, "0")}-${member}-${tag}-${String(n).padStart(4, "0")}`;
}

/** A new record; `add` refuses to overwrite an existing id. */
export async function saveCapture(c: Capture) {
  await db.captures.add(c);
  emit();
  void flush();
}

/** Change the company or memo of a record; once it is on the server the change is sent too. */
export async function editCapture(c: Capture, patch: Pick<Capture, "companyId" | "companyName" | "memo">) {
  // As it is now, not as the caller last saw it: a record is often being sent while its caption is written.
  await db.transaction("rw", db.captures, db.outbox, async () => {
    const sent = (await db.captures.get(c.id))?.state === "sent";
    await db.captures.update(c.id, patch);
    if (sent) await queue("capture.update", wordsUpdate({ ...c, ...patch }), "기록 고치기");
  });
  kick();
}

/** To the trash and back. A record already sent is hidden (or shown again) for everyone; its file stays in the Drive. */
export async function trashCaptures(ids: string[], on = true) {
  for (const id of ids) {
    await db.transaction("rw", db.captures, db.outbox, async () => {
      const c = await db.captures.get(id);
      await db.captures.update(id, { deletedAt: on ? Date.now() : undefined });
      // Handed over but not answered: the relay may have it, so it is told as well.
      if (c && (c.state === "sent" || c.sentWords)) await queue("capture.update", { id, deleted: on }, on ? "기록 지우기" : "기록 되살리기");
    });
  }
  kick();
}

const wordsUpdate = (c: Pick<Capture, "id" | "companyId" | "companyName" | "memo">) => ({ id: c.id, companyId: c.companyId ?? "", companyName: c.companyName ?? "", memo: c.memo ?? "" });
const wordsOf = (c: Capture) => JSON.stringify([c.companyId ?? "", c.companyName ?? "", c.memo ?? ""]);

async function sendBlob(c: Capture, blob: Blob, part: "main" | "small" | "original") {
  const total = Math.max(1, Math.ceil(blob.size / CHUNK));
  // A long video takes minutes: after a break it goes on with the piece that is next.
  const from = total > 1 ? (await getKv(progressKey(c.id, part), { n: 0, miss: 0 })).n : 0;
  for (let i = Math.min(from, total); i < total; i++) {
    // Something new was recorded: that goes first. Or the phone left the Wi-Fi: the rest waits for the next one.
    if (part === "original" && (again || onMobileData() || waitsForWifi(blob.size))) throw new Yield();
    const data = await toBase64(blob.slice(i * CHUNK, (i + 1) * CHUNK));
    await call("capture.chunk", { id: c.id, part, index: i, total, mime: blob.type, data });
    if (total > 1) await setKv(progressKey(c.id, part), { n: i + 1, miss: 0 });
  }
  return total;
}
class Yield extends Error {}
const progressKey = (id: string, part: string) => `pieces:${id}:${part}`;
/** The relay did not find every piece: it may only be slow to list them, so they are sent again after a second miss. */
async function missed(c: Capture, part: string, e: unknown) {
  if (!(e instanceof RelayError) || (e.code !== "missing_parts" && e.code !== "bad_size")) return;
  const p = await getKv(progressKey(c.id, part), { n: 0, miss: 0 });
  await setKv(progressKey(c.id, part), p.miss || e.code === "bad_size" ? { n: 0, miss: 0 } : { ...p, miss: 1 });
}

async function sendCapture(listed: Capture) {
  const first = await db.captures.get(listed.id);
  if (!first || first.deletedAt) return;
  let c = first;
  await db.captures.update(c.id, { state: "sending" });
  emit();
  let file: { part: "main" | "small"; bytes: number; chunks: number } | null = null;
  // A video or recording that is large, or on mobile data: its preview and words go now, the file afterwards
  // (when Wi-Fi is there). Nothing waits behind it.
  if (c.blob && !c.sendPart && (c.blob.size > DOC_LIMIT || ((c.kind === "video" || c.kind === "audio") && waitsForWifi(c.blob.size)))) {
    c = { ...c, sendPart: "later" };
    await db.captures.update(c.id, { sendPart: "later", originalPending: true });
  }
  if (c.blob && c.sendPart !== "later") {
    // Decide once which copy goes first and keep it: a retry on another network sends the same bytes.
    let part: "main" | "small" | undefined = c.sendPart;
    let body = part === "small" ? c.sendBlob : c.blob;
    if (!part || !body) {
      part = "main";
      body = c.blob;
      if (c.kind === "photo" && onMobileData() && c.blob.size > 1.5 * 1024 * 1024) {
        body = await resizeImage(c.blob, 2048);
        part = "small";
      }
      await db.captures.update(c.id, { sendPart: part, sendBlob: part === "small" ? body : undefined, originalPending: part === "small" });
    }
    file = { part, bytes: body.size, chunks: await sendBlob(c, body, part) };
  }
  // The caption is often written while the file is on its way: send what the record says now.
  const now = await db.captures.get(c.id);
  if (!now || now.deletedAt) return void (await db.captures.update(c.id, { state: "waiting" })); // taken back meanwhile
  c = { ...c, companyId: now.companyId, companyName: now.companyName, memo: now.memo };
  // A first try may have arrived although its answer was lost; the relay keeps those words, so compare with them.
  // After a first try nobody knows which of the words arrived: they are sent once more when the record is in.
  const retry = !!now.sentWords;
  const words = wordsOf(now);
  if (!now.sentWords) await db.captures.update(c.id, { sentWords: words });
  const meta = {
    id: c.id, kind: c.kind, createdAt: c.createdAt, companyId: c.companyId, companyName: c.companyName,
    scheduleId: c.scheduleId, memo: c.memo, url: c.url,
    // The smaller copy of a photo is always a JPEG, whatever the photo was.
    fileName: file?.part === "small" ? (c.fileName ?? "photo").replace(/\.\w+$/, "") + ".jpg" : c.fileName, mime: file?.part === "small" ? "image/jpeg" : c.mime,
    size: file ? c.size || file.bytes : 0, sha256: c.sha256, part: file?.part, bytes: file?.bytes, chunks: file?.chunks,
    // The small preview goes along so the evening briefing can show it on every phone.
    // Cards and receipts keep their preview on the phone only.
    thumb: c.thumb && c.thumb.length <= THUMB_MAX && c.kind !== "card" && c.kind !== "receipt" ? c.thumb : undefined,
  };
  try {
    await call("capture.meta", { key: `${c.id}:meta`, capture: meta });
  } catch (e) {
    if (file) await missed(c, file.part, e);
    throw e;
  }
  if (file) await db.kv.delete(progressKey(c.id, file.part));
  await db.transaction("rw", db.captures, db.outbox, async () => {
    const last = await db.captures.get(c.id);
    await db.captures.update(c.id, { state: "sent", sentAt: Date.now(), sendBlob: undefined, sentWords: undefined });
    if (last && (retry || wordsOf(last) !== words)) await queue("capture.update", wordsUpdate(last), "기록 고치기");
    if (last?.deletedAt) await queue("capture.update", { id: c.id, deleted: true }, "기록 지우기");
  });
  if (await db.outbox.count()) again = true; // those go in the next round of this run
}

async function sendOriginal(c: Capture) {
  if (!c.blob) return;
  const chunks = await sendBlob(c, c.blob, "original");
  try {
    await call("capture.meta", { key: `${c.id}:meta-original`, capture: { id: c.id, original: true, sha256: c.sha256, mime: c.mime, fileName: c.fileName, kind: c.kind, bytes: c.blob.size, chunks } });
  } catch (e) {
    await missed(c, "original", e);
    throw e;
  }
  await db.kv.delete(progressKey(c.id, "original"));
  // The copy on the phone stays: a video shot from inside the app on an iPhone may be in no album.
  await db.captures.update(c.id, { originalPending: false });
}

let running = false;
let again = false;

export async function flush(): Promise<void> {
  if (!navigator.onLine) return;
  if (running) {
    again = true; // something was queued mid-run: go round once more when this run ends
    return;
  }
  running = true;
  again = false;
  try {
    const held = new Set<unknown>(); // a record whose change did not get through: a later one must not overtake it
    for (const o of await db.outbox.orderBy("createdAt").toArray()) {
      if (o.action === "capture.update" && held.has(o.payload.id)) continue;
      try {
        await call(o.action, { ...o.payload, key: o.key });
        await db.outbox.delete(o.key);
        await markEval(o.action, o.key, { sent: true, sentAt: Date.now() });
      } catch (e) {
        // Refused for good (bad data, not allowed): sending it again would never work.
        if (e instanceof RelayError && (e.code === "bad_request" || e.code === "forbidden" || e.code === "conflict")) {
          await db.outbox.delete(o.key);
          await markEval(o.action, o.key, { refused: true });
          if (o.action === "pick.set") toast(`${o.payload.name ?? "기업"} 다시 볼 기술 선택이 반영되지 않았어요. 회의 화면에서 다시 확인해 주세요.`);
          emit();
          continue;
        }
        // Taken back before the relay ever had it: nothing to remove there.
        if (e instanceof RelayError && e.code === "not_found" && o.action === "capture.update" && o.payload.deleted === true && (await db.captures.get(o.payload.id as string))?.state !== "sent") {
          await db.outbox.delete(o.key);
          emit();
          continue;
        }
        await db.outbox.update(o.key, { tries: o.tries + 1 });
        if (o.action === "capture.update") held.add(o.payload.id);
        if (e instanceof RelayError && (e.code === "offline" || e.code === "auth" || e.code === "no_relay")) return;
      }
      emit();
    }
    const pending = await db.captures.where("state").anyOf("waiting", "failed", "sending").toArray();
    // Videos last: a memo or a photo never waits for a large upload.
    const last = (c: Capture) => (c.kind === "video" && c.blob ? 1 : 0);
    for (const c of pending.sort((a, b) => last(a) - last(b) || a.createdAt - b.createdAt)) {
      if (c.deletedAt) continue;
      try {
        await sendCapture(c);
      } catch (e) {
        await db.captures.update(c.id, { state: "failed" });
        if (e instanceof RelayError && (e.code === "offline" || e.code === "auth" || e.code === "no_relay")) return;
      }
      emit();
    }
    if (!onMobileData()) {
      const originals = await db.captures.filter((c) => !!c.originalPending && c.state === "sent" && !c.deletedAt && !(c.blob && waitsForWifi(c.blob.size))).toArray();
      for (const c of originals) {
        try {
          await sendOriginal(c);
        } catch (e) {
          if (e instanceof Yield) break;
          // No internet: later. Any other failure is this file's own and never holds back the next one.
          if (e instanceof RelayError && (e.code === "offline" || e.code === "auth" || e.code === "no_relay")) return;
        }
        emit();
      }
    }
  } finally {
    running = false;
    emit();
  }
  if (again) return flush();
}

export interface SyncState {
  waiting: number; // outbox requests + captures not yet sent
  captures: number;
  sent: number;
  originals: number; // full-size photos, videos and recordings still to go (on mobile data they wait for Wi-Fi)
}

export async function syncState(): Promise<SyncState> {
  const all = await db.captures.filter((c) => !c.deletedAt).toArray();
  const notSent = all.filter((c) => c.state !== "sent").length;
  return {
    waiting: notSent + (await db.outbox.count()),
    captures: all.length,
    sent: all.length - notSent,
    originals: all.filter((c) => c.originalPending).length,
  };
}

let started = false;
export function startSync() {
  if (started) return;
  started = true;
  window.addEventListener("online", () => void flush());
  // Back from the camera or another app: what is waiting goes now, not at the next half minute.
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void flush());
  setInterval(() => void flush(), 30_000);
  void flush();
}
