// A team visits booths together: one member's check-in marks the whole team as arrived.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// The trip clock reads localStorage on load.
vi.hoisted(() => {
  const g = globalThis as { localStorage?: unknown };
  g.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});
vi.mock("../app/lib/store", () => ({ useApp: () => ({}) }));
vi.mock("../app/components/ui", () => ({ toast: () => undefined }));
vi.mock("../app/lib/db", () => ({ getKv: async () => ({}), setKv: async () => undefined }));
vi.mock("../app/lib/sync", () => ({ enqueue: async () => "" }));
vi.mock("../app/lib/haptic", () => ({ haptic: () => undefined }));
import { openVisitOf, teamArrival } from "../app/lib/checkins";
import { TRIP_START } from "../app/lib/time";

// Before the trip, so the small made-up times below are not taken for an old rehearsal.
beforeEach(() => void vi.useFakeTimers().setSystemTime(Date.UTC(2026, 11, 20)));
afterEach(() => void vi.useRealTimers());

const team = new Set(["M01", "M02", "M03"]);
const rows = [
  { member: "M01", schedule: "S1", arrive: 200 },
  { member: "M03", schedule: "S1", arrive: 100 },
  { member: "M04", schedule: "S1", arrive: 50 }, // other team
  { member: "M02", schedule: "S2", arrive: 10 }, // me, as the relay last saw it
];

describe("teamArrival", () => {
  it("takes the first teammate's check-in, never another team's", () => {
    expect(teamArrival(rows, {}, team, "M02", "S1")).toEqual({ at: 100, by: "M03", mine: false, left: undefined });
  });
  it("shows the same first arrival to everyone, and lets me take back only mine", () => {
    expect(teamArrival(rows, { S1: { arrive: 300 } }, team, "M02", "S1")).toEqual({ at: 100, by: "M03", mine: true, left: undefined });
  });
  it("uses my relay copy on a new phone, but not after I took it back here", () => {
    expect(teamArrival(rows, {}, team, "M02", "S2")).toEqual({ at: 10, by: "M02", mine: true, left: undefined });
    expect(teamArrival(rows, { S2: {} }, team, "M02", "S2")).toBeUndefined();
  });
  it("ends the visit for the team at the first finish after the arrival, ignoring an old one", () => {
    const r = [...rows, { member: "M01", schedule: "S1", leave: 400 }];
    expect(teamArrival(r, { S1: { leave: 90 } }, team, "M02", "S1")?.left).toBe(400);
  });
  it("drops check-ins tried out before the trip once the trip starts, mine and the team's", () => {
    vi.setSystemTime(TRIP_START + 36e5 * 30);
    expect(teamArrival(rows, { S2: { arrive: 20 } }, team, "M02", "S1")).toBeUndefined();
    expect(teamArrival(rows, { S2: { arrive: 20 } }, team, "M02", "S2")).toBeUndefined();
    const now = TRIP_START + 36e5 * 29;
    expect(teamArrival([...rows, { member: "M01", schedule: "S2", arrive: now }], { S2: { arrive: 20, leave: 30 } }, team, "M02", "S2")).toEqual({ at: now, by: "M01", mine: false, left: undefined });
  });
});

describe("openVisitOf (the other team's visit under way)", () => {
  const at = (h: number) => Date.UTC(2027, 0, 7, h + 8); // 7 January, Las Vegas time
  const first = { member: "M01", schedule: "S1", arrive: at(9) };
  beforeEach(() => void vi.setSystemTime(at(12)));
  it("is the latest arrival of the day, until it is finished", () => {
    expect(openVisitOf([first], team)).toBe("S1");
    expect(openVisitOf([first, { member: "M02", schedule: "S2", arrive: at(10) }], team)).toBe("S2");
    expect(openVisitOf([first, { member: "M02", schedule: "S2", arrive: at(10), leave: at(11) }], team)).toBeUndefined();
  });
  it("does not go back to an earlier visit when the later item is no longer on the schedule", () => {
    // X9 was added on site, checked in, then cancelled: only its check-in is left.
    expect(openVisitOf([first, { member: "M02", schedule: "X9", arrive: at(10) }], team)).toBe("X9");
  });
  it("ignores my own team and other days", () => {
    expect(openVisitOf([{ member: "M04", schedule: "S1", arrive: at(9) }, { member: "M01", schedule: "S2", arrive: at(9 - 24) }], team)).toBeUndefined();
  });
});
