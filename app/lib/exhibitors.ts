// The full CES 2027 exhibitor directory (about 4,400 companies), kept on the device so a booth that was
// not on the plan can be found by name or booth number, offline too. It comes from the relay as one
// package (action "exhibitors", private) and is fetched again only when seed.exhibitorsV changes.
import { getKv } from "./db";

/** [name, booth, place, CES directory id, other booths (space-separated)] */
export type ExRow = [string, string, string, string, string?];
export interface ExPack {
  at: string; // the day the list was collected (YYYY-MM-DD)
  n: number;
  rows: ExRow[];
}

let cached: Promise<ExPack | null> | null = null;
const listeners = new Set<() => void>();
/** The stored package (or null before the first download). A package is read once; "none yet" is not kept. */
export function loadExhibitors(): Promise<ExPack | null> {
  cached ??= getKv<{ v: string; data: ExPack } | null>("exhibitors", null).then(
    (x) => {
      if (!x?.data?.rows?.length) cached = null;
      return x?.data?.rows?.length ? x.data : null;
    },
    () => {
      cached = null;
      return null;
    },
  );
  return cached;
}
/** A new package was stored: read it again, and tell open screens (the add sheet) to do so. */
export function forgetExhibitors() {
  cached = null;
  for (const f of listeners) f();
}
export function onExhibitors(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** Lower case, letters and digits only (Hangul kept), so "Co., Ltd." and spacing never stop a match. */
export function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9\uac00-\ud7a3]/g, "");
}

export interface ExHit {
  name: string;
  booth: string;
  place: string;
  id?: string;
  /** Other booths of the same exhibitor in the same building (a pavilion often has a row of them). */
  more?: number;
}

// Per package: names reduced by norm() and in lower case, made once (not per keystroke).
const keys = new WeakMap<ExRow[], { n: string[]; low: string[] }>();

/**
 * Up to `limit` matches. A name search gives one hit per building an exhibitor is in (its first booth
 * there, with the count of the others); a booth search gives one hit per booth.
 * Digits only (3 or more): booth numbers that start with them. Otherwise names: those that start with
 * the words typed, then those where a word starts with them, then those that contain them.
 */
export function searchExhibitors(rows: ExRow[], q: string, limit = 8): ExHit[] {
  const raw = q.trim();
  if (!raw) return [];
  const hits: ExHit[] = [];
  const push = (r: ExRow, booth: string) => hits.push({ name: r[0], booth, place: booth === r[1] ? r[2] : placeOfBooth(booth), id: r[3] });
  if (/^\d{3,6}$/.test(raw)) {
    // The booth typed in full first (a 4-digit West Hall booth is also the start of 5-digit ones).
    const exact: ExHit[] = [];
    for (const r of rows) {
      for (const b of [r[1], ...(r[4]?.split(" ") ?? [])]) {
        if (b === raw) exact.push({ name: r[0], booth: b, place: b === r[1] ? r[2] : placeOfBooth(b), id: r[3] });
        else if (b && b.startsWith(raw) && hits.length < limit) push(r, b);
      }
    }
    return [...exact, ...hits].slice(0, limit);
  }
  const k = norm(raw);
  if (k.length < 2) return [];
  let names = keys.get(rows);
  if (!names) keys.set(rows, (names = { n: rows.map((r) => norm(r[0])), low: rows.map((r) => r[0].toLowerCase()) }));
  // Each word typed must start a word of the name (Hangul counts as letters, so no match mid-word).
  const res = raw
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => new RegExp(`(^|[^a-z0-9\uac00-\ud7a3])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const tiers: ExRow[][] = [[], [], []];
  rows.forEach((r, i) => {
    const n = names!.n[i];
    if (n.startsWith(k)) tiers[0].push(r);
    else if (res.every((re) => re.test(names!.low[i]))) tiers[1].push(r);
    else if (n.includes(k)) tiers[2].push(r);
  });
  for (const r of tiers.flat()) {
    const byPlace = new Map<string, ExHit>();
    for (const b of [r[1], ...(r[4]?.split(" ") ?? [])]) {
      const place = b === r[1] ? r[2] : placeOfBooth(b);
      const h = place ? byPlace.get(place) : undefined; // a booth of unknown building stays on its own
      if (h) h.more = (h.more ?? 0) + 1;
      else byPlace.set(place || b, { name: r[0], booth: b, place, id: r[3] });
    }
    hits.push(...byPlace.values());
    if (hits.length >= limit) break;
  }
  return hits.slice(0, limit);
}

/** Building of a booth number (CES 2027 numbering; the same rule as private/build-exhibitors.mjs). */
export function placeOfBooth(booth: string): string {
  if (/^\d{4}$/.test(booth)) return "LVCC West";
  if (!/^\d{5}$/.test(booth)) return "";
  return ({ "1": "LVCC North", "2": "LVCC Central", "3": "LVCC South", "4": "LVCC South", "5": "Venetian A–D", "6": "Venetian Hall G" } as Record<string, string>)[booth[0]] ?? "";
}

/** The exhibitor's page in the official CES directory. */
export function cesExhibitorUrl(id: string) {
  return `https://exhibitors.ces.tech/8_0/exhibitor/exhibitor-details.cfm?exhid=${encodeURIComponent(id)}`;
}
