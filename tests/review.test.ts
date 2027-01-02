import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The trip clock reads localStorage on load.
vi.hoisted(() => {
  const g = globalThis as { localStorage?: unknown };
  if (!g.localStorage || typeof (g.localStorage as Storage).getItem !== "function") g.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});

import { buildDay, idPrefix, normName, recordOnDay, scorable, type ReviewCapture } from "../app/lib/review";
import type { CheckinRow, EvalRow, Seed } from "../app/lib/types";

const co = (id: string, name: string, team: string) => ({ id, name, team, date: "1/7", booth: "1" + id.slice(1) });
const seed = {
  members: [
    { id: "M01", name: "Test A1", team: "A" },
    { id: "M02", name: "Test A2", team: "A" },
    { id: "M04", name: "Test B1", team: "B" },
  ],
  companies: [co("C1", "Test Co One", "A"), co("C2", "Test Co Two", "A"), co("C3", "Test Co Three", "A"), co("C4", "Test Co Four", "B"), co("C5", "Test Co Five", "B")],
  tourCompanies: [
    { id: "T2-1", status: "테크투어", tour: "T2", name: "Test Tour One", booth: "21001" },
    { id: "T2-2", status: "테크투어", tour: "T2", name: "Test Tour Two", booth: "21002" },
  ],
  tours: { T2: { no: "②", date: "1/7", theme: "Test Theme", stops: [] } },
  schedule: [
    { id: "S1", date: "1/7", team: "A", kind: "방문", start: "09:00", minutes: 30, title: "Test Co One", place: "" },
    { id: "S2", date: "1/7", team: "A", kind: "방문", start: "10:00", minutes: 30, title: "Test Co Two", place: "" },
    { id: "S3", date: "1/7", team: "B", kind: "방문", start: "09:30", minutes: 30, title: "Test Co Four", place: "" },
    { id: "S7", date: "1/7", team: "A", kind: "투어", start: "14:00", minutes: 180, title: "단독 테크투어 ② Test Theme", place: "" },
    { id: "X1", date: "1/7", team: "A", kind: "방문", start: "12:30", minutes: 20, title: "Test Booth Found", place: "LVCC North 9876", note: "", edited: { by: "M01", at: 1 } },
    { id: "S9", date: "1/8", team: "A", kind: "방문", start: "09:00", minutes: 30, title: "Test Co Three", place: "" },
  ],
} as unknown as Seed;

// "Has its time come?" depends on today: the evening after the last trip day, whenever the tests run.
beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2027, 0, 10, 6) }));
afterAll(() => void vi.useRealTimers());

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
    expect(a.bundles.map((b) => b.company.id)).toEqual(["C1", "C2", "N-test booth found"]);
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

  it("shows a tech tour with the stops the team left records on", () => {
    const checkins: CheckinRow[] = [{ member: "M01", schedule: "S7", arrive: T(14, 5) }];
    const caps = [rec("1", "M01", T(14, 20), { companyId: "T2-2", kind: "photo" }), rec("2", "M02", T(14, 50), { scheduleId: "S7" })];
    const day = buildDay(seed, "1/7", caps, checkins, {}, undefined, undefined, []);
    const a = day.teams.find((t) => t.team === "A")!;
    expect(a.tours).toHaveLength(1);
    const tour = a.tours[0];
    expect(tour.id).toBe("T2");
    expect(tour.arrive).toBe(T(14, 5));
    expect(tour.stops.map((b) => b.company.id)).toEqual(["T2-2", "T2-1"]);
    expect(tour.stops[0].records).toHaveLength(1);
    expect(tour.records.map((r) => r.member)).toEqual(["M02"]);
    // Tour stops are not company visits of the plan and get no field score.
    expect(a.bundles.some((b) => b.tour)).toBe(false);
    expect(scorable(seed, tour.stops[0])).toBe(false);
  });

  it("gives a visit added on site its own slide, even for a company not in the list", () => {
    const caps = [rec("1", "M02", T(12, 35), { scheduleId: "X1", kind: "photo" })];
    const day = buildDay(seed, "1/7", caps, [], {}, undefined, undefined, []);
    const a = day.teams.find((t) => t.team === "A")!;
    const added = a.bundles.find((b) => b.company.name === "Test Booth Found")!;
    expect(added).toMatchObject({ added: true, adhoc: true, planned: false, booth: "9876" });
    expect(added.records).toHaveLength(1);
    expect(scorable(seed, added)).toBe(false);
    expect(a.planned.some((b) => b.company.name === "Test Booth Found")).toBe(false);
    // With no record at all it is still shown: the team added it because they went there.
    const empty = buildDay(seed, "1/7", [], [], {}, undefined, undefined, []).teams[0];
    expect(empty.bundles.map((b) => b.company.name)).toContain("Test Booth Found");
  });

  it("puts records that only name a company under that company", () => {
    const caps = [
      rec("1", "M01", T(15, 0), { companyName: "Test Co Three" }),
      rec("2", "M04", T(15, 5), { companyName: "Some New Booth" }),
      rec("3", "M04", T(15, 9), { companyName: "some new booth " }),
      rec("4", "M04", T(12, 9), { companyName: "점심", scheduleId: "S-lunch" }),
    ];
    const day = buildDay(seed, "1/7", caps, [], {}, undefined, undefined, []);
    const a = day.teams.find((t) => t.team === "A")!;
    expect(a.bundles.find((b) => b.company.id === "C3")?.records).toHaveLength(1);
    const b = day.teams.find((t) => t.team === "B")!;
    const named = b.bundles.find((x) => x.company.name === "Some New Booth")!;
    expect(named).toMatchObject({ adhoc: true, planned: false });
    expect(named.records).toHaveLength(2);
    // A record made on lunch is not a company.
    expect(day.loose.map((r) => r.id)).toEqual(["0107-M04-x-4"]);
  });

  it("keeps a planned visit taken off the schedule as not visited (unless checked in), and drops an added one taken off", () => {
    const off = (s: Seed["schedule"][number]) => ({ ...s, cancelled: true, edited: { by: "M01", at: 3, from: s } });
    const sSeed = { ...seed, schedule: seed.schedule.map((s) => (s.id === "S2" ? off(s) : s.id === "X1" ? { ...s, cancelled: true } : s)) } as typeof seed;
    const a = buildDay(sSeed, "1/7", [], [], {}, undefined, undefined, []).teams.find((t) => t.team === "A")!;
    const two = a.planned.find((b) => b.company.name === "Test Co Two")!;
    expect(two).toBeDefined();
    expect(two.arrive).toBeUndefined();
    expect(a.bundles.map((b) => b.company.name)).not.toContain("Test Booth Found");
    // A member checked in while another, offline, took it off: the visit stands.
    const checkins: CheckinRow[] = [{ member: "M02", schedule: "S2", arrive: T(10, 0) }];
    const b = buildDay(sSeed, "1/7", [], checkins, {}, undefined, undefined, []).teams.find((t) => t.team === "A")!;
    expect(b.planned.find((x) => x.company.name === "Test Co Two")!.arrive).toBe(T(10, 0));
  });

  it("uses the other team's own schedule changes when given", () => {
    const bSeed = { ...seed, schedule: [...seed.schedule, { id: "X2", date: "1/7", team: "B", kind: "방문", start: "13:00", minutes: 20, title: "Other Team Find", place: "Venetian Hall G 55555", note: "", edited: { by: "M04", at: 2 } }] } as typeof seed;
    const day = buildDay(seed, "1/7", [], [], {}, "M01", "A", [], (t) => (t === "B" ? bSeed : seed));
    expect(day.teams.find((t) => t.team === "B")!.bundles.map((b) => b.company.name)).toContain("Other Team Find");
    expect(day.teams.find((t) => t.team === "A")!.bundles.map((b) => b.company.name)).not.toContain("Other Team Find");
  });

  it("keeps a tour stop apart from a visit of its own, and finds the tour when its title lost the number", () => {
    const edited = { ...seed, schedule: seed.schedule.map((x) => (x.id === "S7" ? { ...x, title: "단독 테크투어" } : x)) } as Seed;
    const caps = [
      rec("1", "M01", T(9, 40), { companyId: "T2-1", kind: "photo" }), // before the tour: a visit of its own
      rec("2", "M01", T(14, 20), { companyId: "T2-1", kind: "photo" }), // on the tour
      rec("3", "M02", T(14, 40), { scheduleId: "S7", companyName: "test  tour two" }), // on the tour, naming a stop
    ];
    const a = buildDay(edited, "1/7", caps, [], {}, undefined, undefined, []).teams.find((t) => t.team === "A")!;
    expect(a.tours).toHaveLength(1);
    const own = a.bundles.find((b) => b.company.id === "T2-1")!;
    expect(own.tour).toBeUndefined();
    expect(own.records.map((r) => r.createdAt)).toEqual([T(9, 40)]);
    const stops = Object.fromEntries(a.tours[0].stops.map((b) => [b.company.id, b.records.length]));
    expect(stops).toEqual({ "T2-1": 1, "T2-2": 1 });
    expect(a.tours[0].records).toEqual([]);
  });

  it("merges a planned company added again on site, and one ad-hoc name typed twice", () => {
    const more = {
      ...seed,
      schedule: [
        ...seed.schedule,
        { id: "X3", date: "1/7", team: "A", kind: "방문", start: "15:00", minutes: 20, title: "Test Co One", place: "", note: "", edited: { by: "M01", at: 3 } },
        { id: "X4", date: "1/7", team: "A", kind: "방문", start: "16:00", minutes: 20, title: "test booth  found", place: "", note: "", edited: { by: "M02", at: 4 } },
      ],
    } as Seed;
    const a = buildDay(more, "1/7", [], [], {}, undefined, undefined, []).teams.find((t) => t.team === "A")!;
    const one = a.bundles.find((b) => b.company.id === "C1")!;
    expect(one).toMatchObject({ planned: true, added: true, start: "09:00" });
    expect(a.bundles.filter((b) => normName(b.company.name) === "test booth found")).toHaveLength(1);
  });

  it("puts a record on the day of its visit, whenever it was made", () => {
    const on = (id: string, more: object) => ["1/7", "1/8"].filter((d) => recordOnDay({ id, member: "M01", ...more }, d, seed));
    expect(on("0107-M01-x-1", {})).toEqual(["1/7"]);
    expect(on("1229-M01-x-1", { scheduleId: "S9" })).toEqual(["1/8"]); // rehearsal at a booth of 1/8
    expect(on("0108-M01-x-1", { scheduleId: "S1" })).toEqual(["1/7", "1/8"]); // added the next morning
    expect(on("1229-M01-x-1", { companyId: "C3" })).toEqual(["1/8"]); // no visit named: the company's planned day
    expect(on("1229-M01-x-1", { companyId: "T2-1" })).toEqual(["1/7"]); // a tour company: the tour's day
    expect(on("1229-M01-x-1", {})).toEqual(["1/7"]); // nothing named: never left out
    expect(on("0111-M01-x-1", {})).toEqual(["1/8"]);
  });

  it("shows a rehearsal photo on the slide of the booth it was taken for", () => {
    const r: ReviewCapture = { id: "1229-M01-abc-0001", member: "M01", kind: "photo", createdAt: Date.UTC(2026, 11, 29, 8), companyId: "C1", scheduleId: "S1", thumb: "data:image/jpeg;base64,AA==" };
    const a = buildDay(seed, "1/7", [r], [], {}, undefined, undefined, []).teams[0];
    expect(a.bundles.find((b) => b.company.id === "C1")!.records.map((x) => x.id)).toEqual([r.id]);
    const t = buildDay(seed, "1/7", [{ ...r, companyId: "T2-1", scheduleId: "S7" }], [], {}, undefined, undefined, []).teams[0];
    expect(t.tours[0].stops[0].records.length).toBe(1);
  });
});
