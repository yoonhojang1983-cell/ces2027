import { describe, expect, it } from "vitest";
import { boothId, boothPlanUrl, CES } from "../app/components/CesLinks";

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
