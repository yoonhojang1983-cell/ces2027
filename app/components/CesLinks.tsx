import { Icon } from "./Icon";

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

/** Official CES links: the interactive booth map, the map page, and the three campus map PDFs. */
export function CesLinks({ className = "" }: { className?: string }) {
  const row = "flex min-h-[3.4rem] items-center gap-3 border-t border-line py-2 text-ink no-underline first:border-0";
  return (
    <section aria-label="CES 공식 지도" className={`rounded-[22px] bg-white px-4 py-1 card-edge ${className}`}>
      <a href={CES.floorplan} target="_blank" rel="noopener noreferrer" className={row}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-navy">
          <Icon name="floor" size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <b className="block">CES 공식 부스 지도</b>
          <span className="block text-[0.86rem] text-muted">기업·부스 번호로 찾기(인터넷 필요)</span>
        </span>
        <Icon name="external" size={18} className="shrink-0 text-muted" />
      </a>
      <div className={`${row} flex-wrap`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-navy">
          <Icon name="doc" size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <b className="block">공식 지도 PDF 열기</b>
          <span className="block text-[0.86rem] text-muted">인터넷 필요. 열린 화면에서 다운로드를 누르면 휴대폰에 저장돼요</span>
        </span>
        <span className="flex w-full flex-wrap gap-2 pb-1 pl-[3.25rem]">
          {CES.pdf.map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} 공식 지도 PDF(새 창)`} className="press-flat inline-flex min-h-[2.75rem] items-center whitespace-nowrap rounded-full px-3.5 text-[0.9rem] font-bold text-navy no-underline ring-1 ring-inset ring-navy/20">
              {label}
            </a>
          ))}
        </span>
      </div>
      <a href={CES.maps} target="_blank" rel="noopener noreferrer" className={row}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-navy">
          <Icon name="link" size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <b className="block">CES 2027 홈페이지</b>
          <span className="block text-[0.86rem] text-muted">지도·장소 안내 페이지</span>
        </span>
        <Icon name="external" size={18} className="shrink-0 text-muted" />
      </a>
    </section>
  );
}
