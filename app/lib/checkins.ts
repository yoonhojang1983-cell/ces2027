// Check-ins at the planned places: "도착했어요" and "마쳤어요" per schedule item. Kept on this phone
// (works offline) and sent to the relay, which shares every member's check-ins with the delegation.
import { useEffect, useRef, useState } from "react";
import { toast } from "../components/ui";
import { getKv, setKv } from "./db";
import { haptic } from "./haptic";
import { useApp } from "./store";
import { enqueue } from "./sync";
import type { ScheduleItem } from "./types";

export type Checks = Record<string, { arrive?: number; leave?: number }>;
export const CHECK_KINDS = new Set(["방문", "필수", "투어", "관람", "공통"]);

export function useChecks() {
  const [checks, setState] = useState<Checks>({});
  const latest = useRef<Checks>({}); // the undo in a toast runs later, after other check-ins
  const setChecks = (c: Checks) => {
    latest.current = c;
    setState(c);
  };
  useEffect(() => {
    getKv<Checks>("myCheckins", {}).then(setChecks);
  }, []);
  async function check(s: ScheduleItem, kind: "arrive" | "leave") {
    const before = latest.current;
    const next = { ...before, [s.id]: { ...before[s.id], [kind]: Date.now() } };
    setChecks(next);
    haptic("success");
    await setKv("myCheckins", next);
    await enqueue("checkin", { schedule: s.id, kind, at: Date.now(), title: s.title, place: s.place }, `${s.title} ${kind === "arrive" ? "도착" : "종료"}`);
    toast(kind === "arrive" ? "도착을 기록했어요. 출장자 6명 모두의 지도에 이 건물로 보여요." : "방문을 마쳤어요.", () => undo(s, before[s.id]));
  }
  /** Take back the check-ins of one item only (other items checked meanwhile stay). */
  async function undo(s: ScheduleItem, prev?: { arrive?: number; leave?: number }) {
    const next = { ...latest.current };
    if (prev) next[s.id] = prev;
    else delete next[s.id];
    setChecks(next);
    await setKv("myCheckins", next);
    await enqueue("checkin", { schedule: s.id, kind: "undo", at: Date.now() }, `${s.title} 되돌리기`);
    if (prev?.arrive) await enqueue("checkin", { schedule: s.id, kind: "arrive", at: prev.arrive, title: s.title, place: s.place }, `${s.title} 도착`);
  }
  return { checks, check, undo };
}


/** Who of my team has arrived at an item (from the relay), me included from this phone. */
export function useTeamChecks(mine: Checks) {
  const { news, seed, me } = useApp();
  const team = new Set((seed?.members ?? []).filter((m) => m.team === me?.team).map((m) => m.id));
  return (scheduleId: string) => {
    // The relay's list, with this phone's own state (it may not have reached the relay yet).
    const ids = new Set((news?.checkins ?? []).filter((c) => c.schedule === scheduleId && team.has(c.member) && c.arrive).map((c) => c.member));
    if (me) {
      if (mine[scheduleId]?.arrive) ids.add(me.id);
      else ids.delete(me.id);
    }
    return { arrived: ids.size, of: team.size, members: [...ids] };
  };
}
