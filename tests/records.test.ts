import { describe, expect, it } from "vitest";
import { belongsTo } from "../app/lib/db";

describe("which records a booth visit shows", () => {
  const visit = { scheduleId: "S1", companyId: "C1" };
  it("shows records made on the visit, but not one moved to another company afterwards", () => {
    expect(belongsTo({ scheduleId: "S1", companyId: "C1" }, visit)).toBe(true);
    expect(belongsTo({ scheduleId: "S1" }, visit)).toBe(true);
    expect(belongsTo({ scheduleId: "S1", companyId: "C2" }, visit)).toBe(false);
    expect(belongsTo({ scheduleId: "S1", companyId: "C2" }, { scheduleId: "S1" })).toBe(true); // a tour: any company
  });
  it("adds the company's records that name no visit, but not those of another visit", () => {
    expect(belongsTo({ companyId: "C1" }, visit)).toBe(true);
    expect(belongsTo({ companyId: "C1", scheduleId: "S2" }, visit)).toBe(false);
  });
  it("never mixes records without a company into a visit without one", () => {
    expect(belongsTo({}, { scheduleId: "S1" })).toBe(false);
    expect(belongsTo({}, {})).toBe(false);
  });
  it("leaves out deleted records", () => {
    expect(belongsTo({ scheduleId: "S1", deletedAt: 1 }, visit)).toBe(false);
  });
});
