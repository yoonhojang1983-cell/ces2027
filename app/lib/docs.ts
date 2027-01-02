// The trip documents (the trip plan, the visit plan) kept whole on the device, so they open without internet.
// The seed lists them; each one is fetched once per version and the copy here stays until the new one is complete.
import { db, getKv, setKv } from "./db";
import { call } from "./relay";
import type { TripDoc } from "./types";

export interface DocPage {
  w: number;
  h: number;
  src: string;
}
/** What is stored: the pages with the description they came with (after an update the seed already describes the next version). */
export interface KeptDoc {
  doc: TripDoc;
  pages: DocPage[];
}
export type DocState = "busy" | "failed";

const PRE = "doc:";

export const docWhole = (d: TripDoc, pages: unknown): pages is DocPage[] =>
  Array.isArray(pages) && pages.length === d.pages && pages.every((p) => p && p.w > 0 && p.h > 0 && typeof p.src === "string" && p.src.startsWith("data:image/"));

export const readDoc = (id: string) => getKv<KeptDoc | null>(PRE + id, null);

/** The documents on this device, described as they are here, without their pages. */
export async function keptDocs(): Promise<Record<string, TripDoc>> {
  const index = await getKv<Record<string, TripDoc>>("docs", {});
  const here = new Set(await db.kv.where("key").startsWith(PRE).primaryKeys());
  return Object.fromEntries(Object.entries(index).filter(([id]) => here.has(PRE + id)));
}

const SLOW = 180_000; // a download without an answer for this long is given up, so the next try can start
let last: Promise<unknown> = Promise.resolve();

/**
 * Brings the device in step with the seed's list, one document at a time. `on` hears about each document;
 * `gone` stops it before the next document. Runs wait for each other: a download under way when the app is
 * left and opened again is finished and kept, never started twice. One that fails does not hold up the others.
 */
export function syncDocs(list: TripDoc[], on: (id: string, s: DocState | null) => void, gone: () => boolean): Promise<void> {
  const run = last.then(() => sync(list, on, gone));
  last = run.catch(() => undefined);
  return run;
}

async function sync(list: TripDoc[], on: (id: string, s: DocState | null) => void, gone: () => boolean) {
  if (gone()) return;
  const have = await keptDocs();
  for (const id of Object.keys(have)) {
    if (gone()) return;
    if (!list.some((d) => d.id === id)) await store(id, null);
  }
  for (const d of list) {
    if (gone()) return;
    if (have[d.id]?.v === d.v) {
      on(d.id, null);
      continue;
    }
    on(d.id, "busy");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const r = await Promise.race([call<{ doc: { pages: unknown }; v: string }>("doc", { id: d.id }), new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("slow")), SLOW)))]);
      // Another version than the list names: the package has not reached the relay yet. Tried again next time.
      if (r.v !== d.v || !docWhole(d, r.doc?.pages)) throw new Error("not whole");
      await store(d.id, { doc: d, pages: r.doc.pages });
      on(d.id, null);
    } catch {
      on(d.id, "failed");
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The pages and the index change together: a phone that runs out of room keeps the copy it had. */
async function store(id: string, k: KeptDoc | null) {
  await db.transaction("rw", db.kv, async () => {
    const { [id]: _old, ...rest } = await getKv<Record<string, TripDoc>>("docs", {});
    if (k) await setKv(PRE + id, k);
    else await db.kv.delete(PRE + id);
    await setKv("docs", k ? { ...rest, [id]: k.doc } : rest);
  });
}

/** "2027-01-02" -> "2027. 1. 2." */
export const docDate = (iso: string) => iso.split("-").map((x) => `${Number(x)}.`).join(" ");
export const mb = (bytes: number) => `${Math.max(0.1, bytes / 1024 / 1024).toFixed(1)}MB`;
