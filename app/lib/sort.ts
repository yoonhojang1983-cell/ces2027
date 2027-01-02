// Files taken with the phone's own camera and recorder at several booths, brought in together: each goes to
// the booth the team stood at when it was made. Arrivals decide; without one, the planned time does.
import { CHECK_KINDS, type TeamArrival } from "./checkins";
import type { FileKind, Target } from "./capture";
import { companyForItem, daySchedule, endOf } from "./plan";
import { lvNow, toMinutes, TRIP_YEAR } from "./time";
import type { ScheduleItem, Seed } from "./types";
import { OPEN_FOR } from "./visit";

export interface Found {
  file: File;
  kind: FileKind;
  at?: number;
  sure?: boolean; // the time was written inside the file
}
export interface Group {
  key: string;
  target: Target;
  how: "arrive" | "plan" | "date" | "none";
  files: Found[];
}

const SLACK = 5; // minutes before the check-in and after the check-out

export function visitAt(at: number, seed: Seed, team: string, arrival: (id: string) => TeamArrival | undefined): { item: ScheduleItem; how: "arrive" | "plan" } | undefined {
  const n = lvNow(at);
  if (n.year !== TRIP_YEAR) return undefined;
  const items = daySchedule(seed, team, n.date).filter((s) => CHECK_KINDS.has(s.kind));
  const been = items
    .map((item) => ({ item, a: arrival(item.id) }))
    .filter((x): x is { item: ScheduleItem; a: TeamArrival } => !!x.a && lvNow(x.a.at).date === n.date)
    .sort((x, y) => x.a.at - y.a.at)
    .map((x, i, all) => {
      const from = lvNow(x.a.at).minutes;
      // Nobody pressed "방문 끝": until the next arrival, at most as long as the app keeps a visit open.
      const open = Math.max(endOf(x.item), from) + OPEN_FOR;
      const next = all[i + 1] ? lvNow(all[i + 1].a.at).minutes : Infinity;
      return { item: x.item, from, to: x.a.left ? (lvNow(x.a.left).date === n.date ? lvNow(x.a.left).minutes : 24 * 60) : Math.min(open, next) };
    });
  // Between two booths close together: the nearer one.
  const gap = (b: (typeof been)[number]) => (n.minutes < b.from ? b.from - n.minutes : n.minutes - b.to);
  const inside = been.filter((b) => b.from <= n.minutes && n.minutes <= b.to).pop() ?? been.filter((b) => gap(b) <= SLACK).sort((a, b) => gap(a) - gap(b))[0];
  if (inside) return { item: inside.item, how: "arrive" };
  // The plan speaks for booths nobody checked in at, or where "도착했어요" was pressed late (within the hour).
  const late = (id: string) => {
    const b = been.find((x) => x.item.id === id);
    return b ? b.from > n.minutes && b.from - n.minutes <= 60 : !arrival(id);
  };
  const plan = items.find((s) => late(s.id) && toMinutes(s.start) <= n.minutes && n.minutes < endOf(s));
  return plan && { item: plan, how: "plan" };
}

/** One group per visit in time order; files of no known visit are split where more than 20 minutes lie between. */
export function groupFiles(found: Found[], seed: Seed, team: string, arrival: (id: string) => TeamArrival | undefined): Group[] {
  const out: Group[] = [];
  let loose: Group | undefined;
  let last = 0;
  for (const f of [...found].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))) {
    const v = f.at ? visitAt(f.at, seed, team, arrival) : undefined;
    if (v) {
      let g = out.find((x) => x.key === v.item.id);
      if (!g) {
        const c = companyForItem(seed, v.item);
        out.push((g = { key: v.item.id, target: { companyId: c?.id, companyName: c?.name ?? v.item.title, scheduleId: v.item.id }, how: v.how, files: [] }));
      }
      if (v.how === "plan") g.how = "plan";
      if (!f.sure) g.how = "date";
      g.files.push(f);
      loose = undefined; // a visit in between: what comes after it is another unknown place
      continue;
    }
    if (!loose || !f.at || f.at - last > 20 * 60_000) {
      const none = f.at ? undefined : out.find((x) => x.key === "none");
      loose = none ?? { key: f.at ? `loose-${f.at}` : "none", target: {}, how: "none", files: [] };
      if (!none) out.push(loose);
    }
    loose.files.push(f);
    last = f.at ?? 0;
  }
  return out;
}
