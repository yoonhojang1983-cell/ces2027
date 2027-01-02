import { Icon } from "./Icon";
import { useApp } from "../lib/store";
import { useNav } from "../lib/nav";

import { CES } from "../lib/ces";

export { CES, boothId, boothPlanUrl } from "../lib/ces";

/** Official CES links: the interactive booth map, the three campus map PDFs, the map page and, with `sites`, the other official pages. */
export function CesLinks({ className = "", sites }: { className?: string; sites?: boolean }) {
  const row = "flex min-h-[3.4rem] items-center gap-3 border-t border-line py-2 text-ink no-underline first:border-0";
  const { maps, mapsState, retryMaps, online } = useApp();
  const nav = useNav();
  const kept = (id: string) => maps.find((m) => m.id === id);
  const offline = CES.pdf.every(([id]) => kept(id));
  const pill = "press-flat inline-flex min-h-[2.75rem] items-center whitespace-nowrap rounded-full px-3.5 text-[0.9rem] font-bold text-navy no-underline ring-1 ring-inset ring-navy/20";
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
          <b className="block">공식 전시장 지도</b>
          <span className="block text-[0.86rem] text-muted">
            {offline
              ? "앱에 저장되어 있어 인터넷 없이도 열려요"
              : mapsState === "busy"
                ? "지도를 앱에 저장하는 중이에요…"
                : mapsState === "failed"
                  ? "지도를 받지 못했어요. 지금은 인터넷으로 열려요"
                  : "인터넷에 연결된 상태로 앱을 열면 앱에 저장돼요"}
          </span>
        </span>
        {!offline && online && mapsState !== "busy" && (
          <button onClick={retryMaps} className="press-flat min-h-[2.75rem] shrink-0 rounded-xl px-3 text-[0.9rem] font-bold text-navy ring-1 ring-inset ring-navy/20">
            다시 받기
          </button>
        )}
        <span className="flex w-full flex-wrap gap-2 pb-1 pl-[3.25rem]">
          {CES.pdf.map(([id, label, href]) => {
            const m = kept(id);
            return m ? (
              <button key={id} onClick={() => nav.open({ kind: "officialMap", id })} aria-label={`${label} 공식 지도 보기(앱에 저장됨)`} className={pill}>
                {label}
              </button>
            ) : (
              <a key={id} href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label} 공식 지도 PDF(새 창, 인터넷 필요)`} className={pill}>
                {label}
              </a>
            );
          })}
        </span>
      </div>
      <a href={CES.maps} target="_blank" rel="noopener noreferrer" className={row}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-navy">
          <Icon name="link" size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <b className="block">CES 지도·장소 안내</b>
          <span className="block text-[0.86rem] text-muted">ces.tech · 인터넷 필요</span>
        </span>
        <Icon name="external" size={18} className="shrink-0 text-muted" />
      </a>
      {sites &&
        CES.sites.map(([label, what, href]) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" className={row}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-navy">
              <Icon name="link" size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <b className="block">{label}</b>
              <span className="block text-[0.86rem] text-muted">{what}</span>
            </span>
            <Icon name="external" size={18} className="shrink-0 text-muted" />
          </a>
        ))}
    </section>
  );
}
