// The meeting's re-score: total and grade follow the pre-trip rubric (5 factors × 1–5, × 4; S ≥ 85, A 75–84, B 65–74, C < 65).
import { describe, expect, it, vi } from "vitest";
vi.mock("../app/lib/store", () => ({ useApp: () => ({}) }));
vi.mock("../app/components/ui", () => ({ toast: () => undefined }));
vi.mock("../app/lib/db", () => ({ getKv: async () => ({}), setKv: async () => undefined }));
vi.mock("../app/lib/live", () => ({ useLiveQuery: () => undefined }));
vi.mock("../app/lib/sync", () => ({ enqueue: async () => "" }));
vi.mock("../app/lib/haptic", () => ({ haptic: () => undefined }));
import { FACTORS, gradeOf, totalOf } from "../app/lib/evals";

describe("re-score", () => {
  it("adds five factors and scales to 100", () => {
    expect(FACTORS).toHaveLength(5);
    expect(totalOf([4, 3, 4, 4, 5])).toBe(80);
    expect(totalOf([5, 5, 5, 5, 5])).toBe(100);
    expect(totalOf([1, 1, 1, 1, 1])).toBe(20);
  });

  it("grades at the rubric's boundaries", () => {
    expect([100, 85, 84, 75, 74, 65, 64, 20].map(gradeOf)).toEqual(["S", "S", "A", "A", "B", "B", "C", "C"]);
  });
});

import { pickEval, settledEvals } from "../app/lib/evals";
import type { EvalRow } from "../app/lib/types";

const row = (rev: string, extra: Partial<EvalRow> = {}): EvalRow => ({ team: "A", company: "C001", date: "1/7", f: [4, 3, 4, 4, 5], total: 80, note: "", by: "M01", at: 0, rev, ...extra });

describe("this phone's re-scores against the relay's", () => {
  it("shows a save until the relay holds it, matched by id", () => {
    expect(pickEval(row("r1"), row("r2"))).toMatchObject({ rev: "r2", pending: true });
    expect(pickEval(row("r1"), row("r2", { sent: true }))).toMatchObject({ rev: "r2", pending: false });
    expect(pickEval(row("r2"), row("r2"))?.pending).toBeUndefined();
    // A refused save leaves the agreed score in the list.
    expect(pickEval(row("r1"), row("r2", { refused: true }))?.rev).toBe("r1");
  });

  it("does not trust the phone's clock against the relay's", () => {
    // The relay's row looks newer (a slow phone clock), but this save is still waiting: keep it.
    const local = { "A:C001": row("r2", { at: 1 }) };
    expect(Object.keys(settledEvals(local, [row("r1", { at: 999 })], 50))).toEqual(["A:C001"]);
  });

  it("drops a save the relay holds, or one sent before a news reply that shows a later save", () => {
    expect(settledEvals({ "A:C001": row("r2") }, [row("r2")], 50)).toEqual({});
    expect(settledEvals({ "A:C001": row("r2", { sent: true, sentAt: 40 }) }, [row("r3")], 50)).toEqual({});
    // Sent after the news request started: the reply may simply predate it.
    expect(Object.keys(settledEvals({ "A:C001": row("r2", { sent: true, sentAt: 60 }) }, [row("r1")], 50))).toHaveLength(1);
    // Refused saves stay until saved again.
    expect(Object.keys(settledEvals({ "A:C001": row("r2", { refused: true }) }, [row("r1")], 50))).toHaveLength(1);
  });
});
