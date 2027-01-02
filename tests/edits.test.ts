// Schedule changes made on site: the latest change per item wins, only the own team's changes apply.
import { describe, expect, it } from "vitest";
import { applyEdits, changeText, otherSchedule } from "../app/lib/edits";
import type { ScheduleEdit, ScheduleItem } from "../app/lib/types";

const item = (id: string, start: string, team = "A"): ScheduleItem => ({ id, date: "1/7", team, start, minutes: 40, kind: "방문", title: id, place: "LVCC North 10520", note: "" });
const plan = [item("S1", "09:00"), item("S2", "10:00"), item("S3", "11:00", "전체")];
const e = (p: Partial<ScheduleEdit>): ScheduleEdit => ({ id: Math.random().toString(36), schedule: "S1", scope: "A", by: "M02", at: 1, ...p });

describe("applyEdits", () => {
  it("applies the latest change of my team only", () => {
    const out = applyEdits(plan, [e({ start: "09:30", date: "1/7", kind: "방문", title: "S1", place: "LVCC North 10520", at: 2 }), e({ start: "09:15", date: "1/7", kind: "방문", title: "S1", at: 1 }), e({ start: "08:00", scope: "B", at: 3, date: "1/7", kind: "방문", title: "S1" })], "A");
    expect(out.find((s) => s.id === "S1")?.start).toBe("09:30");
    expect(changeText(out.find((s) => s.id === "S1")!)).toBe("시간 09:00→09:30");
  });
  it("cancels, resets and adds", () => {
    const out = applyEdits(plan, [e({ schedule: "S2", deleted: true, at: 1 }), e({ schedule: "S1", start: "09:30", date: "1/7", kind: "방문", title: "S1", at: 1 }), e({ schedule: "S1", reset: true, at: 2 }), e({ schedule: "X1", start: "12:00", date: "1/7", kind: "식사", title: "점심", at: 3 })], "A");
    expect(out.find((s) => s.id === "S2")?.cancelled).toBe(true);
    expect(out.find((s) => s.id === "S1")?.edited).toBeUndefined();
    expect(out.find((s) => s.id === "X1")).toMatchObject({ team: "A", start: "12:00", title: "점심" });
  });
  it("turns a shared item changed by my team into my team's item", () => {
    const out = applyEdits(plan, [e({ schedule: "S3", start: "11:30", date: "1/7", kind: "방문", title: "S3", at: 1 })], "A");
    expect(out.find((s) => s.id === "S3")).toMatchObject({ team: "A", start: "11:30" });
  });
});

describe("the other team's schedule", () => {
  it("shows its changes, additions and cancellations, without memos and without my team's changes", () => {
    const b = [{ ...item("B1", "09:00", "B"), note: "요청으로 변경" }, item("B2", "10:00", "B"), { ...item("B3", "12:00", "B"), kind: "이동", note: "셔틀 승차장" }];
    const edits = [e({ schedule: "B1", scope: "B", start: "09:45", date: "1/7", kind: "방문", title: "B1", note: "몰래 메모" }), e({ schedule: "B2", scope: "B", deleted: true }), e({ schedule: "X9", scope: "B", start: "15:00", date: "1/7", kind: "방문", title: "새 부스" }), e({ schedule: "S3", scope: "A", start: "08:00", date: "1/7", kind: "방문", title: "S3" })];
    const out = otherSchedule([...plan, ...b], edits, "B");
    expect(out.map((s) => [s.id, s.start, !!s.cancelled, s.note ?? ""])).toEqual([["S3", "11:00", false, ""], ["B1", "09:45", false, ""], ["B2", "10:00", true, ""], ["B3", "12:00", false, "셔틀 승차장"], ["X9", "15:00", false, ""]]);
    expect(changeText(out[1])).toBe("시간 09:00→09:45");
  });
  it("does not mark an item when only the memo changed", () => {
    const b = [{ ...item("B1", "09:00", "B"), note: "옛 메모" }];
    const out = otherSchedule(b, [e({ schedule: "B1", scope: "B", date: "1/7", start: "09:00", minutes: 40, kind: "방문", title: "B1", place: "LVCC North 10520" })], "B");
    expect(out).toMatchObject([{ id: "B1", start: "09:00", note: "" }]);
    expect(out[0].edited).toBeUndefined();
  });
});
