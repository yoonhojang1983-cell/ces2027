// The schedule's floor plan shows only the day's own booths and halls. Made-up data (public repo).
import { describe, expect, it, vi } from "vitest";
// The trip clock reads localStorage on load.
vi.hoisted(() => {
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
});
import { boothsIn, dayBooths, referenceCompanies, withDayBooths } from "../app/lib/dayBooths";
import { daySchedule } from "../app/lib/plan";
import type { MapBase, ScheduleItem, Seed } from "../app/lib/types";

let n = 0;
const item = (start: string, kind: string, title: string, place: string, more: Partial<ScheduleItem> = {}): ScheduleItem => ({ id: `S${++n}`, date: "1/6", team: "A", start, minutes: 30, kind, title, place, note: "", ...more });
const at = (hall: string) => [1, 1, hall, 0, "M0,0", ""];
const seed = (schedule: ScheduleItem[]) =>
  ({
    schedule,
    companies: [
      { id: "C1", name: "Alpha", status: "방문", booth: "10001", team: "A" },
      { id: "C2", name: "Beta", status: "선택", booth: "10002", team: "A" },
      { id: "C3", name: "Gamma", status: "방문", booth: "40001", team: "B" },
    ],
    tourCompanies: [
      { id: "T1", name: "Tour One", status: "테크투어", tour: "T1", booth: "20001" },
      { id: "T2", name: "Tour Two", status: "테크투어", tour: "T2", booth: "60001" },
    ],
    tours: { T1: { no: "①", date: "1/6" }, T2: { no: "②", date: "1/7" } },
    booths: { 10001: at("north"), 10002: at("north"), 40001: at("south"), 20001: at("central"), 60001: at("hallg"), 30001: at("south") },
  }) as unknown as Seed;
const of = (s: Seed, base: MapBase | null = null) => {
  const items = daySchedule(s, "A", "1/6");
  return dayBooths(withDayBooths(s, base, items), items, "1/6");
};

describe("dayBooths", () => {
  it("keeps the team's visits and that day's tour, and leaves optional and other teams' booths out", () => {
    const d = of(seed([item("10:00", "방문", "Alpha", "LVCC North 10001"), item("11:00", "방문", "Gamma", "LVCC South 40001", { team: "B" }), item("14:30", "투어", "테크투어 ①", "LVCC Central Hall")]));
    expect(d.order.map((o) => o.booth)).toEqual(["10001"]);
    expect(d.side.map((x) => [x.booth, x.companyId])).toEqual([["20001", "T1"]]);
    expect(d.halls).toEqual(["north", "central"]);
  });
  it("drops a cancelled visit or tour with its hall", () => {
    const d = of(seed([item("10:00", "방문", "Alpha", "LVCC North 10001", { cancelled: true }), item("14:30", "투어", "테크투어 ①", "LVCC", { cancelled: true })]));
    expect(d).toEqual({ order: [], side: [], halls: [], off: [] });
  });
  it("follows a tour moved from another day", () => {
    expect(of(seed([item("14:30", "투어", "테크투어 ②", "Venetian")])).side.map((x) => x.booth)).toEqual(["60001"]);
  });
  it("shows every booth of an item with several, and the numbered one once", () => {
    const d = of(seed([item("10:00", "관람", "대표 부스", "LVCC 10001·30001")]));
    expect(d.order.map((o) => o.booth)).toEqual(["30001"]);
    expect(d.side.map((x) => x.booth)).toEqual(["10001"]);
    expect(d.halls).toEqual(["north", "south"]);
  });
  it("finds a booth added on site on the official plan", () => {
    const base = { dir: { west: [["3001", "New Co", 5, 6, 2, "M5,6"]] } } as unknown as MapBase;
    const d = of(seed([item("10:00", "방문", "New Co", "LVCC West 3001")]), base);
    expect(d.order.map((o) => [o.booth, o.n])).toEqual([["3001", 1]]);
    expect(d.halls).toEqual(["west"]);
  });
  it("finds a tour booth that only the official plan has", () => {
    const s = seed([item("14:30", "투어", "테크투어 ①", "LVCC")]);
    delete s.booths["20001"];
    expect(of(s, { dir: { central: [["20001", "Tour One", 5, 6, 2, "M5,6"]] } } as unknown as MapBase).halls).toEqual(["central"]);
  });
  it("names the visits the floor plan has no place for", () => {
    expect(of(seed([item("09:40", "방문", "Far Co", "Fontainebleau FL-16"), item("10:00", "방문", "Alpha", "LVCC North 10001")])).off.map((s) => s.title)).toEqual(["Far Co"]);
  });
  it("keeps a company on a tour or a visit out of the reference list", () => {
    const s = seed([]);
    s.companies.push({ ...s.companies[1], id: "C4", name: "Tour One" });
    expect(referenceCompanies(s).map((c) => c.name)).toEqual(["Beta"]);
  });
  it("reads booth numbers, never a route number or a move", () => {
    expect(boothsIn("LVCC North 12516·13322")).toEqual(["12516", "13322"]);
    expect(boothsIn("CES 셔틀 Route 3")).toEqual([]);
    expect(of(seed([item("09:00", "이동", "이동", "LVCC North 10001")]))).toEqual({ order: [], side: [], halls: [], off: [] });
  });
});
