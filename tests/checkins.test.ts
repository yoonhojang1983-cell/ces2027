// A team visits booths together: one member's check-in marks the whole team as arrived.
import { describe, expect, it, vi } from "vitest";
vi.mock("../app/lib/store", () => ({ useApp: () => ({}) }));
vi.mock("../app/components/ui", () => ({ toast: () => undefined }));
vi.mock("../app/lib/db", () => ({ getKv: async () => ({}), setKv: async () => undefined }));
vi.mock("../app/lib/sync", () => ({ enqueue: async () => "" }));
vi.mock("../app/lib/haptic", () => ({ haptic: () => undefined }));
import { teamArrival } from "../app/lib/checkins";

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
});
