// Check-ins at the planned places: "도착했어요" and "마쳤어요" per schedule item. Kept on this phone
// (works offline) and sent to the relay, which shares every member's check-ins with the delegation.
import { useEffect, useRef, useState } from "react";
import { toast } from "../components/ui";
import { getKv, setKv } from "./db";
import { haptic } from "./haptic";
import { useApp } from "./store";
import { enqueue } from "./sync";
import type { CheckinRow, ScheduleItem } from "./types";

/** An item with an empty entry ({}) means "I took my check-in back": my old relay copy no longer counts. */
export type Checks = Record<string, { arrive?: number; leave?: number }>;
export const CHECK_KINDS = new Set(["방문", "필수", "투어", "관람", "공통"]);

export function useChecks() {
  const [checks, setState] = useState<Checks>({});
  const latest = useRef<Checks>({}); // the undo in a toast runs later, after other check-ins
  const loaded = useRef<Promise<Checks> | null>(null);
  const setChecks = (c: Checks) => {
    latest.current = c;
    setState(c);
  };
  // A tap before the saved check-ins are read must not overwrite them.
  const load = () => (loaded.current ??= getKv<Checks>("myCheckins", {}).then((c) => (setChecks({ ...c, ...latest.current }), latest.current)));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function check(s: ScheduleItem, kind: "arrive" | "leave") {
    await load();
    const before = latest.current;
    const at = Date.now();
    // A new arrival starts a new visit: an old "finished" no longer applies.
    const next = { ...before, [s.id]: kind === "arrive" ? { arrive: at } : { ...before[s.id], leave: at } };
    setChecks(next);
    haptic("success");
    await setKv("myCheckins", next);
    await enqueue("checkin", { schedule: s.id, kind, at, title: s.title, place: s.place }, `${s.title} ${kind === "arrive" ? "도착" : "종료"}`);
    toast(kind === "arrive" ? "도착을 기록했어요. 우리 조 모두 이 건물에 있는 것으로 보여요." : "방문을 마쳤어요. 우리 조 모두 마친 것으로 보여요.", () => undo(s, before[s.id]));
  }
  /** Take back the check-ins of one item only (other items checked meanwhile stay). */
  async function undo(s: ScheduleItem, prev?: { arrive?: number; leave?: number }) {
    await load();
    const next = { ...latest.current, [s.id]: prev ?? {} };
    setChecks(next);
    await setKv("myCheckins", next);
    await enqueue("checkin", { schedule: s.id, kind: "undo", at: Date.now() }, `${s.title} 되돌리기`);
    if (prev?.arrive) await enqueue("checkin", { schedule: s.id, kind: "arrive", at: prev.arrive, title: s.title, place: s.place }, `${s.title} 도착`);
  }
  return { checks, check, undo };
}


/** A team visits booths together: the first member to check in marks the whole team as arrived, and the
 *  first "finished" after that ends the visit for the whole team. Everyone sees the same first arrival;
 *  only my own check-in can be taken back from my phone. */
export function useTeamArrival(mine: Checks) {
  const { news, seed, me } = useApp();
  const team = new Set(me?.team ? (seed?.members ?? []).filter((m) => m.team === me.team).map((m) => m.id) : []);
  return (scheduleId: string) => teamArrival(news?.checkins ?? [], mine, team, me?.id, scheduleId);
}

export type TeamArrival = { at: number; by: string; mine: boolean; left?: number };

export function teamArrival(rows: CheckinRow[], mine: Checks, team: Set<string>, meId: string | undefined, scheduleId: string): TeamArrival | undefined {
  // My entry on this phone is the truth about me; without one (new phone, cleared data) the relay copy counts.
  const local = meId ? mine[scheduleId] : undefined;
  const all = rows
    .filter((c) => c.schedule === scheduleId && team.has(c.member) && !(c.member === meId && local))
    .map((c) => ({ member: c.member, arrive: c.arrive, leave: c.leave }));
  if (meId && local) all.push({ member: meId, arrive: local.arrive, leave: local.leave });
  const first = all.filter((c) => c.arrive).sort((a, b) => a.arrive! - b.arrive!)[0];
  if (!first) return undefined;
  const left = all.map((c) => c.leave).filter((l): l is number => !!l && l >= first.arrive!).sort((a, b) => a - b)[0];
  return { at: first.arrive!, by: first.member, mine: all.some((c) => c.member === meId && !!c.arrive), left };
}
