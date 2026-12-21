/** Official CES 2027 pages and campus maps (checked 2026-12-21 on ces.tech "Maps & Locations"). */
export const CES = {
  home: "https://www.ces.tech/",
  maps: "https://www.ces.tech/explore-ces/maps-and-locations/",
  floorplan: "https://exhibitors.ces.tech/8_0/floorplan/",
  pdf: [
    ["LVCC", "https://www.ces.tech/media/1kqatmqa/lvcc-map-ces-2027.pdf"],
    ["Venetian", "https://www.ces.tech/media/nc4b3iqn/venetian-map-ces2027.pdf"],
    ["C Space", "https://www.ces.tech/media/brxhbspe/c-space-map-ces2027.pdf"],
  ] as const,
};

/** The official interactive floor plan with the booth number already typed in its search box. */
export const boothId = (booth?: string) => {
  const b = booth?.trim().toUpperCase();
  return b && /^[A-Z]{0,4}-?\d{2,6}[A-Z]?$/.test(b) ? b : undefined; // e.g. 62939, FL-16; not "미확인"
};
export const boothPlanUrl = (booth?: string) => {
  const b = boothId(booth);
  return b ? `${CES.floorplan}?st=keyword&sv=${encodeURIComponent(b)}` : CES.floorplan;
};
