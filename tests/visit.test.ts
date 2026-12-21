// The visit in progress follows the team's latest arrival.
import { describe, expect, it, vi } from "vitest";
// The trip clock reads a test offset from localStorage when it loads.
vi.hoisted(() => void ((globalThis as { localStorage?: unknown }).localStorage ??= { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }));
vi.mock("../app/lib/store", () => ({ useApp: () => ({}) }));
vi.mock("../app/components/ui", () => ({ toast: () => undefined }));
vi.mock("../app/lib/db", () => ({ getKv: async () => ({}), setKv: async () => undefined }));
vi.mock("../app/lib/live", () => ({ useLiveQuery: () => undefined }));
vi.mock("../app/lib/sync", () => ({ enqueue: async () => "" }));
vi.mock("../app/lib/haptic", () => ({ haptic: () => undefined }));
vi.mock("../app/lib/day", () => ({ useClock: () => ({ minutes: 0 }) }));
import type { TeamArrival } from "../app/lib/checkins";
import type { ScheduleItem } from "../app/lib/types";
import { pickVisit } from "../app/lib/visit";

const item = (id: string, start: string, minutes = 40, kind = "방문"): ScheduleItem => ({ id, date: "1/7", team: "A", start, minutes, kind, title: id, place: "", note: "" });
const A = item("A", "10:00");
const B = item("B", "10:50");
const lunch = item("L", "12:00", 60, "식사");
const items = [A, B, lunch];
// Arrival times are given in minutes of the day, as ms values the test turns back into minutes.
const min = (ms: number) => ms;
const arrivals = (m: Record<string, TeamArrival>) => (id: string) => m[id];
const at = (arrive: number, left?: number): TeamArrival => ({ at: arrive, by: "M01", mine: true, left });

describe("visit in progress", () => {
  it("is the latest arrival while it is open", () => {
    expect(pickVisit(items, arrivals({ A: at(600) }), 610, min)?.id).toBe("A");
    expect(pickVisit(items, arrivals({ A: at(600, 640), B: at(650) }), 660, min)?.id).toBe("B");
  });
  it("does not fall back to an older visit left open", () => {
    // A was never finished; B was visited after it and finished.
    expect(pickVisit(items, arrivals({ A: at(600), B: at(650, 690) }), 700, min)).toBeUndefined();
  });
  it("keeps a late arrival open from the arrival on", () => {
    // A's slot ended at 10:40 (640); the team arrived at 13:00 (780).
    expect(pickVisit(items, arrivals({ A: at(780) }), 800, min)?.id).toBe("A");
    expect(pickVisit(items, arrivals({ A: at(780) }), 780 + 91, min)).toBeUndefined();
  });
  it("ends an open visit 90 minutes after its slot", () => {
    expect(pickVisit(items, arrivals({ A: at(600) }), 640 + 90, min)?.id).toBe("A");
    expect(pickVisit(items, arrivals({ A: at(600) }), 640 + 91, min)).toBeUndefined();
  });
  it("ignores places that take no check-in", () => {
    expect(pickVisit(items, arrivals({ L: at(720) }), 730, min)).toBeUndefined();
  });
});
