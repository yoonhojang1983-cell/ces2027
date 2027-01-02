import Dexie, { type Table } from "dexie";

export type CaptureKind = "photo" | "doc" | "card" | "memo" | "video" | "audio" | "tiro" | "receipt";

export interface Capture {
  id: string; // e.g. 0107-M03-k7q-0042 (date, member, device, number); the same id is reused when resending
  kind: CaptureKind;
  createdAt: number;
  member: string;
  companyId?: string;
  companyName?: string;
  scheduleId?: string;
  memo?: string;
  url?: string; // Tiro share link of the evening meeting
  fileName?: string;
  mime?: string;
  size?: number;
  sha256?: string;
  blob?: Blob; // original, kept on the device
  thumb?: string; // small data URL for lists
  state: "waiting" | "sending" | "sent" | "failed";
  originalPending?: boolean; // the resized photo (or only the words of a video or recording) was sent; the file itself follows, on Wi-Fi
  sendPart?: "main" | "small" | "later"; // chosen at the first attempt and kept, so a retry sends the same bytes ("later": no file yet)
  sendBlob?: Blob; // the resized copy, when sendPart is "small"
  sentAt?: number;
  deletedAt?: number; // trash: restorable for 7 days
  sentWords?: string; // company and memo as first handed to the relay; a later change is sent after it
}

export interface Outbox {
  key: string; // idempotency key, the relay treats the same key as one request
  action: string;
  payload: Record<string, unknown>;
  label: string;
  createdAt: number;
  tries: number;
}

export interface Kv {
  key: string;
  value: unknown;
}

class AppDB extends Dexie {
  kv!: Table<Kv, string>;
  outbox!: Table<Outbox, string>;
  captures!: Table<Capture, string>;
  constructor() {
    super("ces2027");
    this.version(1).stores({
      kv: "key",
      outbox: "key, createdAt",
      captures: "id, createdAt, state, companyId",
    });
  }
}

export const db = new AppDB();

/** A visit's records: made on its schedule item, or on its company without naming any visit. Without a
 *  schedule item, everything of the company. */
export function belongsTo(c: Pick<Capture, "scheduleId" | "companyId" | "deletedAt">, t: { scheduleId?: string; companyId?: string }) {
  if (c.deletedAt) return false;
  const company = !!t.companyId && c.companyId === t.companyId;
  if (t.companyId && c.companyId && !company) return false; // moved to another company afterwards
  return t.scheduleId ? c.scheduleId === t.scheduleId || (!c.scheduleId && company) : company;
}

export async function getKv<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setKv(key: string, value: unknown) {
  await db.kv.put({ key, value });
}

/** Sign-out: remove everything personal that this device holds (design 15). */
export async function wipeDevice() {
  await db.delete();
  localStorage.clear();
  sessionStorage.clear();
}
