import { describe, expect, it, vi } from "vitest";

// The trip clock reads localStorage on load.
vi.hoisted(() => {
  const g = globalThis as { localStorage?: unknown };
  if (!g.localStorage || typeof (g.localStorage as Storage).getItem !== "function") g.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});

import { papersView, type Papers } from "../app/lib/papers";

const NOW = Date.UTC(2027, 0, 7, 4); // 1/6 20:00 in Las Vegas
const p = (x: Partial<Papers>): Papers => ({ files: [], ...x });

describe("하루 일지", () => {
  it("goes from open to asked, writing and done", () => {
    expect(papersView("1/6", null, NOW).step).toBe("open");
    const close = { at: NOW - 60_000, by: "M03" };
    expect(papersView("1/6", p({ close }), NOW).step).toBe("asked");
    expect(papersView("1/6", p({ close, state: { state: "writing", at: NOW } }), NOW).step).toBe("writing");
    expect(papersView("1/6", p({ close, state: { state: "done", at: NOW } }), NOW).step).toBe("done");
    expect(papersView("1/6", p({ close, state: { state: "failed", at: NOW } }), NOW).step).toBe("failed");
  });
  it("says so when nobody picked the request up", () => {
    expect(papersView("1/6", p({ close: { at: NOW - 60_000, by: "M03" } }), NOW).line).not.toContain("노트북이 켜져");
    expect(papersView("1/6", p({ close: { at: NOW - 2 * 3600_000, by: "M03" } }), NOW).line).toContain("노트북이 켜져");
  });
  it("stops saying it is being written when a run died", () => {
    const close = { at: NOW - 5 * 3600_000, by: "M03" };
    expect(papersView("1/6", p({ close, state: { state: "writing", at: NOW - 3 * 3600_000 } }), NOW).step).toBe("failed");
  });
  it("shows a new request as asked even with older files, and files without a request as done", () => {
    const files = [{ name: "일지_0106_v1.pdf", version: 1, type: "pdf" as const }];
    expect(papersView("1/6", p({ files, close: { at: NOW, by: "M03" } }), NOW).step).toBe("asked");
    expect(papersView("1/6", p({ files }), NOW).step).toBe("done");
  });
  it("does not promise the timed check before the trip", () => {
    const dec = Date.UTC(2026, 11, 30);
    expect(papersView("1/6", p({ close: { at: dec, by: "M03" } }), dec).line).toContain("연습");
  });
});
