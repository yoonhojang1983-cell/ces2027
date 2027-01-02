// Check-ins at the planned places: "도착했어요" and "마쳤어요" per schedule item. Kept on this phone
// (works offline) and sent to the relay, which shares every member's check-ins with the delegation.
import { toast } from "../components/ui";
import { getKv, setKv } from "./db";
import { haptic } from "./haptic";
import { useLiveQuery } from "./live";
import { useApp } from "./store";
import { enqueue } from "./sync";
import { isRehearsal, lvNow } from "./time";
import type { CheckinRow, ScheduleItem } from "./types";

/** An item with an empty entry ({}) means "I took my check-in back": my old relay copy no longer counts. */
export type Checks = Record<string, { arrive?: number; leave?: number }>;
export const CHECK_KINDS = new Set(["방문", "필수", "투어", "관람", "공통"]);

// Every change reads the stored check-ins afresh, one change at a time: a screen opened earlier (or an
// undo in an old toast) never writes back a copy that misses check-ins made meanwhile on another screen.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T,>(fn: () => Promise<T>) => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
};

export function useChecks() {
  // Live: every screen sees a check-in made on any other screen of this phone.
  const checks = useLiveQuery(() => getKv<Checks>("myCheckins", {}), []) ?? {};
  function check(s: ScheduleItem, kind: "arrive" | "leave") {
    haptic("success");
    return serial(async () => {
      const before = await getKv<Checks>("myCheckins", {});
      const at = Date.now();
      // A new arrival starts a new visit: an old "finished" no longer applies.
      await setKv("myCheckins", { ...before, [s.id]: kind === "arrive" ? { arrive: at } : { ...before[s.id], leave: at } });
      await enqueue("checkin", { schedule: s.id, kind, at, title: s.title, place: s.place }, `${s.title} ${kind === "arrive" ? "도착" : "종료"}`);
      const prev = before[s.id];
      toast(kind === "arrive" ? "도착을 기록했어요. 우리 조 모두 이 건물에 있는 것으로 보여요." : "방문을 마쳤어요. 우리 조 모두 마친 것으로 보여요.", () => void undo(s, prev));
    });
  }
  /** Take back the check-ins of one item only (other items checked meanwhile stay). */
  function undo(s: ScheduleItem, prev?: { arrive?: number; leave?: number }) {
    return serial(async () => {
      const cur = await getKv<Checks>("myCheckins", {});
      await setKv("myCheckins", { ...cur, [s.id]: prev ?? {} });
      await enqueue("checkin", { schedule: s.id, kind: "undo", at: Date.now() }, `${s.title} 되돌리기`);
      if (prev?.arrive) await enqueue("checkin", { schedule: s.id, kind: "arrive", at: prev.arrive, title: s.title, place: s.place }, `${s.title} 도착`);
    });
  }
  return { checks, check, undo };
}

/** A team visits booths together: the first member to check in marks the whole team as arrived, and the
 *  first "finished" after that ends the visit for the whole team. Everyone sees the same first arrival;
 *  only my own check-in can be taken back from my phone. */
export function useTeamArrival(mine: Checks, of?: string) {
  const { news, seed, me } = useApp();
  if (of && of !== me?.team) {
    // The other team, as its members reported it; nothing of mine counts there.
    const them = new Set((seed?.members ?? []).filter((m) => m.team === of).map((m) => m.id));
    return (scheduleId: string) => teamArrival(news?.checkins ?? [], {}, them, undefined, scheduleId);
  }
  const team = new Set(me?.team ? (seed?.members ?? []).filter((m) => m.team === me.team).map((m) => m.id) : []);
  return (scheduleId: string) => teamArrival(news?.checkins ?? [], mine, team, me?.id, scheduleId);
}

/** The other team's visit under way, or undefined. */
export function useOtherVisit(of: string): string | undefined {
  const { news, seed } = useApp();
  return openVisitOf(news?.checkins ?? [], new Set((seed?.members ?? []).filter((m) => m.team === of).map((m) => m.id)));
}

/** The team's latest arrival today, unless it is finished. Looked up in the check-ins, not in the day's items:
 *  an item cancelled or moved after the arrival still shows that the team left the earlier place. */
export function openVisitOf(rows: CheckinRow[], team: Set<string>): string | undefined {
  const today = lvNow().date;
  const last = [...new Set(rows.map((r) => r.schedule))]
    .map((id) => ({ id, a: teamArrival(rows, {}, team, undefined, id) }))
    .filter((x) => x.a && lvNow(x.a.at).date === today)
    .sort((x, y) => y.a!.at - x.a!.at)[0];
  return last && !last.a!.left ? last.id : undefined;
}

export type TeamArrival = { at: number; by: string; mine: boolean; left?: number };

export function teamArrival(rows: CheckinRow[], mine: Checks, team: Set<string>, meId: string | undefined, scheduleId: string): TeamArrival | undefined {
  // My entry on this phone is the truth about me; without one (new phone, cleared data) the relay copy counts.
  // A check-in tried out before the trip does not make the booth look visited on the day.
  const own = meId ? mine[scheduleId] : undefined;
  const local = isRehearsal(own?.arrive ?? own?.leave) ? undefined : own;
  const all = rows
    .filter((c) => c.schedule === scheduleId && team.has(c.member) && !isRehearsal(c.arrive ?? c.leave) && !(c.member === meId && local))
    .map((c) => ({ member: c.member, arrive: c.arrive, leave: c.leave }));
  if (meId && local) all.push({ member: meId, arrive: local.arrive, leave: local.leave });
  const first = all.filter((c) => c.arrive).sort((a, b) => a.arrive! - b.arrive!)[0];
  if (!first) return undefined;
  const left = all.map((c) => c.leave).filter((l): l is number => !!l && l >= first.arrive!).sort((a, b) => a - b)[0];
  return { at: first.arrive!, by: first.member, mine: all.some((c) => c.member === meId && !!c.arrive), left };
}
