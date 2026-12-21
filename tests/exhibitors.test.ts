import { describe, expect, it } from "vitest";
import { placeOfBooth, searchExhibitors, type ExRow } from "../app/lib/exhibitors";

// Made-up exhibitors only (tests are public).
const rows: ExRow[] = [
  ["Alpha Test Co., Ltd.", "10101", "LVCC North", "id1"],
  ["Beta Robotics", "50852", "Venetian A–D", "id2", "62901"],
  ["Gamma Alpha Labs", "21000", "LVCC Central", "id3"],
  ["Delta Suites Inc.", "", "Aria Hospitality Suites", "id4"],
  ["Omega-alphabet", "3061", "LVCC West", "id5"],
];

describe("searchExhibitors", () => {
  it("ranks names that start with the query, then word starts, then the rest", () => {
    expect(searchExhibitors(rows, "alpha").map((h) => h.name)).toEqual(["Alpha Test Co., Ltd.", "Gamma Alpha Labs", "Omega-alphabet"]);
  });
  it("ignores punctuation, spacing and case", () => {
    expect(searchExhibitors(rows, "alphatestco")[0].name).toBe("Alpha Test Co., Ltd.");
  });
  it("gives one hit per booth, with the building of each", () => {
    expect(searchExhibitors(rows, "beta")).toEqual([
      { name: "Beta Robotics", booth: "50852", place: "Venetian A–D", id: "id2" },
      { name: "Beta Robotics", booth: "62901", place: "Venetian Hall G", id: "id2" },
    ]);
  });
  it("groups the booths of one exhibitor in the same building", () => {
    const pav: ExRow[] = [["Test Pavilion", "61300", "Venetian Hall G", "p1", "61301 61302 50001"]];
    expect(searchExhibitors(pav, "test pav")).toEqual([
      { name: "Test Pavilion", booth: "61300", place: "Venetian Hall G", id: "p1", more: 2 },
      { name: "Test Pavilion", booth: "50001", place: "Venetian A–D", id: "p1" },
    ]);
    expect(searchExhibitors(pav, "613")).toHaveLength(3);
  });
  it("finds booth numbers by their first digits, other booths included", () => {
    expect(searchExhibitors(rows, "629").map((h) => h.booth)).toEqual(["62901"]);
    expect(searchExhibitors(rows, "101").map((h) => h.name)).toEqual(["Alpha Test Co., Ltd."]);
  });
  it("puts a booth typed in full before the longer booths it starts", () => {
    const west: ExRow[] = [["Aaa Test", "30612", "LVCC South", "w1"], ["Bbb Test", "30615", "LVCC South", "w2"], ["Zzz Test", "3061", "LVCC West", "w3"]];
    expect(searchExhibitors(west, "3061", 2).map((h) => h.booth)).toEqual(["3061", "30612"]);
  });
  it("needs two letters, keeps suites without a booth, and stops at the limit", () => {
    expect(searchExhibitors(rows, "a")).toEqual([]);
    expect(searchExhibitors(rows, "delta")[0]).toMatchObject({ booth: "", place: "Aria Hospitality Suites" });
    expect(searchExhibitors(rows, "a", 1)).toEqual([]);
    expect(searchExhibitors(rows, "al", 2)).toHaveLength(2);
  });
});

describe("placeOfBooth", () => {
  it("follows the CES 2027 numbering", () => {
    expect(["3061", "10520", "21529", "35902", "40708", "50117", "62939", "FL-16"].map(placeOfBooth)).toEqual([
      "LVCC West", "LVCC North", "LVCC Central", "LVCC South", "LVCC South", "Venetian A–D", "Venetian Hall G", "",
    ]);
  });
});
