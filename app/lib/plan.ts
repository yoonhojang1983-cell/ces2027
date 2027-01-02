import type { Company, MapBase, Member, ScheduleItem, Seed } from "./types";
import { dateKey, toMinutes, TRIP_FIRST } from "./time";

export function tripDates(seed: Seed) {
  return [...new Set(seed.schedule.map((s) => s.date))].sort((a, b) => dateKey(a) - dateKey(b));
}

export function daySchedule(seed: Seed, team: string, date: string, withCancelled = false): ScheduleItem[] {
  return seed.schedule
    .filter((s) => s.date === date && (s.team === team || s.team === "전체" || s.team === "전원") && (withCancelled || !s.cancelled))
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
}

export const endOf = (s: ScheduleItem) => toMinutes(s.start) + (s.minutes || 0);

/** Which day the Today screen shows: today during the trip, otherwise the first visit day. */
export function focusDate(seed: Seed, today: string, year: number) {
  const dates = tripDates(seed);
  if (year === 2027 && dates.includes(today)) return { date: today, preview: false };
  if (year === 2027 && dateKey(today) > dateKey(dates[dates.length - 1]) && dateKey(today) < 200) return { date: dates[dates.length - 1], preview: true };
  return { date: dates[0] ?? TRIP_FIRST, preview: true };
}

export function nowAndNext(items: ScheduleItem[], minutes: number, preview: boolean) {
  if (preview) return { now: undefined, next: items[0], later: items.slice(1) };
  const now = items.find((s) => toMinutes(s.start) <= minutes && minutes < endOf(s));
  const upcoming = items.filter((s) => toMinutes(s.start) > minutes);
  return { now, next: upcoming[0], later: upcoming.slice(1) };
}

export function boothOf(place: string): string | undefined {
  const m = place.match(/(\d{4,6})\s*$/);
  return m?.[1];
}

export function companyForItem(seed: Seed, s: ScheduleItem): Company | undefined {
  if (s.kind !== "방문" && s.kind !== "필수") return undefined;
  const all = [...seed.companies, ...seed.tourCompanies];
  return all.find((c) => c.name === s.title) ?? all.find((c) => s.title.includes(c.name));
}

export function allCompanies(seed: Seed): Company[] {
  const seen = new Set<string>();
  const out: Company[] = [];
  for (const c of [...seed.companies, ...seed.tourCompanies]) {
    const k = c.name + "|" + c.status;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

export const roleLabel: Record<Member["role"], string> = { lead: "총괄", collector: "일일 취합", member: "조원", admin: "관리자" };
export const canAnnounce = (m: Member | null) => !!m && ["lead", "collector", "admin"].includes(m.role);

// Map coordinates: metres from (lon0, lat0), x east, y south.
export function toXY(base: MapBase, lat: number, lng: number): [number, number] {
  const o = base.mapo;
  return [(lng - o.lon0) * o.kx, (o.lat0 - lat) * o.ky];
}
export function toLatLng(base: MapBase, x: number, y: number): [number, number] {
  const o = base.mapo;
  return [o.lat0 - y / o.ky, o.lon0 + x / o.kx];
}

export function pathBBox(d: string): [number, number, number, number] | undefined {
  const nums = d.match(/-?\d+(\.\d+)?/g)?.map(Number);
  if (!nums || nums.length < 2) return undefined;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    x0 = Math.min(x0, nums[i]); x1 = Math.max(x1, nums[i]);
    y0 = Math.min(y0, nums[i + 1]); y1 = Math.max(y1, nums[i + 1]);
  }
  return [x0, y0, x1, y1];
}

export function buildingCenter(base: MapBase, osmName: string): [number, number] | undefined {
  const b = base.osm.bld.find((x) => x[0] === osmName);
  const bb = b && pathBBox(b[1]);
  return bb ? [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2] : undefined;
}

export function googleWalkUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=walking`;
}

/** Rough check used before sharing a location: inside the contiguous United States. */
export function inUS(lat: number, lng: number) {
  return lat > 24.4 && lat < 49.5 && lng > -125 && lng < -66.8;
}

/** Kinds of items whose place never names a booth to visit (a move, a meal, the wrap-up). */
export const NO_BOOTH = new Set(["이동", "식사", "정리"]);

/**
 * The day's booth visits in order, numbered 1, 2, 3… — the same numbers on the floor plan, in the
 * schedule list and in the booth panel.
 */
export function boothOrder(seed: Seed, items: ScheduleItem[]) {
  const out: { n: number; booth: string; item: ScheduleItem; company?: Company }[] = [];
  for (const s of items) {
    const b = boothOf(s.place);
    if (!b || !seed.booths[b] || NO_BOOTH.has(s.kind)) continue;
    out.push({ n: out.length + 1, booth: b, item: s, company: companyForItem(seed, s) });
  }
  return out;
}
