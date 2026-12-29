// "보낼 기록": everything is written to the device first and sent when the internet is back.
// Each request carries a key; the relay treats a repeated key as the same request, so resending is safe.
import { db, getKv, setKv, type Capture } from "./db";
import { call, RelayError } from "./relay";
import { onMobileData, resizeImage, THUMB_MAX, toBase64 } from "./files";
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

export async function enqueue(action: string, payload: Record<string, unknown>, label: string) {
  const key = uid();
  await db.outbox.add({ key, action, payload, label, createdAt: Date.now(), tries: 0 });
  emit();
  void flush();
  return key;
}

/** Capture id like 0107-M03-k7q-0042: local date, member, a tag for this device, running number. */
export async function nextCaptureId(member: string) {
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
  const [m, d] = lvNow().date.split("/");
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
  await db.captures.update(c.id, patch);
  if (c.state === "sent") {
    await enqueue("capture.update", { id: c.id, companyId: patch.companyId ?? "", companyName: patch.companyName ?? "", memo: patch.memo ?? "" }, "기록 고치기");
  }
  emit();
}

async function sendBlob(c: Capture, blob: Blob, part: "main" | "small" | "original") {
  const total = Math.max(1, Math.ceil(blob.size / CHUNK));
  for (let i = 0; i < total; i++) {
    const data = await toBase64(blob.slice(i * CHUNK, (i + 1) * CHUNK));
    await call("capture.chunk", { id: c.id, part, index: i, total, mime: blob.type, data });
  }
  return total;
}

async function sendCapture(c: Capture) {
  await db.captures.update(c.id, { state: "sending" });
  emit();
  let file: { part: "main" | "small"; bytes: number; chunks: number } | null = null;
  if (c.blob) {
    // Decide once which copy goes first and keep it: a retry on another network sends the same bytes.
    let part = c.sendPart;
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
  const meta = {
    id: c.id, kind: c.kind, createdAt: c.createdAt, companyId: c.companyId, companyName: c.companyName,
    scheduleId: c.scheduleId, memo: c.memo, url: c.url, fileName: c.fileName, mime: c.mime,
    size: file ? c.size || file.bytes : 0, sha256: c.sha256, part: file?.part, bytes: file?.bytes, chunks: file?.chunks,
    // The small preview goes along so the evening briefing can show it on every phone.
    // Cards and receipts keep their preview on the phone only.
    thumb: c.thumb && c.thumb.length <= THUMB_MAX && c.kind !== "card" && c.kind !== "receipt" ? c.thumb : undefined,
  };
  await call("capture.meta", { key: `${c.id}:meta`, capture: meta });
  await db.captures.update(c.id, { state: "sent", sentAt: Date.now(), sendBlob: undefined });
}

async function sendOriginal(c: Capture) {
  if (!c.blob) return;
  const chunks = await sendBlob(c, c.blob, "original");
  await call("capture.meta", { key: `${c.id}:meta-original`, capture: { id: c.id, original: true, sha256: c.sha256, mime: c.mime, fileName: c.fileName, kind: c.kind, bytes: c.blob.size, chunks } });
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
    for (const o of await db.outbox.orderBy("createdAt").toArray()) {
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
        await db.outbox.update(o.key, { tries: o.tries + 1 });
        if (e instanceof RelayError && (e.code === "offline" || e.code === "auth" || e.code === "no_relay")) return;
      }
      emit();
    }
    const pending = await db.captures.where("state").anyOf("waiting", "failed", "sending").toArray();
    for (const c of pending.sort((a, b) => a.createdAt - b.createdAt)) {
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
      const originals = await db.captures.filter((c) => !!c.originalPending && c.state === "sent" && !c.deletedAt).toArray();
      for (const c of originals) {
        try {
          await sendOriginal(c);
        } catch {
          return;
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
  originals: number; // full-size photos waiting for Wi-Fi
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
