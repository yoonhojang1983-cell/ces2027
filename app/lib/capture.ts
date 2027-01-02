// One-step records: a photo, video, voice memo, text memo, card or document saved straight onto the booth
// being visited, taken here or with the phone's own camera and recorder. (A Tiro link is the evening meeting's.) The file inputs and the sheets live in one host that stays mounted (CaptureHost),
// and the target is fixed at the tap: a visit that ends meanwhile (a teammate's "방문 끝") cannot lose or
// misfile a record.
import { useSyncExternalStore } from "react";
import { clearToast, toast } from "../components/ui";
import { belongsTo, db, type Capture, type CaptureKind } from "./db";
import { DOC_LIMIT, kindOfFile, MEDIA_LIMIT, sha256, thumbnail } from "./files";
import { haptic } from "./haptic";
import type { Group } from "./sort";
import { editCapture, nextCaptureId, saveCapture, trashCaptures } from "./sync";
import { takenAt } from "./taken";
import { isRehearsal } from "./time";

export interface Target {
  companyId?: string;
  companyName?: string;
  scheduleId?: string;
}

export type FileKind = "photo" | "card" | "doc" | "video" | "audio";
/** memo, tiro: text. caption: words for records just saved. audio, video: a file or the recorder. finish: the end
 *  of a visit. sort: files of several booths, to be put on the right ones. */
export type SheetKind = "memo" | "tiro" | "caption" | "audio" | "video" | "finish" | "sort";
export interface SheetState {
  kind: SheetKind;
  target: Target;
  url: string;
  text: string;
  ids?: string[]; // caption: the records it is for
  files?: File[]; // sort: what was picked
  tooBig?: { name: string; size: number }; // video: a picked file that goes through the Drive app instead
  after?: () => void; // runs once the sheet has saved (the visit ends after its closing voice memo)
}
/** What was just taken, for "한 장 더" and a caption. */
export interface Burst {
  kind: FileKind;
  mixed?: boolean; // photos and videos together
  target: Target;
  from: "camera" | "album";
  picks: { ids: string[]; thumb?: string }[]; // in a row for this booth: a caption is for all, an undo for the last
}
/** Files the phone could not store; kept until they are saved or thrown away by hand. */
export interface Failed {
  kind: FileKind;
  target: Target;
  files: File[];
  memo?: string;
}
export interface CaptureState {
  busy: boolean;
  sheet: SheetState | null;
  burst: Burst | null;
  failed: Failed[];
}

let state: CaptureState = { busy: false, sheet: null, burst: null, failed: [] };
const listeners = new Set<() => void>();
export function setCapture(p: Partial<CaptureState>) {
  state = { ...state, ...p };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useCapture = () => useSyncExternalStore(subscribe, () => state);

// The host registers its file inputs here; a tap clicks them within the same user gesture.
type InputName = "camera" | "album" | "cards" | "video" | "audio" | "doc";
export const inputs: Partial<Record<InputName, HTMLInputElement | null>> = {};
interface Pending {
  kind: FileKind;
  target: Target;
  from: "camera" | "album";
  sort?: boolean; // of several booths: shown by booth before they are saved
  after?: () => void; // the visit ends once the recording is in
}
let pending: Pending | null = null;
export const takePending = () => {
  const p = pending;
  pending = null;
  return p;
};
export function pick(kind: FileKind, target: Target, from: "camera" | "album", more: Pick<Pending, "sort" | "after"> = {}) {
  if (state.busy) return;
  pending = { kind, target: { ...target }, from, ...more };
  const name: InputName = kind === "video" || kind === "audio" || kind === "doc" ? kind : from === "camera" ? "camera" : kind === "card" ? "cards" : "album";
  inputs[name]?.click();
}

// A memo being written survives a closed sheet and a page the phone threw away. Cleared at sign-out.
// By company first: the same booth opened from the schedule and from "기록" shares one draft.
const draftKey = (t: Target) => `memoDraft:${t.companyId ? `c:${t.companyId}` : t.scheduleId ? `s:${t.scheduleId}` : `n:${t.companyName ?? ""}`}`;
export const readDraft = (t: Target) => localStorage.getItem(draftKey(t)) ?? "";
export function keepDraft(t: Target, text: string) {
  try {
    if (text.trim()) localStorage.setItem(draftKey(t), text);
    else localStorage.removeItem(draftKey(t));
  } catch {
    /* storage full: the memo is still on the screen */
  }
}

export function openSheet(kind: SheetKind, target: Target, more: Partial<Pick<SheetState, "url" | "text" | "ids" | "after" | "tooBig" | "files">> | null = {}) {
  const text = more?.text ?? (kind === "memo" || kind === "finish" ? readDraft(target) : "");
  setCapture({ burst: null, sheet: { kind, target: { ...target }, url: more?.url ?? "", text, ids: more?.ids, after: more?.after, tooBig: more?.tooBig, files: more?.files } });
}

const DONE: Partial<Record<CaptureKind, string>> = { photo: "사진을", card: "명함을", memo: "메모를", tiro: "회의 녹음 링크를", doc: "문서를", video: "영상을", audio: "음성을" };

/** Saves one record for the target and says so, with an undo (to the trash, restorable for 7 days). */
export async function quickSave(member: string, kind: CaptureKind, t: Target, part: { file?: File; memo?: string; url?: string; at?: number }, quiet = false): Promise<Capture> {
  const { file } = part;
  // Read the bytes now: a picked file on Android can stop being readable later. A long video is not read into
  // memory (a phone may close the app over it): the browser copies it into the database as it stores the record.
  const type = file?.type || "application/octet-stream";
  const blob = file && (file.size > DOC_LIMIT ? file.slice(0, file.size, type) : new Blob([await file.arrayBuffer()], { type }));
  // The moment the file was made, for one brought in from the phone's own apps. Otherwise now (before the preview
  // is made: a video's takes a moment). A picture from before the trip, picked during it on purpose, counts as of now.
  const at = part.at && !isRehearsal(part.at) ? part.at : undefined;
  const createdAt = at ?? Date.now();
  const id = await nextCaptureId(member, at);
  const c: Capture = {
    id,
    kind,
    createdAt,
    member,
    companyId: t.companyId,
    companyName: t.companyName,
    scheduleId: t.scheduleId,
    memo: part.memo?.trim() || undefined,
    url: part.url?.trim() || undefined,
    fileName: file?.name,
    mime: file?.type,
    size: file?.size,
    sha256: blob && blob.size <= DOC_LIMIT ? await sha256(blob).catch(() => undefined) : undefined,
    blob,
    thumb: blob ? await thumbnail(blob) : undefined,
    state: "waiting",
  };
  await saveCapture(c);
  haptic("success");
  if (!quiet) {
    const where = t.companyName ? `${t.companyName}에 ` : "";
    toast(`${where}${DONE[kind] ?? "기록을"} 남겼어요. ${navigator.onLine ? "보내는 중이에요." : "인터넷이 연결되면 보낼게요."}`, () => void undoSaved([id]));
  }
  return c;
}

export const undoSaved = (ids: string[]) => trashCaptures(ids);

/** Takes back the latest pick of the bar; the ones before it stay. */
export async function undoPick(b: Burst) {
  const picks = b.picks.slice(0, -1);
  setCapture({ burst: picks.length ? { ...b, picks } : null });
  await undoSaved(b.picks[b.picks.length - 1].ids);
}

/** One caption for the records just saved. */
export async function captionSaved(ids: string[], memo: string) {
  for (const c of await db.captures.bulkGet(ids)) if (c) await editCapture(c, { companyId: c.companyId, companyName: c.companyName, memo: memo.trim() || undefined });
}

const sameTarget = (a: Target, b: Target) => a.scheduleId === b.scheduleId && a.companyId === b.companyId && a.companyName === b.companyName;

/** Files the app can send; a larger one goes through the Drive app. */
export const limitOf = (kind: CaptureKind) => (kind === "doc" || kind === "card" ? DOC_LIMIT : MEDIA_LIMIT);
export const fits = (kind: CaptureKind, size: number) => size <= limitOf(kind);
/** "앨범 사진·영상" may hold both; a card or a document stays what the member said it is. */
export const kindFor = (asked: FileKind, f: File): FileKind => (asked === "photo" || asked === "video" ? (kindOfFile(f) === "video" ? "video" : "photo") : asked);

/** Saves picked files one after the other; those that failed are kept so the member can try again. */
export async function saveFiles(member: string, kind: FileKind, target: Target, files: File[], from: "camera" | "album") {
  const before = state.burst;
  setCapture({ busy: true });
  const saved: Capture[] = [];
  const left: Failed[] = [];
  try {
    for (const file of files) {
      const k = kindFor(kind, file);
      try {
        saved.push(await quickSave(member, k, target, { file, at: from === "album" && k !== "doc" ? await takenAt(file) : undefined }, true));
      } catch {
        const same = left.find((f) => f.kind === k);
        if (same) same.files.push(file);
        else left.push({ kind: k, target, files: [file] });
      }
    }
  } finally {
    clearToast();
    const kinds = new Set(saved.map((c) => c.kind));
    const row = before && before.kind === kind && sameTarget(before.target, target) ? before.picks : [];
    setCapture({
      busy: false,
      failed: [...state.failed, ...left],
      burst: saved.length ? { kind, mixed: (row.length > 0 && before?.mixed) || [...kinds].some((k) => k !== kind), target, from, picks: [...row, { ids: saved.map((c) => c.id), thumb: saved[saved.length - 1].thumb }] } : left.length ? null : before,
    });
  }
}

/** Is this very file already among the records, or among those of one booth? (The same album picked twice.) */
export async function alreadyKept(files: File[], of?: Target): Promise<Set<File>> {
  const have = new Map<string, string | undefined>();
  await db.captures.each((c) => void (!c.deletedAt && c.fileName && (!of || belongsTo(c, of)) && have.set(`${c.fileName}|${c.size}`, c.sha256)));
  const out = new Set<File>();
  for (const f of files) {
    const key = `${f.name}|${f.size}`;
    // Same name and size but other contents is another file; long videos carry no checksum.
    if (have.has(key) && (!have.get(key) || have.get(key) === (await sha256(f)))) out.add(f);
  }
  return out;
}

/** Files of several booths, each group onto its own. The sheet stays and counts along until all are stored. */
export async function saveGroups(member: string, groups: Group[], onSaved?: (n: number) => void) {
  setCapture({ busy: true, burst: null });
  const ids: string[] = [];
  const left: Failed[] = [];
  const places = new Set<string>();
  let open = 0; // without a company yet
  for (const g of groups) {
    for (const f of g.files) {
      try {
        ids.push((await quickSave(member, f.kind, g.target, { file: f.file, at: f.at }, true)).id);
        onSaved?.(ids.length);
        if (g.target.companyName) places.add(g.target.companyName);
        else open++;
      } catch {
        left.push({ kind: f.kind, target: g.target, files: [f.file] });
      }
    }
  }
  setCapture({ busy: false, failed: [...state.failed, ...left], sheet: state.sheet?.kind === "sort" ? null : state.sheet });
  const where = places.size > 1 ? `${places.size}개사에 나눠 ` : places.size && !open ? `${[...places][0]}에 ` : "";
  if (ids.length) toast(`${ids.length}건을 ${where}담았어요.${open ? ` ${open}건은 기업을 정해 주세요.` : ""}`, () => void undoSaved(ids));
}

/** A recording whose sheet is already closed: the bar offers it again. */
export const keepFailed = (f: Failed) => setCapture({ failed: [...state.failed, f] });

/** "다시 저장": everything that could not be stored, each on its own booth. */
export async function retryFailed(member: string) {
  const list = state.failed;
  const left: Failed[] = [];
  let n = 0;
  setCapture({ busy: true });
  for (const f of list) {
    const files: File[] = [];
    for (const file of f.files) {
      try {
        await quickSave(member, f.kind, f.target, { file, memo: f.memo, at: f.kind === "doc" ? undefined : await takenAt(file) }, true);
        n++;
      } catch {
        files.push(file);
      }
    }
    if (files.length) left.push({ ...f, files });
  }
  setCapture({ busy: false, failed: [...left, ...state.failed.filter((f) => !list.includes(f))] });
  if (n) toast(`${n}건을 저장했어요.`);
}
