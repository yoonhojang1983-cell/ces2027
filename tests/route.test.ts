import { describe, expect, it } from "vitest";
import { dayStops, googleDayUrl, googleGoUrl, walking } from "../app/lib/route";
import type { ScheduleItem, Seed } from "../app/lib/types";

// Made-up schedule (no real plan data in the public repo).
const seed = { places: [{ id: "hotel", kind: "호텔", name: "Test Hotel", osm: "Test Hotel and Casino" }] } as unknown as Seed;
let n = 0;
const item = (start: string, kind: string, title: string, place: string): ScheduleItem => ({ id: String(++n), date: "1/8", team: "A", start, minutes: 30, kind, title, place, note: "" });

describe("day route", () => {
  it("follows the buildings in order and returns to the hotel", () => {
    const items = [
      item("07:50", "이동", "숙소 → LVCC", "CES 셔틀"),
      item("08:30", "방문", "Co1", "LVCC West 3061"),
      item("09:20", "이동", "West Hall → Fontainebleau", "도보"),
      item("09:40", "방문", "Co2", "Fontainebleau FL-16"),
      item("10:35", "이동", "LVCC → Venetian Expo", "CES Tech Express"),
      item("11:00", "방문", "Co3", "Venetian Hall G 62939"),
      item("12:00", "식사", "점심", "Venetian"),
      item("13:00", "방문", "Co4", "부스 미확인"),
      item("18:00", "이동", "Venetian → 숙소", "CES 셔틀"),
    ];
    expect(dayStops(seed, items).map((s) => s.key)).toEqual(["hotel", "lvcc_west", "fb", "venetian", "hotel"]);
  });

  it("keeps a generic LVCC inside the hall already there", () => {
    const items = [item("08:00", "방문", "Co", "LVCC North 10520"), item("12:00", "식사", "점심", "LVCC"), item("13:00", "방문", "Co", "LVCC South 35902")];
    expect(dayStops(seed, items).map((s) => s.key)).toEqual(["hotel", "lvcc_north", "lvcc_south", "hotel"]);
  });

  it("builds Google Maps links by building name", () => {
    const stops = dayStops(seed, [item("08:00", "방문", "Co", "Venetian A–D 50243")]);
    expect(stops[0].query).toBe("Test Hotel and Casino, Las Vegas, NV");
    const day = googleDayUrl(stops);
    expect(day).toContain("origin=Test%20Hotel%20and%20Casino");
    expect(day).toContain("waypoints=Venetian%20Expo%2C%20Las%20Vegas%2C%20NV");
    expect(googleGoUrl(stops[1], false)).toContain("travelmode=driving");
    expect(walking("lvcc_west", "fb")).toBe(true);
    expect(walking("venetian", "lvcc_central")).toBe(false);
  });
});
