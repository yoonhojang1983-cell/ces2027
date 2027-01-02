// Schedule changes made on site. Every change is a row (who, when, what); the latest row per item
// wins. They are shared with the member's own team through the relay and applied on top of the
// seed, so every screen (home, schedule, maps, floor plan) shows the changed day.
import { memoOf } from "./memo";
import type { ScheduleEdit, ScheduleItem } from "./types";

const NO_CHANGE = "변경 없음";

/** The latest change per schedule item, oldest first. */
export function latestEdits(edits: ScheduleEdit[]): ScheduleEdit[] {
  const by = new Map<string, ScheduleEdit>();
  for (const e of [...edits].sort((a, b) => a.at - b.at)) by.set(e.schedule, e);
  return [...by.values()];
}

export function applyEdits(schedule: ScheduleItem[], edits: ScheduleEdit[], team: string, pending: Set<string> = new Set()): ScheduleItem[] {
  // Only my team's changes, and never to another team's own item.
  const other = new Set(schedule.filter((s) => s.team !== team && s.team !== "전체" && s.team !== "전원").map((s) => s.id));
  const last = new Map(latestEdits(edits.filter((e) => e.scope === team && !other.has(e.schedule))).map((e) => [e.schedule, e]));
  if (!last.size) return schedule;
  const out: ScheduleItem[] = [];
  for (const s of schedule) {
    const e = last.get(s.id);
    if (!e || e.reset) {
      out.push(s);
      continue;
    }
    // A "전체" item changed by this team becomes this team's own item.
    const mark = { by: e.by, at: e.at, from: s, pending: pending.has(e.id) };
    if (e.deleted) out.push({ ...s, team, cancelled: true, edited: mark });
    else out.push({ ...s, ...fields(e, s), team, edited: mark });
  }
  // Items a member added (no such id in the plan).
  const known = new Set(schedule.map((s) => s.id));
  for (const e of last.values()) {
    if (known.has(e.schedule) || e.reset || e.deleted || !e.date || !e.start || !e.title || !e.kind) continue;
    out.push({ id: e.schedule, team, ...fields(e), edited: { by: e.by, at: e.at, pending: pending.has(e.id) } } as ScheduleItem);
  }
  return out;
}

/** The other team's schedule as it stands, to look at only: with its changes, without its memos. */
export function otherSchedule(schedule: ScheduleItem[], edits: ScheduleEdit[], team: string): ScheduleItem[] {
  const open = (s: ScheduleItem): ScheduleItem => (memoOf(s) ? { ...s, note: "" } : s);
  return applyEdits(schedule.map(open), edits.map((e) => ({ ...e, note: undefined })), team)
    .filter((s) => s.team === team || s.team === "전체" || s.team === "전원")
    // Only the memo changed: nothing the other team can see did, so no "changed" mark either.
    .map((s) => (s.edited?.from && changeText(s) === NO_CHANGE ? { ...s, edited: undefined } : s));
}

function fields(e: ScheduleEdit, s?: ScheduleItem) {
  // A row with a missing field keeps the planned value rather than breaking the item.
  return { date: e.date || s?.date || "", start: e.start || s?.start || "", minutes: e.minutes ?? s?.minutes ?? 0, kind: e.kind || s?.kind || "방문", title: e.title || s?.title || "", place: e.place ?? s?.place ?? "", note: e.note ?? s?.note ?? "" };
}

/** What changed, in a few words ("시간 09:00→09:15 · 장소"). */
export function changeText(s: ScheduleItem): string {
  const f = s.edited?.from;
  if (s.cancelled) return "취소됨";
  if (!f) return "추가됨";
  const out: string[] = [];
  if (f.date !== s.date) out.push(`날짜 ${f.date}→${s.date}`);
  if (f.start !== s.start) out.push(`시간 ${f.start}→${s.start}`);
  else if (f.minutes !== s.minutes) out.push(`${f.minutes}분→${s.minutes}분`);
  if (f.place !== s.place) out.push("장소");
  if (f.title !== s.title) out.push("이름");
  if (f.note !== s.note) out.push("메모");
  return out.join(" · ") || NO_CHANGE;
}
