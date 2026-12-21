import { describe, expect, it, vi } from "vitest";

// The trip clock reads localStorage on load.
vi.hoisted(() => {
  const g = globalThis as { localStorage?: unknown };
  if (!g.localStorage || typeof (g.localStorage as Storage).getItem !== "function") g.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});

import { buildDay, idPrefix, type ReviewCapture } from "../app/lib/review";
import type { CheckinRow, EvalRow, Seed } from "../app/lib/types";

const co = (id: string, name: string, team: string) => ({ id, name, team, date: "1/7", booth: "1" + id.slice(1) });
const seed = {
  members: [
    { id: "M01", name: "Test A1", team: "A" },
    { id: "M02", name: "Test A2", team: "A" },
    { id: "M04", name: "Test B1", team: "B" },
  ],
  companies: [co("C1", "Test Co One", "A"), co("C2", "Test Co Two", "A"), co("C3", "Test Co Three", "A"), co("C4", "Test Co Four", "B"), co("C5", "Test Co Five", "B")],
  tourCompanies: [],
  schedule: [
    { id: "S1", date: "1/7", team: "A", kind: "방문", start: "09:00", minutes: 30, title: "Test Co One", place: "" },
    { id: "S2", date: "1/7", team: "A", kind: "방문", start: "10:00", minutes: 30, title: "Test Co Two", place: "" },
    { id: "S3", date: "1/7", team: "B", kind: "방문", start: "09:30", minutes: 30, title: "Test Co Four", place: "" },
    { id: "S9", date: "1/8", team: "A", kind: "방문", start: "09:00", minutes: 30, title: "Test Co Three", place: "" },
  ],
} as unknown as Seed;

const T = (h: number, m: number) => Date.UTC(2027, 0, 7, h + 8, m);
const rec = (id: string, member: string, at: number, more: Partial<ReviewCapture> = {}): ReviewCapture => ({ id: `0107-${member}-x-${id}`, member, kind: "memo", createdAt: at, ...more });

describe("the evening briefing", () => {
  it("makes the date part of a record id", () => {
    expect(idPrefix("1/7")).toBe("0107-");
    expect(idPrefix("12/25")).toBe("1225-");
  });

  it("puts each record under its team and company, in the order the team visited", () => {
    const checkins: CheckinRow[] = [
      { member: "M01", schedule: "S2", arrive: T(10, 5), leave: T(10, 40) },
      { member: "M02", schedule: "S1", arrive: T(9, 2) },
    ];
    const caps = [
      rec("1", "M02", T(10, 10), { companyId: "C2", kind: "photo", thumb: "data:image/jpeg;base64,AA==" }),
      rec("2", "M01", T(9, 10), { companyId: "C1" }),
      rec("3", "M01", T(9, 5), { scheduleId: "S1" }),
      rec("4", "M04", T(9, 40), { companyId: "C4" }),
    ];
    const day = buildDay(seed, "1/7", caps, checkins, {}, undefined, undefined, []);
    const a = day.teams.find((t) => t.team === "A")!;
    expect(a.bundles.map((b) => b.company.id)).toEqual(["C1", "C2"]);
    expect(a.bundles[0].arrive).toBe(T(9, 2));
    expect(a.bundles[0].records.map((r) => r.id)).toEqual(["0107-M01-x-3", "0107-M01-x-2"]);
    expect(a.bundles[1].leave).toBe(T(10, 40));
    const b = day.teams.find((t) => t.team === "B")!;
    expect(b.bundles.map((x) => x.company.id)).toEqual(["C4"]);
    expect(b.planned.map((x) => x.company.id)).toEqual(["C4"]);
    expect(day.loose).toEqual([]);
  });

  it("shows a visit that was not on the plan, and keeps records of no company apart", () => {
    const caps = [rec("1", "M01", T(11, 0), { companyId: "C3" }), rec("2", "M04", T(12, 0), { memo: "unknown booth" })];
    const day = buildDay(seed, "1/7", caps, [], {}, undefined, undefined, []);
    const a = day.teams.find((t) => t.team === "A")!;
    const extra = a.bundles.find((x) => x.company.id === "C3")!;
    expect(extra.planned).toBe(false);
    expect(a.planned.map((x) => x.company.id)).toEqual(["C1", "C2"]);
    expect(day.loose.map((r) => r.member)).toEqual(["M04"]);
  });

  it("counts a company as visited when the team scored it that day, and leaves out cards and receipts", () => {
    const evals = [{ team: "B", company: "C5", date: "1/7", total: 70, f: [3, 3, 3, 3, 3], by: "M04" }] as unknown as EvalRow[];
    const caps = [rec("1", "M04", T(13, 0), { companyId: "C5", kind: "card" as ReviewCapture["kind"] })];
    const day = buildDay(seed, "1/7", caps, [], {}, undefined, undefined, evals);
    const b = day.teams.find((t) => t.team === "B")!;
    expect(b.bundles.map((x) => x.company.id)).toEqual(["C5"]);
    expect(b.bundles[0].records).toEqual([]);
  });

  it("takes this phone's own check-in over the relay copy for me", () => {
    const checkins: CheckinRow[] = [{ member: "M01", schedule: "S1", arrive: T(9, 30) }];
    const day = buildDay(seed, "1/7", [], checkins, { S1: { arrive: T(9, 1) } } as never, "M01", "A", []);
    expect(day.teams[0].bundles[0].arrive).toBe(T(9, 1));
  });
});
