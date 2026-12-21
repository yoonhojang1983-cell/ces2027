import { describe, expect, it } from "vitest";
import { boothId, boothPlanUrl, CES, mapsComplete } from "../app/lib/ces";

describe("CES booth links", () => {
  it("keeps real booth numbers and suite codes", () => {
    expect(boothId("62939")).toBe("62939");
    expect(boothId(" fl-16 ")).toBe("FL-16");
  });
  it("drops values that are not a booth", () => {
    expect(boothId("미확인")).toBeUndefined();
    expect(boothId("")).toBeUndefined();
    expect(boothPlanUrl("미확인")).toBe(CES.floorplan);
  });
  it("prefills the official floor plan search", () => {
    expect(boothPlanUrl("62939")).toBe(`${CES.floorplan}?st=keyword&sv=62939`);
  });
});

describe("stored campus maps", () => {
  const page = { w: 10, h: 10, src: "data:image/webp;base64,AA" };
  const all = CES.pdf.map(([id]) => ({ id, pages: [page] }));
  it("keeps a package only when every map came whole", () => {
    expect(mapsComplete(all)).toBe(true);
    expect(mapsComplete(all.slice(1))).toBe(false);
    expect(mapsComplete(all.map((m, i) => (i ? m : { ...m, pages: [] })))).toBe(false);
    expect(mapsComplete(all.map((m, i) => (i ? m : { ...m, pages: [{ ...page, src: "" }] })))).toBe(false);
    expect(mapsComplete(undefined)).toBe(false);
  });
});
