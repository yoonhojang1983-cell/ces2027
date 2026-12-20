// Schedule changes made on site: the latest change per item wins, only the own team's changes apply.
import { describe, expect, it } from "vitest";
import { applyEdits, changeText } from "../app/lib/edits";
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
