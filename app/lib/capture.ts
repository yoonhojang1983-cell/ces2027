// One-step records: a photo, card, memo or Tiro link saved straight onto the booth being visited.
// The camera inputs and the memo sheet live in one host that stays mounted (CaptureHost), and the target
// is fixed at the tap: a visit that ends meanwhile (a teammate's "방문 끝") cannot lose or misfile a record.
import { useSyncExternalStore } from "react";
import { toast } from "../components/ui";
import { db, type CaptureKind } from "./db";
import { sha256, thumbnail } from "./files";
import { haptic } from "./haptic";
import { nextCaptureId, saveCapture } from "./sync";

export interface Target {
  companyId?: string;
  companyName?: string;
  scheduleId?: string;
}

export type SheetKind = "memo" | "tiro";
export interface CaptureState {
  busy: boolean;
  sheet: { kind: SheetKind; target: Target; url: string; text: string } | null;
  failed: { kind: CaptureKind; target: Target; file: File } | null; // kept for "다시 저장"
}

let state: CaptureState = { busy: false, sheet: null, failed: null };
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
export const inputs: { camera?: HTMLInputElement | null; album?: HTMLInputElement | null } = {};
let pending: { kind: CaptureKind; target: Target } | null = null;
export const takePending = () => {
  const p = pending;
  pending = null;
  return p;
};
export function pick(kind: "photo" | "card", target: Target, from: "camera" | "album") {
  if (state.busy) return;
  pending = { kind, target: { ...target } };
  (from === "camera" ? inputs.camera : inputs.album)?.click();
}
export function openSheet(kind: SheetKind, target: Target, shared?: { url?: string; text?: string } | null) {
  setCapture({ sheet: { kind, target: { ...target }, url: shared?.url ?? "", text: shared?.text ?? "" } });
}

const DONE: Partial<Record<CaptureKind, string>> = { photo: "사진을", card: "명함을", memo: "메모를", tiro: "녹음 링크를", doc: "문서를", video: "영상 설명을" };

/** Saves one record for the target and says so, with an undo (to the trash, restorable for 7 days). */
export async function quickSave(member: string, kind: CaptureKind, t: Target, part: { file?: File; memo?: string; url?: string }) {
  const { file } = part;
  // Read the bytes now: a picked file on Android can stop being readable later.
  const blob = file ? new Blob([await file.arrayBuffer()], { type: file.type || "application/octet-stream" }) : undefined;
  const id = await nextCaptureId(member);
  await saveCapture({
    id,
    kind,
    createdAt: Date.now(),
    member,
    companyId: t.companyId,
    companyName: t.companyName,
    scheduleId: t.scheduleId,
    memo: part.memo?.trim() || undefined,
    url: part.url?.trim() || undefined,
    fileName: file?.name,
    mime: file?.type,
    size: file?.size,
    sha256: blob ? await sha256(blob) : undefined,
    blob,
    thumb: blob ? await thumbnail(blob) : undefined,
    state: "waiting",
  });
  haptic("success");
  const where = t.companyName ? `${t.companyName}에 ` : "";
  toast(`${where}${DONE[kind] ?? "기록을"} 남겼어요. ${navigator.onLine ? "보내는 중이에요." : "인터넷이 연결되면 보낼게요."}`, () => void db.captures.update(id, { deletedAt: Date.now() }));
  return id;
}

/** Saves a picked photo or card; on failure the file is kept so the member can try again. */
export async function saveFile(member: string, kind: CaptureKind, target: Target, file: File) {
  setCapture({ busy: true, failed: null });
  try {
    await quickSave(member, kind, target, { file });
  } catch {
    setCapture({ failed: { kind, target, file } });
  } finally {
    setCapture({ busy: false });
  }
}
