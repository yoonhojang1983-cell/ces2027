// The visit in progress: today's planned place my team arrived at last, while it is not finished.
import { CHECK_KINDS, useChecks, useTeamArrival, type TeamArrival } from "./checkins";
import { useClock } from "./day";
import { companyForItem, daySchedule, endOf } from "./plan";
import { useApp } from "./store";
import { lvNow } from "./time";
import type { Company, ScheduleItem } from "./types";

/** An open visit counts until 90 minutes after the later of its slot's end and the actual arrival. */
export const OPEN_FOR = 90;

/** The team's latest arrival decides: once it is finished, an older visit left open does not come back. */
export function pickVisit(items: ScheduleItem[], arrival: (id: string) => TeamArrival | undefined, nowMinutes: number, minutesOf: (ms: number) => number): ScheduleItem | undefined {
  let last: { item: ScheduleItem; a: TeamArrival } | undefined;
  for (const s of items) {
    if (!CHECK_KINDS.has(s.kind)) continue;
    const a = arrival(s.id);
    if (a && (!last || a.at > last.a.at)) last = { item: s, a };
  }
  if (!last || last.a.left) return undefined;
  const until = Math.max(endOf(last.item), minutesOf(last.a.at)) + OPEN_FOR;
  return nowMinutes > until ? undefined : last.item;
}

export function useVisitNow(): { item: ScheduleItem; company?: Company } | undefined {
  const { seed, me } = useApp();
  const { checks } = useChecks();
  const arrival = useTeamArrival(checks);
  useClock(); // look again as time passes
  if (!seed || !me) return undefined;
  const n = lvNow();
  const item = pickVisit(daySchedule(seed, me.team, n.date), arrival, n.minutes, (ms) => lvNow(ms).minutes);
  return item && { item, company: companyForItem(seed, item) };
}
