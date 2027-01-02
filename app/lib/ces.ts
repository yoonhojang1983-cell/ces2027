/** Official CES 2027 pages and campus maps (checked 2026-12-21 on ces.tech "Maps & Locations"; `sites` on 2027-01-02). */
export const CES = {
  maps: "https://www.ces.tech/explore-ces/maps-and-locations/",
  floorplan: "https://exhibitors.ces.tech/8_0/floorplan/",
  // [label, what it is for, address]
  sites: [
    ["CES 참가기업 찾기", "기업·제품·분야로 찾는 공식 명단", "https://exhibitors.ces.tech/8_0/explore/exhibitor-gallery.cfm"],
    ["CES 교통 안내", "셔틀·이동 방법", "https://www.ces.tech/attendee-guides/transportation/"],
    ["CES 일정", "기조연설·콘퍼런스 시간표", "https://www.ces.tech/schedule/"],
    ["CES 혁신상", "수상 제품 소개", "https://www.ces.tech/ces-innovation-awards/"],
    ["CES 공식 앱", "앱 내려받기 안내", "https://www.ces.tech/attendee-guides/ces-app/"],
    ["안전·보안 안내", "CES 현장 안전·보안 안내", "https://www.ces.tech/attendee-guides/safety-security/"],
    ["CES 2027 홈페이지", "ces.tech 첫 화면", "https://www.ces.tech/"],
  ] as const,
  // [id, label, PDF]; the id is also the id of the copy kept in the app (render_maps.py).
  pdf: [
    ["lvcc", "LVCC", "https://www.ces.tech/media/1kqatmqa/lvcc-map-ces-2027.pdf"],
    ["venetian", "Venetian", "https://www.ces.tech/media/nc4b3iqn/venetian-map-ces2027.pdf"],
    ["cspace", "C Space", "https://www.ces.tech/media/brxhbspe/c-space-map-ces2027.pdf"],
  ] as const,
};

/** A map package is kept only when every campus map came whole. */
export function mapsComplete(list?: { id: string; pages: { w: number; h: number; src: string }[] }[]) {
  return (
    !!list &&
    CES.pdf.every(([id]) => {
      const m = list.find((x) => x.id === id);
      return !!m && m.pages.length > 0 && m.pages.every((p) => p.w > 0 && p.h > 0 && typeof p.src === "string" && p.src.startsWith("data:image/"));
    })
  );
}

/** The official interactive floor plan with the booth number already typed in its search box. */
export const boothId = (booth?: string) => {
  const b = booth?.trim().toUpperCase();
  return b && /^[A-Z]{0,4}-?\d{2,6}[A-Z]?$/.test(b) ? b : undefined; // e.g. 62939, FL-16; not "미확인"
};
export const boothPlanUrl = (booth?: string) => {
  const b = boothId(booth);
  return b ? `${CES.floorplan}?st=keyword&sv=${encodeURIComponent(b)}` : CES.floorplan;
};
