// "참고 부스·공식 지도": everything outside the day's route in one place. Other booths (the full exhibitor list and the
// companies kept as optional), the whole floor plan of every hall, and the official CES maps and sites.
import { useEffect, useMemo, useState } from "react";
import { boothId, CesLinks } from "../components/CesLinks";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/ui";
import { boothsIn, referenceCompanies, withBooths } from "../lib/dayBooths";
import { cesExhibitorUrl, loadExhibitors, onExhibitors, searchExhibitors, type ExPack } from "../lib/exhibitors";
import { useApp } from "../lib/store";
import { useKept, useNav } from "../lib/nav";
import type { Company } from "../lib/types";
import { MapView } from "./MapView";

const VIEWS = [
  ["list", "부스 찾기"],
  ["plan", "전체 평면도"],
  ["official", "공식 지도·웹"],
] as const;
type View = (typeof VIEWS)[number][0];

export function Reference({ booth, keep, onClose }: { booth?: string; keep: Record<string, unknown>; onClose: () => void }) {
  const { seed, base } = useApp();
  const nav = useNav();
  const [view, setView] = useKept<View>("view", booth ? "plan" : "list", keep);
  const [at, setAt] = useKept<string | undefined>("at", booth, keep);
  const [q, setQ] = useKept("q", "", keep);
  const [ex, setEx] = useState<ExPack | null>(null);
  useEffect(() => {
    let gone = false;
    const read = () => void loadExhibitors().then((x) => !gone && setEx(x));
    read();
    const off = onExhibitors(read);
    return () => {
      gone = true;
      off();
    };
  }, []);
  const hits = useMemo(() => (ex ? searchExhibitors(ex.rows, q, 20) : []), [ex, q]);
  // Companies looked at in the pre-study but not on anyone's route, by hall.
  const groups = useMemo(() => {
    const m = new Map<string, Company[]>();
    for (const c of seed ? referenceCompanies(seed) : []) {
      const k = c.hall || "장소 미확인";
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [seed]);
  if (!seed) return null;
  const known = (b?: string) => !!b && !!withBooths(seed, base, [b]).booths[b];
  const show = (b: string) => {
    for (const k of Object.keys(keep)) if (k.startsWith("map:")) delete keep[k]; // the plan opens on this booth, also when it was asked for before
    setAt(b);
    setView("plan");
  };
  const key = "press-flat inline-flex min-h-[2.75rem] items-center gap-1 whitespace-nowrap rounded-full px-3 text-[0.9rem] font-bold text-navy no-underline ring-1 ring-inset ring-navy/20";
  const row = (id: string, name: string, place: string, b: string | undefined, o: { text?: string; site?: string; siteLabel?: string; onName?: () => void }) => (
    <li key={id} className="border-t border-line py-3 first:border-0">
      {o.onName ? (
        <button onClick={o.onName} className="block w-full text-left">
          <b className="text-[1.05rem] text-navy">{name}</b>
        </button>
      ) : (
        <b className="text-[1.05rem]">{name}</b>
      )}
      <span className="num block text-[0.9rem] text-muted">{place}</span>
      {o.text && <span className="block text-[0.95rem]">{o.text}</span>}
      <span className="mt-2 flex flex-wrap gap-2">
        {b && known(b) && (
          <button onClick={() => show(b)} className={key} aria-label={`${name} 평면도에서 보기`}>
            <Icon name="map" size={15} /> 평면도
          </button>
        )}
        {o.onName && (
          <button onClick={o.onName} className={key} aria-label={`${name} 기업 정보`}>
            <Icon name="company" size={15} /> 기업 정보
          </button>
        )}
        {o.site && (
          <a href={o.site} target="_blank" rel="noopener noreferrer" className={key} aria-label={`${name} ${o.siteLabel}(새 창)`}>
            <Icon name="external" size={15} /> {o.siteLabel}
          </a>
        )}
      </span>
    </li>
  );
  return (
    <Sheet title="참고 부스·공식 지도" onClose={onClose} wide>
      <div className="flex flex-col gap-3 p-4">
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="참고 자료 종류">
          {VIEWS.map(([k, label]) => (
            <button key={k} aria-pressed={view === k} onClick={() => setView(k)} className={`chip min-h-[3rem] whitespace-nowrap rounded-full px-1 text-[0.92rem] font-bold ${view === k ? "on" : ""}`}>
              {label}
            </button>
          ))}
        </div>

        {view === "plan" && <MapView key={at ?? ""} reference={keep} booth={at} />}

        {view === "official" && <CesLinks sites />}

        {view === "list" && (
          <>
            <input
              aria-label="전체 참가기업에서 이름이나 부스 번호로 찾기"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="기업 이름 또는 부스 번호"
              inputMode="search"
              className="min-h-[3.1rem] rounded-2xl bg-white px-4 text-base card-edge"
            />
            {q.trim() ? (
              <section aria-label="찾은 기업" className="rounded-[22px] bg-white px-4 py-1 card-edge">
                {hits.length ? (
                  <ul className="m-0 list-none p-0">{hits.map((h, i) => row(`${h.booth}:${i}`, h.name, [h.place, h.booth && `부스 ${h.booth}`, h.more && `외 ${h.more}개 부스`].filter(Boolean).join(" · "), h.booth, { site: h.id && cesExhibitorUrl(h.id), siteLabel: "CES 전시 페이지" }))}</ul>
                ) : (
                  <p className="m-0 py-3 text-muted" role="status">
                    {ex ? "찾지 못했어요. 영어 이름이나 부스 번호로 다시 찾아 주세요." : "참가기업 목록을 아직 받지 못했어요. 인터넷에 연결해 주세요."}
                  </p>
                )}
              </section>
            ) : (
              <>
                <p className="m-0 px-1 text-[0.92rem] text-muted">
                  {ex ? <>CES 전체 참가기업 <span className="num">{ex.n.toLocaleString()}</span>개사에서 찾아요. </> : null}아래는 방문 일정에 넣지 않은 참고 기업이에요.
                </p>
                {groups.map(([hall, list]) => (
                  <section key={hall} aria-label={`${hall} 참고 기업`} className="rounded-[22px] bg-white px-4 py-1 card-edge">
                    <h2 className="m-0 flex items-baseline justify-between pt-3 text-[1.02rem] font-bold">
                      {hall}
                      <span className="num text-[0.9rem] font-semibold text-muted">{list.length}개사</span>
                    </h2>
                    <ul className="m-0 list-none p-0">
                      {list.map((c) => row(c.id, c.name, boothId(c.booth) ? `부스 ${c.booth}` : "부스 미확인", boothsIn(c.booth ?? "")[0], { text: c.short || c.product, site: c.links?.website ?? c.links?.ces, siteLabel: c.links?.website ? "웹사이트" : "CES 전시 페이지", onName: () => nav.open({ kind: "company", id: c.id }) }))}
                    </ul>
                  </section>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
