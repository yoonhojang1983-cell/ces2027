// What the schedule's floor plan shows: the booths of one team's day and the halls they are in, nothing else.
// Every other booth is looked up in "참고 부스·공식 지도" (screens/Reference.tsx).
import { allCompanies, boothOrder, NO_BOOTH } from "./plan";
import type { Booth, MapBase, ScheduleItem, Seed } from "./types";

/** All booth numbers written in a place ("LVCC North 12516·13322·11522"). */
export const boothsIn = (place: string) => place.match(/(?<!\d)\d{4,6}(?!\d)/g) ?? [];

/** The seed with the position of these booths added from the official floor plan, when they were not on the plan
 *  (a booth added on site, or one asked for by number). */
export function withBooths(seed: Seed, base: MapBase | null, booths: string[]): Seed {
  const add: Record<string, Booth> = {};
  for (const b of booths) {
    if (seed.booths[b] || add[b]) continue;
    for (const [hall, list] of Object.entries(base?.dir ?? {})) {
      const d = list.find((x) => x[0] === b);
      if (d) {
        add[b] = [d[2], d[3], hall, -1, d[5], d[1]];
        break;
      }
    }
  }
  return Object.keys(add).length ? { ...seed, booths: { ...seed.booths, ...add } } : seed;
}

export const withDayBooths = (seed: Seed, base: MapBase | null, items: ScheduleItem[]) =>
  withBooths(seed, base, [...items.filter((s) => !NO_BOOTH.has(s.kind)).flatMap((s) => boothsIn(s.place)), ...seed.tourCompanies.flatMap((c) => c.booth?.toUpperCase() ?? [])]);

export interface SideBooth {
  booth: string;
  name: string;
  companyId?: string;
  item: ScheduleItem; // the tour or the walk-round it belongs to
}

/** The day's numbered visits, the booths seen along with them (tech tour stops, several booths in one item),
 *  the halls of all of these in the order of the day, and the visits the floor plan has no place for. */
export function dayBooths(seed: Seed, items: ScheduleItem[], date: string) {
  const order = boothOrder(seed, items);
  const numbered = new Set(order.map((o) => o.booth));
  const side: SideBooth[] = [];
  const halls: string[] = [];
  const at = (b: string) => {
    const h = seed.booths[b][2];
    if (!halls.includes(h)) halls.push(h);
  };
  const companies = allCompanies(seed);
  const add = (booth: string, item: ScheduleItem, c?: { id: string; name: string }) => {
    if (!seed.booths[booth]) return;
    at(booth);
    if (numbered.has(booth) || side.some((x) => x.booth === booth)) return;
    side.push({ booth, name: c?.name ?? (seed.booths[booth][5] || `부스 ${booth}`), companyId: c?.id, item });
  };
  for (const s of items) {
    if (NO_BOOTH.has(s.kind)) continue;
    for (const b of boothsIn(s.place)) add(b, s, companies.find((c) => c.booth === b));
    if (s.kind !== "투어") continue;
    // The tour named in the title ("테크투어 ①"), also when it was moved to another day; else that day's tour.
    const tours = Object.entries(seed.tours ?? {});
    const key = (tours.find(([, t]) => t.no && s.title.includes(t.no)) ?? tours.find(([, t]) => t.date === date))?.[0];
    for (const c of seed.tourCompanies) if (key && c.tour === key && c.booth) add(c.booth.toUpperCase(), s, c);
  }
  const off = items.filter((s) => (s.kind === "방문" || s.kind === "필수" || s.kind === "관람") && !boothsIn(s.place).some((b) => seed.booths[b]));
  return { order, side, halls, off };
}

/** Companies looked at in the pre-study that nobody visits: not a planned visit, a tech tour stop or an item of anyone's schedule. */
export function referenceCompanies(seed: Seed) {
  const all = allCompanies(seed);
  const onRoute = (c: { status: string }) => c.status === "방문" || c.status === "테크투어";
  const names = new Set([...all.filter(onRoute).map((c) => c.name), ...seed.schedule.filter((s) => !s.cancelled).map((s) => s.title)]);
  return all.filter((c) => !onRoute(c) && !names.has(c.name));
}
