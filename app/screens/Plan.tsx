// The schedule as places: pick a day, see its route (our map or the delegation's Google My Maps),
// then the day's items grouped by the building they happen in.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CityMap } from "../components/CityMap";
import { Icon } from "../components/Icon";
import { BackKey, toast } from "../components/ui";
import { art, stopIndexFor, useClock, VENUE_ART, venueLogo } from "../lib/day";
import { legOf, legSteps, legText, placeStops } from "../lib/geo";
import { toLatLng } from "../lib/plan";
import { useKept, useNav, type PlanView } from "../lib/nav";
import { boothOf, boothOrder, companyForItem, daySchedule, endOf, focusDate, tripDates } from "../lib/plan";
import { dayStops, googleDayUrl, googleGoUrl, stopInfo, stopOfText, textOf, walking, type Stop, type StopKey } from "../lib/route";
import { useApp } from "../lib/store";
import { dow, hhmm, lvNow, toMinutes } from "../lib/time";
import type { Company, ScheduleItem } from "../lib/types";
import { CHECK_KINDS, useChecks, useOtherVisit, useTeamArrival } from "../lib/checkins";
import { changeText } from "../lib/edits";
import { useVisitNow } from "../lib/visit";
import { useRecordCounter } from "../components/CaptureRow";
import { MemoNote } from "../components/MemoNote";
import { endVisit } from "../components/VisitEnd";
import { withDayBooths } from "../lib/dayBooths";
import { memoOf } from "../lib/memo";
import { BoothRecordKey, oneBooth, openRecords, targetOf } from "./BoothRecord";
import { DocsEntry } from "./Docs";
import { MapView } from "./MapView";

const VIEWS: [PlanView, string, string][] = [
  ["route", "동선", "route"],
  ["google", "Google 지도", "map"],
  ["booth", "평면도", "floor"],
];

interface Group {
  stop: Stop;
  n: number; // index in the day's stops
  items: ScheduleItem[];
}

/** Consecutive items in one building form a group; moves and walks stay with the place they lead to. */
function groupByPlace(seed: Parameters<typeof stopInfo>[0], items: ScheduleItem[], stops: Stop[]): Group[] {
  const out: Group[] = [];
  let key: StopKey = "hotel";
  for (const s of items) {
    const k = stopOfText(textOf(s), key);
    if (k && k !== "same" && k !== key && !(key.startsWith("lvcc") && k === "lvcc")) key = k;
    const last = out[out.length - 1];
    if (last && last.stop.key === key) last.items.push(s);
    else out.push({ stop: stopInfo(seed, key), n: stopIndexFor(stops, s.place, key === "hotel" ? 0 : out.length), items: [s] });
  }
  return out;
}

const followed = new WeakSet<object>();

export function Plan() {
  const { seed: own, me, base, otherTeam } = useApp();
  const nav = useNav();
  const clock = useClock();
  // The other team's day can be looked at, never changed. Coming back to this tab shows my own team again.
  const [pickedTeam, setTeam] = useKept<string | null>("team", null);
  const other = !!otherTeam && pickedTeam === otherTeam.team;
  const team = other ? otherTeam.team : (me?.team ?? "");
  const seed = other ? otherTeam.seed : own;
  const teams = me && otherTeam ? [me.team as string, otherTeam.team].sort() : [];
  const dates = useMemo(() => (seed ? tripDates(seed) : []), [seed]);
  const focus = seed ? focusDate(seed, clock.date, clock.year) : null;
  const [date, setDate] = useKept<string | null>("date", null);
  // Another screen asks for the floor plan of one day: that day, my own team (once per request, so "back" keeps what was chosen since).
  useEffect(() => {
    const f = nav.mapFocus;
    if (!f?.date || followed.has(f)) return;
    followed.add(f);
    setDate(f.date);
    setTeam(null);
  }, [nav.mapFocus, setDate, setTeam]);
  const d = date ?? focus?.date ?? dates[0];
  const isToday = !!focus && !focus.preview && d === focus.date;
  const [hang, setHang] = useState<HTMLElement | null>(null);
  useEffect(() => setHang(document.getElementById("head-hang")), []);

  const day = useMemo(() => {
    if (!seed || !me || !d) return null;
    const items = daySchedule(seed, team, d);
    const stops = dayStops(seed, items);
    return { items, stops, groups: groupByPlace(seed, items, stops) };
  }, [seed, me, team, d]);
  const mapStops = useMemo(() => (base && seed && day ? placeStops(base, seed, day.stops) : []), [base, seed, day]);

  if (!seed || !me || !day) return <p className="m-0 rounded-[22px] bg-white p-5">일정을 받는 중이에요.</p>;
  const view = nav.planView;
  const dayIdx = dates.indexOf(d);
  const viewIdx = VIEWS.findIndex(([k]) => k === view);
  const nowItem = isToday ? day.items.find((s) => toMinutes(s.start) <= clock.minutes && clock.minutes < endOf(s)) : undefined;
  const nextIdx = isToday ? Math.max(0, stopIndexFor(day.stops, ((x) => (x ? textOf(x) : undefined))(nowItem ?? day.items.find((s) => toMinutes(s.start) > clock.minutes)), day.stops.length - 1)) : undefined;

  return (
    <div className="bleed -mt-4 flex flex-col">
      {/* On a wide screen this bar stays under the header, so the map below it never moves. */}
      <div className="gut flex flex-col gap-2 bg-night pb-2.5 pt-2 text-white md:flex-row md:items-center md:justify-between md:gap-4 md:py-3 lg:sticky lg:top-[calc(60px+env(safe-area-inset-top))] lg:z-20 lg:h-[76px] lg:py-0">
        {/* Days: one slim segmented track; the white tab slides to the chosen day. */}
        <div className={`relative grid rounded-[14px] bg-white/[0.07] p-[3px] ring-1 ring-inset ring-white/10 md:w-[18rem] ${other ? "" : "max-md:mr-[62px]"}`} style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }} role="group" aria-label="날짜">
          {dayIdx >= 0 && (
            <span
              aria-hidden
              className="seg-thumb pointer-events-none absolute bottom-[3px] top-[3px] rounded-[11px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.25),0_4px_12px_rgba(0,0,0,0.18)]"
              style={{ left: 3, width: `calc((100% - 6px) / ${dates.length})`, transform: `translateX(${dayIdx * 100}%)` }}
            />
          )}
          {dates.map((x) => {
            const on = x === d;
            const today = !!focus && !focus.preview && x === focus.date;
            return (
              <button
                key={x}
                type="button"
                aria-pressed={on}
                aria-label={`${x.split("/")[0]}월 ${x.split("/")[1]}일 ${dow(x)}요일${today ? ", 오늘" : ""}`}
                onClick={() => setDate(x)}
                className={`press-flat relative z-[1] flex min-h-11 items-center justify-center gap-1 rounded-[11px] transition-colors duration-200 motion-reduce:transition-none ${on ? "text-night" : "text-white/80"}`}
              >
                <span className="num text-[1.15rem] font-bold leading-none tracking-[-0.02em]">{x.split("/")[1]}</span>
                <span className={`text-[0.82rem] font-semibold leading-none ${on ? "text-night/70" : "text-white/65"}`}>{dow(x)}</span>
                {today && <i aria-hidden className={`absolute right-2 top-2 h-2 w-2 rounded-full bg-ember ${on ? "" : "shadow-[0_0_0_3px_rgba(255,122,47,0.25)]"}`} />}
              </button>
            );
          })}
        </div>
        {/* How to look at the day: quiet text tabs with icons, a soft pill behind the chosen one. */}
        <div className="relative grid grid-cols-3 md:w-[17.5rem] md:shrink-0 lg:w-[24rem]" role="tablist" aria-label="보는 방식">
          {viewIdx >= 0 && (
            <span
              aria-hidden
              className="seg-thumb pointer-events-none absolute inset-y-1 left-0 w-1/3 rounded-full bg-white/[0.14] ring-1 ring-inset ring-white/40"
              style={{ transform: `translateX(${viewIdx * 100}%)` }}
            />
          )}
          {VIEWS.map(([k, label, icon], i) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={view === k}
              tabIndex={view === k ? 0 : -1}
              onClick={() => nav.setPlanView(k)}
              onKeyDown={(e) => {
                const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? VIEWS.length - 1 : null;
                if (to === null) return;
                e.preventDefault();
                const n = (to + VIEWS.length) % VIEWS.length;
                nav.setPlanView(VIEWS[n][0]);
                ((e.currentTarget.parentElement?.querySelectorAll("[role=tab]")[n]) as HTMLElement | undefined)?.focus();
              }}
              className={`press-flat relative z-[1] flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1 text-[0.9rem] font-semibold transition-colors duration-200 motion-reduce:transition-none ${view === k ? "text-white" : "text-white/70"}`}
            >
              <Icon name={icon} size={16} className={`md:max-lg:hidden ${view === k ? "text-sky" : ""}`} />
              {label}
            </button>
          ))}
        </div>
        {/* Whose day: my own team first thing, the other team's to look at. */}
        {teams.length === 2 && (
          <div className="relative grid grid-cols-2 rounded-[14px] bg-white/[0.07] p-[3px] ring-1 ring-inset ring-white/10 md:mr-[66px] md:w-[11rem] md:shrink-0" role="group" aria-label="어느 조의 일정을 볼지">
            <span
              aria-hidden
              className={`seg-thumb pointer-events-none absolute bottom-[3px] left-[3px] top-[3px] w-[calc(50%-3px)] rounded-[11px] ${other ? "bg-sky" : "bg-white"}`}
              style={{ transform: `translateX(${teams.indexOf(team) * 100}%)` }}
            />
            {teams.map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={x === team}
                onClick={() => setTeam(x)}
                className={`press-flat relative z-[1] flex min-h-11 items-center justify-center gap-1 whitespace-nowrap rounded-[11px] text-[0.95rem] font-bold transition-colors duration-200 motion-reduce:transition-none ${x === team ? "text-night" : "text-white/80"}`}
              >
                {x}조{x === me.team && <span className={`text-[0.8rem] font-semibold ${x === team ? "text-night/65" : "text-white/60"}`}>우리 조</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {other && (
        <p role="status" className="m-0 flex items-center justify-center gap-2 bg-[#e3f0fb] px-4 py-2.5 text-center text-[0.95rem] font-semibold text-navy">
          <Icon name="people" size={18} className="shrink-0" /> {team}조 일정이에요 · 보기 전용
        </p>
      )}
      {/* Plans change on the floor: a bubble hanging under the header adds to the chosen day from anywhere on this screen. */}
      {hang &&
        !other &&
        createPortal(
          <button type="button" onClick={() => nav.open({ kind: "editItem", date: d })} aria-label={`${d.split("/")[0]}월 ${d.split("/")[1]}일 일정 추가`} className="add-bubble">
            {/* A raised white key with a calendar and an orange "+" badge: reads as "add to the schedule" on the
                dark date bar and on the light page alike. */}
            <svg className="add-bubble-cal" viewBox="0 0 28 28" aria-hidden="true">
              <rect x="3" y="5" width="20" height="19" rx="4" fill="#fff" stroke="var(--color-navy)" strokeWidth="2" />
              <path d="M3 9a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v2H3z" fill="var(--color-navy)" />
              <path d="M8 3v4M18 3v4" stroke="var(--color-navy)" strokeWidth="2" strokeLinecap="round" />
              <g fill="var(--color-navy)" opacity=".5">
                <circle cx="8" cy="15" r="1.3" />
                <circle cx="13" cy="15" r="1.3" />
                <circle cx="18" cy="15" r="1.3" />
                <circle cx="8" cy="19.5" r="1.3" />
                <circle cx="13" cy="19.5" r="1.3" />
              </g>
              <circle cx="21.5" cy="21.5" r="6.5" fill="var(--color-ember)" stroke="#fff" strokeWidth="2" />
              <path d="M21.5 18.6v5.8M18.6 21.5h5.8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <span>일정</span>
          </button>,
          hang,
        )}

      {view === "booth" ? (
        <div className="gut pt-4">
          <MapView key={`${team}${d}`} date={d} team={team} />
        </div>
      ) : (
        // A wide screen shows the map and the day side by side; a phone shows them one under the other.
        <div className={(view === "route" && base) || view === "google" ? "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start lg:gap-6 lg:px-[var(--gut)] lg:pt-[16px]" : "lg:px-[var(--gut)] lg:pt-[16px]"}>
          {/* Held where it first appears (header 60 + day bar 76 + gap 16): only the day on the right scrolls. */}
          <div className="lg:sticky lg:top-[calc(152px+env(safe-area-inset-top))] lg:overflow-hidden lg:rounded-[28px] lg:shadow-[0_24px_60px_-34px_rgba(10,30,60,0.7)]">
            {view === "route" && base && (
              <CityMap base={base} stops={mapStops} next={nextIdx} done={nextIdx} interactive onExpand={() => nav.open({ kind: "routeMap", date: d, team })} className="h-[46dvh] min-h-[300px] lg:h-[calc(100dvh-248px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] lg:min-h-[260px]" inset={{ top: 16, right: 68, bottom: 28, left: 16 }} label={`${d} ${team}조 동선 지도. 누르면 크게 열려요.`} />
            )}
            {view === "google" && <GoogleDay mid={seed.mymaps} stops={day.stops} title={`${d} ${team}조 동선`} who={other ? `${team}조` : "우리 조"} />}
          </div>
          <div className="min-w-0">
          <DayBar items={day.items} groups={day.groups} date={d} now={isToday ? clock.minutes : undefined} onPick={(id) => document.getElementById(`it-${id}`)?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })} />
          <Timeline team={team} readOnly={other} items={day.items} groups={day.groups} stops={day.stops} nowId={nowItem?.id} past={(s) => isToday && endOf(s) <= clock.minutes} openCompany={(id) => nav.open({ kind: "company", id })} />
          <div className="gut flex flex-col gap-3 pt-4 lg:px-0">
            {!other && (
              <button onClick={() => nav.open({ kind: "editItem", date: d })} className="btn-secondary flex min-h-[3.4rem] items-center justify-center gap-2 rounded-2xl font-bold">
                <Icon name="plus" size={20} /> 이 날 일정 추가
              </button>
            )}
            {(() => {
              const off = daySchedule(seed, team, d, true).filter((s) => s.cancelled);
              return off.length ? (
                <section className="rounded-[22px] bg-white/60 px-4 py-3 ring-1 ring-line">
                  <h3 className="m-0 mb-1 text-[0.95rem] font-bold text-muted">취소한 일정 {off.length}개</h3>
                  <ul className="m-0 list-none p-0">
                    {off.map((s) => (
                      <li key={s.id} className="flex items-center gap-3 border-t border-line py-2 first:border-0">
                        <span className="num w-[3.2rem] shrink-0 text-muted line-through">{s.start}</span>
                        <span className="min-w-0 flex-1 text-muted line-through">{s.title}</span>
                        {!other && (
                          <button onClick={() => nav.open({ kind: "editItem", id: s.id, date: d })} className="min-h-[2.75rem] shrink-0 rounded-xl px-3 font-bold text-navy">
                            보기
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null;
            })()}
            <DocsEntry />
          </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Google's own map of one day's buildings in order, drawn by Google along the roads (keyless embed). */
function dayEmbedUrl(stops: Stop[]) {
  const [first, ...rest] = stops.map((s) => encodeURIComponent(s.query));
  return `https://www.google.com/maps?saddr=${first}&daddr=${rest.join("+to:")}&dirflg=d&hl=ko&output=embed`;
}

function GoogleDay({ mid, stops, title, who }: { mid?: string; stops: Stop[]; title: string; who: string }) {
  // "day": only this day and this team, as Google directions; "all": the delegation's My Maps map.
  const [mode, setMode] = useState<"day" | "all">("day");
  // The frame reports "loaded" before Google draws its tiles; keep the cover a moment longer.
  const [loaded, setLoaded] = useState(false);
  const src = mode === "day" ? dayEmbedUrl(stops) : `https://www.google.com/maps/d/embed?mid=${encodeURIComponent(mid ?? "")}&ehbc=2E312F&ll=36.1205,-115.1640&z=13`;
  // Offline, or nothing after 12 s: say so and point to what works without Google.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setStuck(false);
    const t = setTimeout(() => setStuck(true), 12_000);
    return () => clearTimeout(t);
  }, [src]);
  const offline = typeof navigator !== "undefined" && !navigator.onLine;
  return (
    <div className="flex flex-col bg-night">
      <div className="flex items-center gap-2 px-3 pb-3">
        {(
          [
            ["day", title],
            ["all", "참관단 전체 지도"],
          ] as const
        ).map(([k, label]) =>
          k === "all" && !mid ? null : (
            <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k} className={`min-h-[2.75rem] rounded-full px-4 text-[0.95rem] font-bold ${mode === k ? "bg-sky text-night" : "text-white/80 ring-1 ring-white/25"}`}>
              {label}
            </button>
          ),
        )}
      </div>
      <div className="relative h-[54dvh] min-h-[320px] bg-[#e8eaed] lg:h-[calc(100dvh-312px-env(safe-area-inset-top)-env(safe-area-inset-bottom))]">
        <div className={`pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-night text-white/80 transition-opacity duration-500 ${loaded ? "opacity-0" : "opacity-100"}`} aria-hidden={loaded}>
          {offline || stuck ? (
            <span className="max-w-[18rem] px-4 text-center">
              {offline ? "인터넷이 없어 Google 지도를 열 수 없어요." : "Google 지도가 열리지 않아요."} 위쪽 [동선] 탭은 인터넷 없이도 보여요.
            </span>
          ) : (
            <>
              <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-white/20 border-t-sky" />
              Google 지도를 여는 중이에요
            </>
          )}
        </div>
        <iframe key={src} title={mode === "day" ? `${title} Google 지도` : "참관단 일정 지도(Google 내 지도)"} src={src} className="absolute inset-0 h-full w-full border-0" onLoad={() => setTimeout(() => (setLoaded(true), setStuck(false)), 1500)} referrerPolicy="no-referrer-when-downgrade" />
      </div>
      <div className="flex flex-wrap gap-2 px-3 py-3">
        <a href={googleDayUrl(stops)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[3rem] flex-1 items-center justify-center gap-2 rounded-2xl bg-white px-4 font-bold text-night no-underline">
          <Icon name="pin" size={20} /> Google 지도 앱으로 길안내
        </a>
      </div>
      <p className="m-0 px-4 pb-3 text-[0.88rem] text-white/65">
        {mode === "day"
          ? `고른 날짜, ${who}가 가는 건물 순서대로 Google이 차로 가는 길을 그려요. 실제 셔틀 노선과는 다를 수 있어요.`
          : "모든 날짜·두 조의 동선이 함께 보여요. 안 보이면 관리자가 공유한 Google 계정으로 로그인했는지 확인해 주세요."}
      </p>
    </div>
  );
}

function Timeline({ team, readOnly, items, groups, stops, nowId, past, openCompany }: { team: string; readOnly: boolean; items: ScheduleItem[]; groups: Group[]; stops: Stop[]; nowId?: string; past: (s: ScheduleItem) => boolean; openCompany: (id: string) => void }) {
  const { seed, memberName, me, base } = useApp();
  const nav = useNav();
  // Booth visits numbered in the day's order: the same numbers as on the floor plan.
  const order = useMemo(() => new Map(seed ? boothOrder(withDayBooths(seed, base, items), items).map((o) => [o.item.id, o.n]) : []), [seed, base, items]);
  const { checks, check, undo } = useChecks();
  const arrival = useTeamArrival(checks, team);
  // The other team's visit under way: its latest arrival today. An earlier one nobody closed is over.
  const otherVisit = useOtherVisit(team);
  const openVisit = readOnly ? otherVisit : undefined;
  const count = useRecordCounter();
  const visitNow = useVisitNow(); // the latest arrival: an earlier visit nobody closed is no longer "here"
  const records = (s: ScheduleItem, c?: Company) => count(targetOf(s, c));
  return (
    <ol className="gut m-0 flex list-none flex-col gap-3 pt-4 lg:px-0">
      {groups.map((g, gi) => {
        // The way from the previous building; the first group of the day starts from the hotel.
        const from = groups[gi - 1]?.stop ?? (gi === 0 && stops[0]?.key === "hotel" && g.stop.key !== "hotel" ? stops[0] : undefined);
        const prev = from ? { stop: from } : undefined;
        const walk = prev ? walking(prev.stop.key, g.stop.key) : false;
        const leg = prev ? legOf(seed, prev.stop.key, g.stop.key) : undefined;
        const first = g.items[0];
        const last = g.items[g.items.length - 1];
        return (
          <li key={`${g.stop.key}${gi}`}>
            {prev && (
              <>
              <div className="flex items-center justify-between gap-2 px-2 pb-2 text-[0.9rem] text-muted">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="inline-block h-5 w-px shrink-0 bg-line" />
                  <b className={`shrink-0 whitespace-nowrap ${walk ? "text-[#1f6fa8]" : "text-[#c94d00]"}`}>{legText(leg, walk)}</b>
                  {leg && leg.mode === "shuttle" && <span>· 도로 사정에 따라 20분 넘게 걸리기도 해요</span>}
                </span>
                <a href={googleGoUrl(g.stop, walk)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[2.75rem] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-3 font-bold text-navy no-underline">
                  <Icon name="pin" size={18} /> 길찾기
                </a>
              </div>
              {/* Where to walk for the shuttle, and where it lets you off. */}
              {(() => {
                const st = legSteps(leg);
                if (!st || !leg?.cut) return null;
                // Walking directions to the boarding point itself (the button above goes to the building).
                const at = base ? toLatLng(base, ...leg.pts[leg.cut[0]]) : undefined;
                const go = at ? `https://www.google.com/maps/dir/?api=1&destination=${at[0].toFixed(6)},${at[1].toFixed(6)}&travelmode=walking` : "";
                return (
                  <ol className="m-0 mb-3 ml-4 list-none border-l border-dashed border-[#c94d00]/40 py-0.5 pl-4 text-[0.92rem] leading-snug">
                    <li className="flex flex-wrap items-center gap-x-2 py-1">
                      <span><b className="text-ink">승차</b> <span className="text-muted">{st.board}</span></span>
                      {go && (
                        <a href={go} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[2.75rem] items-center gap-1 whitespace-nowrap rounded-xl px-2 font-bold text-navy no-underline">
                          <Icon name="pin" size={16} /> 승차장 길찾기
                        </a>
                      )}
                    </li>
                    <li className="py-1"><b className="text-ink">하차</b> <span className="text-muted">{st.alight}</span></li>
                    <li className="py-1 text-[0.85rem] text-muted">승차장 위치는 공식 교통 안내를 바탕으로 표시했어요. 현장 표지판도 함께 확인해 주세요.</li>
                  </ol>
                );
              })()}
              </>
            )}
            <section className="overflow-hidden rounded-[22px] bg-white card-edge">
              <header className="flex items-center gap-3 border-b border-line px-4 py-3">
                <span className="flex h-12 w-[3.6rem] shrink-0 items-center justify-center md:h-14 md:w-[4.5rem]">
                  {VENUE_ART[g.stop.key] ? <img src={art(VENUE_ART[g.stop.key]!)} alt="" className="h-full w-full object-contain drop-shadow-[0_4px_6px_rgba(10,30,60,0.16)]" /> : <span className="num text-[1.3rem] font-semibold text-navy/60">H</span>}
                </span>
                <div className="min-w-0 flex-1">
                  {(() => {
                    const logo = venueLogo(g.stop.key, seed);
                    return logo ? <img src={logo.src} alt={logo.alt} className="mb-1 block h-[22px] w-auto max-w-[10rem] object-contain object-left" /> : null;
                  })()}
                  <p className="m-0 font-bold">{g.stop.name}</p>
                  <p className="num m-0 text-[0.9rem] text-muted">
                    {first.start}–{hhmm(endOf(last))}
                  </p>
                </div>
                <button onClick={() => nav.open({ kind: "amenities", at: g.stop.key })} className="inline-flex min-h-[2.75rem] shrink-0 items-center gap-1 rounded-xl px-2 text-[0.9rem] font-bold text-navy" aria-label={`${g.stop.name} 주변 식당·편의점`}>
                  <Icon name="food" size={18} /> 주변
                </button>
                {g.n > 0 && g.n < stops.length - 1 && <span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-night text-[0.95rem] font-semibold text-white">{g.n}</span>}
              </header>
              <ul className="m-0 list-none px-4 py-1">
                {g.items.map((s) => {
                  const c = seed ? companyForItem(seed, s) : undefined;
                  const booth = boothOf(s.place);
                  const now = s.id === nowId;
                  const body = (
                    <>
                      <span className="flex w-[3.4rem] shrink-0 flex-col pt-0.5">
                        <span className="num font-semibold">{s.start}</span>
                        <span className="num text-[0.8rem] text-muted">{hhmm(endOf(s))}</span>
                      </span>
                      {order.get(s.id) ? (
                        <span
                          className={`num flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[0.85rem] font-bold text-white ${now ? "ring-4 ring-ember/25" : ""}`}
                          style={{ background: now ? "#ff7a2f" : "#0e2f5a" }}
                          aria-label={`${order.get(s.id)}번째 방문`}
                        >
                          {order.get(s.id)}
                        </span>
                      ) : (
                        <span className="relative flex w-7 shrink-0 justify-center pt-2">
                          <i className={`block h-2.5 w-2.5 rounded-full ${now ? "ring-4 ring-ember/25" : ""}`} style={{ background: now ? "#ff7a2f" : KIND_COLOR[kindOf(s)] }} />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className={`block font-bold ${now ? "text-ember" : ""}`}>{s.title}</span>
                        <span className="block text-[0.9rem] text-muted">
                          {/* Each piece stays whole; a line breaks only after a "·". */}
                          {[
                            <span key="k">{s.kind}</span>,
                            booth ? (
                              <span key="b">
                                부스 <span className="num">{booth}</span>
                              </span>
                            ) : s.place && s.kind !== "방문" ? (
                              <span key="p">{s.place}</span>
                            ) : null,
                            s.minutes ? <span key="m" className="num">{s.minutes}분</span> : null,
                            // Who checked the team in, when it was someone else (the team moves together).
                            CHECK_KINDS.has(s.kind) && arrival(s.id) && arrival(s.id)!.by !== me?.id ? (
                              <span key="w" className="font-semibold text-ok">
                                {memberName(arrival(s.id)!.by).split(" ")[0]}님이 {team}조 도착 알림
                              </span>
                            ) : null,
                          ]
                            .filter(Boolean)
                            .map((x, i, all) => (
                              <span key={i} className={(x as { key?: string }).key === "p" ? "" : "whitespace-nowrap"}>
                                {x}
                                {i < all.length - 1 ? " · " : ""}
                              </span>
                            ))
                            .reduce<ReactNode[]>((acc, x, i) => (i ? [...acc, " ", x] : [x]), [])}
                        </span>
                        {c?.short && <span className="mt-0.5 block text-[0.92rem]">{c.short}</span>}
                        {!readOnly && memoOf(s) && !s.cancelled && <MemoNote text={memoOf(s)!} className="mt-1.5" />}
                        {s.edited && (
                          <span className="mt-1 flex items-start gap-1 text-[0.84rem] font-semibold leading-snug text-[#b0480c]">
                            <Icon name="edit" size={13} className="mt-[3px] shrink-0" />
                            <span>
                              {changeText(s)} <span className="font-medium text-[#b0480c]/75">({memberName(s.edited.by).split(" ")[0]}{s.edited.pending ? ", 보내는 중" : ""})</span>
                            </span>
                          </span>
                        )}
                      </span>
                      {c && <Icon name="company" size={20} className="mt-1 shrink-0 text-navy/50" />}
                    </>
                  );
                  const arr = arrival(s.id);
                  const canCheck = CHECK_KINDS.has(s.kind);
                  const onMap = (
                    <div className="mb-3.5 flex flex-wrap items-center empty:hidden gap-1.5 sm:ml-[3.9rem] md:gap-2">
                      {canCheck &&
                        (readOnly ? (
                          arr && (
                            <span className="inline-flex h-11 items-center gap-1 whitespace-nowrap rounded-full bg-[#e3f4ea] px-2.5 text-[0.86rem] font-bold text-ok">
                              <Icon name="check" size={15} /> 도착 <span className="num">{hhmm(lvNow(arr.at).minutes)}</span>
                            </span>
                          )
                        ) : arr ? (
                          arr.mine ? (
                            <button
                              onClick={() => {
                                if (window.confirm(`${s.title} 도착 체크인을 취소할까요? 다른 조원이 체크인하지 않았다면 조 전체의 도착 표시가 함께 사라져요.`)) void undo(s);
                              }}
                              className="press-flat inline-flex h-11 items-center gap-1 whitespace-nowrap rounded-full bg-[#e3f4ea] px-2.5 text-[0.86rem] font-bold text-ok ring-1 ring-inset ring-ok/20"
                              aria-label={`${me?.team}조 도착 ${hhmm(lvNow(arr.at).minutes)}. 누르면 취소`}
                            >
                              <Icon name="check" size={15} /> 도착 <span className="num">{hhmm(lvNow(arr.at).minutes)}</span>
                            </button>
                          ) : (
                            // A teammate checked the team in: only that teammate can take it back.
                            <button
                              onClick={() => toast(`${memberName(arr.by).split(" ")[0]}님이 남긴 도착이에요. 취소는 ${memberName(arr.by).split(" ")[0]}님 휴대폰에서 할 수 있어요.`)}
                              className="press-flat inline-flex h-11 items-center gap-1 whitespace-nowrap rounded-full bg-[#e3f4ea] px-2.5 text-[0.86rem] font-bold text-ok"
                            >
                              <Icon name="check" size={15} /> 도착 <span className="num">{hhmm(lvNow(arr.at).minutes)}</span>
                            </button>
                          )
                        ) : (
                          <button onClick={() => void check(s, "arrive").then(() => openRecords(nav, s), () => toast("도착을 저장하지 못했어요. 한 번 더 눌러 주세요."))} className="btn-ember inline-flex h-11 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[0.86rem] font-bold" aria-label={`${s.title} 도착 체크인`}>
                            <Icon name="flag" size={15} /> 도착 체크인
                          </button>
                        ))}
                      {canCheck &&
                        arr &&
                        (arr.left ? (
                          <span className="inline-flex h-11 items-center whitespace-nowrap rounded-full bg-paper px-2.5 text-[0.86rem] font-bold text-muted">
                            마침 <span className="num ml-1">{hhmm(lvNow(arr.left).minutes)}</span>
                          </span>
                        ) : readOnly ? (
                          s.id === openVisit && <span className="inline-flex h-11 items-center whitespace-nowrap rounded-full bg-paper px-2.5 text-[0.86rem] font-bold text-ember">방문 중</span>
                        ) : (
                          <button onClick={() => void (oneBooth(s) ? endVisit(targetOf(s, c), () => check(s, "leave")) : check(s, "leave"))} className="btn-primary inline-flex h-11 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[0.86rem] font-bold" aria-label={`${s.title} 방문 끝`}>
                            방문 끝
                          </button>
                        ))}
                      {order.get(s.id) && booth && (
                        <button onClick={() => nav.showOnMap(booth)} className="press-flat inline-flex h-11 items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 text-[0.86rem] font-bold text-navy ring-1 ring-inset ring-navy/15" aria-label={`부스 ${booth} 평면도에서 보기`}>
                          <Icon name="map" size={15} /> 평면도
                        </button>
                      )}
                      {!readOnly && (
                        <button onClick={() => nav.open({ kind: "editItem", id: s.id, date: s.date })} className="press-flat inline-flex h-11 items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 text-[0.86rem] font-bold text-navy ring-1 ring-inset ring-navy/15" aria-label={`${s.title} 고치기`}>
                          <Icon name="edit" size={15} /> 고치기
                        </button>
                      )}
                    </div>
                  );
                  return (
                    <li key={s.id} id={`it-${s.id}`} className={`scroll-mt-24 border-t border-line first:border-0 ${past(s) ? "opacity-50" : ""}`}>
                      {c ? (
                        <button onClick={() => openCompany(c.id)} className="flex w-full gap-2 py-3 text-left">
                          {body}
                        </button>
                      ) : (
                        <div className="flex gap-2 py-3">{body}</div>
                      )}
                      {onMap}
                      {/* The check-in opened the booth's records; from then on they are one tap away here. */}
                      {!readOnly && canCheck && (arr || records(s, c) > 0) && (
                        <div className="mb-3.5 sm:ml-[3.9rem]">
                          <BoothRecordKey item={s} n={records(s, c)} open={s.id === visitNow?.item.id} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </li>
        );
      })}
    </ol>
  );
}

// What kind of time a schedule item is, and its colour on the day bar.
type Kind = "visit" | "must" | "tour" | "meal" | "move" | "other";
const KIND_COLOR: Record<Kind, string> = { must: "#ff7a2f", visit: "#0e2f5a", tour: "#2f7fe0", meal: "#c8932b", move: "#b9c6d6", other: "#71849e" };
const KIND_LABEL: Record<Kind, string> = { must: "필수", visit: "기업 방문", tour: "테크투어", meal: "식사", move: "이동", other: "정리" };
function kindOf(s: ScheduleItem): Kind {
  if (s.kind === "필수") return "must";
  if (s.kind === "방문") return "visit";
  if (s.kind === "투어") return "tour";
  if (s.kind === "식사") return "meal";
  if (s.kind === "이동") return "move";
  return "other";
}

const STOP_SHORT: Partial<Record<StopKey, string>> = {
  hotel: "숙소",
  lvcc: "LVCC",
  lvcc_west: "웨스트홀",
  lvcc_north: "노스홀",
  lvcc_central: "센트럴홀",
  lvcc_south: "사우스홀",
  venetian: "베네시안",
  fb: "퐁텐블로",
};
const RUN_LABEL: Record<Kind, (n: number) => string> = {
  visit: (n) => `방문 ${n}`,
  must: () => "필수",
  tour: () => "테크투어",
  meal: () => "식사",
  move: () => "이동",
  other: () => "정리",
};
const lenOf = (s: ScheduleItem) => Math.max(0, endOf(s) - toMinutes(s.start));
function spanKo(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h && m ? `${h}시간 ${m}분` : h ? `${h}시간` : `${m}분`;
}

/** Width of a box, tracked as it changes; a callback ref, so it also works when the box mounts later. */
function useWidth() {
  const [w, setW] = useState(0);
  const ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    ro.current = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.current.observe(el);
  }, []);
  return [ref, w] as const;
}
// Text width with the real font when a canvas is available, else a rough guess (Hangul ~1 em, Latin ~0.62 em).
let measureCtx: CanvasRenderingContext2D | null | undefined;
function textW(t: string, fs: number) {
  if (measureCtx === undefined) measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  if (measureCtx) {
    const family = getComputedStyle(document.body).fontFamily || "sans-serif";
    measureCtx.font = `700 ${fs}px ${family}`;
    return measureCtx.measureText(t).width * 1.04;
  }
  return [...t].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.62), 0) * fs;
}
/**
 * Place labels on up to `rows` lines without overlap. Higher weight goes first; each label tries its
 * candidate x positions on row 0, then row 1… A label wider than the track, or with no room, is hidden (row -1).
 */
function place(items: { xs: number[]; w: number; weight: number }[], rows: number, W: number, gap = 6) {
  const taken: [number, number][][] = Array.from({ length: rows }, () => []);
  const out = items.map(() => ({ row: -1, x: 0 }));
  const order = items.map((_, i) => i).sort((a, b) => items[b].weight - items[a].weight);
  for (const i of order) {
    const it = items[i];
    if (it.weight < 0 || it.w > W) continue;
    done: for (let r = 0; r < rows; r++) {
      for (const x0 of it.xs) {
        const x = Math.max(0, Math.min(x0, W - it.w));
        if (taken[r].every(([a, b]) => x + it.w + gap <= a || x >= b + gap)) {
          taken[r].push([x, x + it.w]);
          out[i] = { row: r, x };
          break done;
        }
      }
    }
  }
  return out;
}
// Label colours dark enough to read on white (4.5:1); bar colours stay as the legend shows them.
const KIND_INK: Record<Kind, string> = { must: "#c2490d", visit: "#0e2f5a", tour: "#1b63c2", meal: "#8a6110", move: "#4d5d73", other: "#4d5d73" };
const MOVE_FILL = "repeating-linear-gradient(90deg, #8293aa 0 5px, transparent 5px 8px)";
const fillOf = (k: Kind) => (k === "move" ? MOVE_FILL : KIND_COLOR[k]);

/**
 * The day at a glance as a light timeline, read top to bottom: where we are (a line per building,
 * its name above), what we do (thin bars, names below), and the clock. Names are never cut: one that
 * has no room moves to a second line, or is left to the detailed list underneath. Visits and must-dos
 * always try to keep their name, however short.
 */
function DayBar({ items, groups, date, now, onPick }: { items: ScheduleItem[]; groups: Group[]; date: string; now?: number; onPick: (id: string) => void }) {
  const [box, W] = useWidth();
  if (!items.length) return null;
  const first = Math.min(...items.map((s) => toMinutes(s.start)));
  const last = Math.max(...items.map(endOf));
  const from = Math.floor(first / 60) * 60;
  const to = Math.ceil(last / 60) * 60;
  const span = Math.max(60, to - from);
  const X = (m: number) => ((Math.min(to, Math.max(from, m)) - from) / span) * W;
  const step = span > 9 * 60 ? 120 : 60;
  const hours: number[] = [];
  for (let h = from; h <= to; h += step) hours.push(h);
  if (hours[hours.length - 1] !== to) hours.push(to);

  // Runs of the same kind.
  const runs: { kind: Kind; a: number; b: number; n: number; id: string }[] = [];
  for (const s of items) {
    const k = kindOf(s);
    const a = toMinutes(s.start);
    const b = Math.max(a + 5, endOf(s));
    const r = runs[runs.length - 1];
    if (r && r.kind === k && a - r.b <= 15) {
      r.b = Math.max(r.b, b);
      r.n += 1;
    } else runs.push({ kind: k, a, b, n: 1, id: s.id });
  }
  const places = groups
    .filter((g) => g.items.length)
    .map((g) => ({ key: g.stop.key, a: Math.min(...g.items.map((s) => toMinutes(s.start))), b: Math.max(...g.items.map(endOf)) }));
  const totals = (Object.keys(KIND_LABEL) as Kind[])
    .map((k) => ({ k, min: items.filter((s) => kindOf(s) === k).reduce((a, s) => a + lenOf(s), 0) }))
    .filter((x) => x.min > 0);
  const visits = items.filter((s) => s.kind === "방문").length;
  const nowIn = now !== undefined && now >= from && now <= to;
  // What is happening now, in words, so the now line need not be read off the bars.
  const nowItem = nowIn ? items.find((s) => toMinutes(s.start) <= now! && now! < endOf(s)) : undefined;
  const nextItem = nowIn && !nowItem ? items.find((s) => toMinutes(s.start) > now!) : undefined;
  const nowPlace = nowIn ? places.find((p) => p.a <= now! && now! < p.b) : undefined;

  // Place names sit above the line; long stays first; a name on the upper row gets a thin leader down.
  const PF = 14;
  const PR = 20;
  const placeLab = places.map((p) => {
    const t = STOP_SHORT[p.key] ?? p.key;
    const w = textW(t, PF);
    const a = X(p.a);
    return { t, w, xs: [a - 4, (a + X(p.b)) / 2 - w / 2, a - w + 4], weight: p.b - p.a };
  });
  const placeAt = place(placeLab, 2, W);
  const placeRows = Math.max(1, ...placeAt.map((p) => p.row + 1));
  // Activity names sit under their bar. Visits and must-dos always try; others only from 30 minutes.
  const RF = 13.5;
  const RR = 19;
  const runLab = runs.map((r) => {
    const t = RUN_LABEL[r.kind](r.n);
    const w = textW(t, RF);
    const mid = (X(r.a) + X(r.b)) / 2;
    const key = r.kind === "visit" || r.kind === "must";
    return { t, w, xs: [mid - w / 2, X(r.a), X(r.b) - w], weight: key ? 10000 + (r.b - r.a) : r.b - r.a >= 30 ? r.b - r.a : -1 };
  });
  const runAt = place(runLab, 2, W);
  const runRows = Math.max(1, ...runAt.map((p) => p.row + 1));
  const TOP_WHERE = 24; // caption height above the place names

  return (
    <section aria-label="하루 한눈에" className="card mx-3 mt-4 px-5 pb-5 pt-5 md:mx-[var(--gut)] lg:mx-0 lg:mt-0">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="m-0 text-[1.1rem] font-bold tracking-[-0.01em]">하루 한눈에</h2>
          <p className="m-0 mt-0.5 text-[0.9rem] text-muted">
            <span className="num">{date}</span> · <span className="num">{hhmm(first)}–{hhmm(last)}</span>
            {visits > 0 && <> · 기업 방문 <span className="num">{visits}</span>개사</>}
          </p>
        </div>
      </header>

      {nowIn && (
        <p className="m-0 mt-3 flex flex-wrap items-baseline gap-x-2 text-[0.95rem]">
          <span className="num font-bold text-[#c2490d]">지금 {hhmm(now!)}</span>
          <span className="font-semibold text-ink">
            {nowItem
              ? `${nowPlace ? (STOP_SHORT[nowPlace.key] ?? nowPlace.key) + " · " : ""}${KIND_LABEL[kindOf(nowItem)]}`
              : nextItem
                ? `다음 ${hhmm(toMinutes(nextItem.start))} ${KIND_LABEL[kindOf(nextItem)]}`
                : "오늘 일정 끝"}
          </span>
        </p>
      )}

      <div ref={box} className="relative mt-4">
        {W > 0 && (
          <>
            {/* Faint hour guides behind everything, so a bar can be read against the clock. */}
            {hours.map((h) => (
              <i key={h} aria-hidden className="pointer-events-none absolute bottom-[26px] w-px bg-[#e9eef4]" style={{ left: X(h), top: TOP_WHERE }} />
            ))}

            {/* Where: one line per building, its name above. */}
            <p className="relative m-0 h-[24px] text-[0.82rem] font-semibold text-muted">어디서</p>
            <div className="relative" style={{ height: placeRows * PR }}>
              {placeLab.map((l, i) =>
                placeAt[i].row < 0 ? null : (
                  <span key={i}>
                    <span className="absolute whitespace-nowrap bg-white/85 font-bold text-ink" style={{ left: placeAt[i].x, top: (placeRows - 1 - placeAt[i].row) * PR, fontSize: PF, lineHeight: `${PR}px` }}>
                      {l.t}
                    </span>
                    {placeAt[i].row > 0 && (
                      <i aria-hidden className="absolute w-px bg-[#9aa8ba]" style={{ left: X(places[i].a), top: PR - 2, bottom: -6 }} />
                    )}
                  </span>
                ),
              )}
            </div>
            <div className="relative mt-1.5 h-[12px]">
              <span className="absolute inset-x-0 top-[5px] h-[2px] rounded-full bg-line" />
              {places.map((p, i) => {
                const c = i % 2 ? "#7b8ba1" : "#334155";
                const named = placeAt[i].row >= 0;
                return (
                  <span key={i}>
                    <span className="absolute top-[4px] h-[4px] rounded-full" style={{ left: X(p.a), width: Math.max(2, X(p.b) - X(p.a) - 2), background: c }} />
                    <span
                      className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white"
                      style={{ left: X(p.a), width: named ? 12 : 8, height: named ? 12 : 8, borderColor: c }}
                    />
                  </span>
                );
              })}
            </div>

            {/* What: thin bars, names below; both the bar and its name scroll to the item. */}
            <p className="relative m-0 mt-5 h-[24px] text-[0.82rem] font-semibold text-muted">무엇을</p>
            <div className="relative h-9">
              <span className="absolute inset-x-0 top-[16px] h-[4px] rounded-full bg-[#eef2f7]" />
              {runs.map((r) => (
                <button
                  key={r.id}
                  onClick={() => onPick(r.id)}
                  aria-label={`${hhmm(r.a)}–${hhmm(r.b)} ${RUN_LABEL[r.kind](r.n)}`}
                  className="press-flat absolute inset-y-0 flex items-center"
                  style={{ left: X(r.a), width: Math.max(6, X(r.b) - X(r.a) - 2) }}
                >
                  <span className="block h-[12px] w-full rounded-full" style={{ background: fillOf(r.kind) }} />
                </button>
              ))}
            </div>
            <div className="relative" style={{ height: runRows * RR }}>
              {runLab.map((l, i) =>
                runAt[i].row < 0 ? null : (
                  <button
                    key={runs[i].id}
                    tabIndex={-1}
                    aria-hidden
                    onClick={() => onPick(runs[i].id)}
                    className="press-flat absolute whitespace-nowrap font-bold"
                    style={{ left: runAt[i].x, top: runAt[i].row * RR, fontSize: RF, lineHeight: `${RR}px`, color: KIND_INK[runs[i].kind] }}
                  >
                    {l.t}
                  </button>
                ),
              )}
            </div>

            {/* Clock. Ticks sit on the hour; only the end labels are pulled inward. */}
            <div className="relative mt-3 h-[26px] border-t border-line">
              {hours.map((h, i) => (
                <span key={h}>
                  <i className="absolute top-0 block h-[5px] w-px bg-[#b8c3d1]" style={{ left: X(h) }} />
                  {/* A label too close to the last one is left out; its tick stays. */}
                  {(h === to || X(to) - X(h) >= 58 || i === 0) && <span
                    className="num absolute top-[6px] whitespace-nowrap text-[0.82rem] text-muted"
                    style={{ left: X(h), transform: h === from ? "none" : h === to ? "translateX(-100%)" : "translateX(-50%)" }}
                  >
                    {h / 60}시
                  </span>}
                </span>
              ))}
            </div>

            {nowIn && (
              <span className="pointer-events-none absolute bottom-[26px] z-[2] w-[2px] -translate-x-1/2 rounded-full bg-[#e8631f]" style={{ left: X(now!), top: TOP_WHERE }} aria-hidden>
                <i className="absolute -left-[3px] -top-[3px] block h-[8px] w-[8px] rounded-full bg-[#e8631f]" />
              </span>
            )}
          </>
        )}
      </div>

      <ul className="m-0 mt-4 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-[0.88rem]">
        {totals.map(({ k, min }) => (
          <li key={k} className="flex items-center gap-1.5 whitespace-nowrap">
            <i className="inline-block h-3 w-3 rounded-full" style={{ background: k === "move" ? "#8293aa" : KIND_COLOR[k] }} />
            <span className="font-semibold">{k === "visit" ? "방문" : KIND_LABEL[k]}</span>
            <span className="num text-muted">{spanKo(min)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The day's route map over the whole screen: opened by tapping the map or its expand button,
 * closed with 닫기, the back key or Escape. Pinch, drag and the +/− buttons work as on the small map.
 */
export function RouteMapFull({ date, team: shown, onClose }: { date: string; team?: string; onClose: () => void }) {
  const { seed: own, me, base, otherTeam } = useApp();
  const other = !!otherTeam && shown === otherTeam.team;
  const team = other ? otherTeam.team : (me?.team ?? "");
  const seed = other ? otherTeam.seed : own;
  const clock = useClock();
  const head = useRef<HTMLHeadingElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Once, on opening: focus the title, shut the page behind (inert, no scroll), and on closing
  // give focus back to where it was (the map or its 크게 button).
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    head.current?.focus();
    const me = shell.current;
    const others = me?.parentElement ? [...me.parentElement.children].filter((c): c is HTMLElement => c !== me && c instanceof HTMLElement && !c.inert) : [];
    others.forEach((c) => (c.inert = true));
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("keydown", k);
      others.forEach((c) => (c.inert = false));
      document.body.style.overflow = overflow;
      back?.focus?.();
    };
  }, []);
  const day = useMemo(() => {
    if (!seed || !me) return null;
    const items = daySchedule(seed, team, date);
    return { items, stops: dayStops(seed, items) };
  }, [seed, me, team, date]);
  const stops = useMemo(() => (base && seed && day ? placeStops(base, seed, day.stops) : []), [base, seed, day]);
  if (!seed || !me || !base || !day) return null;
  const focus = focusDate(seed, clock.date, clock.year);
  const isToday = !!focus && !focus.preview && date === focus.date;
  const nowItem = isToday ? day.items.find((s) => toMinutes(s.start) <= clock.minutes && clock.minutes < endOf(s)) : undefined;
  const ahead = nowItem ?? (isToday ? day.items.find((s) => toMinutes(s.start) > clock.minutes) : undefined);
  const nextIdx = isToday ? Math.max(0, stopIndexFor(day.stops, ahead ? textOf(ahead) : undefined, day.stops.length - 1)) : undefined;
  const walkCount = new Set(stops.map((s) => s.key)).size;
  const finePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: fine)").matches;
  return (
    <div ref={shell} className="map-full fixed inset-0 z-40 flex flex-col bg-night text-white" role="dialog" aria-modal="true" aria-label={`${date} 동선 지도`}>
      <header className="safe-top flex items-center gap-1 px-2 py-2">
        <BackKey />
        <div className="min-w-0 flex-1">
          <h1 ref={head} tabIndex={-1} className="m-0 text-[1.15rem] font-bold outline-none">
            {date} ({dow(date)}) {team}조 동선
          </h1>
          <p className="m-0 text-[0.85rem] text-white/65">
            장소 <span className="num">{walkCount}</span>개 · {finePointer ? "끌어서 이동, 휠로 확대" : "두 손가락으로 확대·이동"}
          </p>
        </div>
        <button type="button" onClick={onClose} className="min-h-12 shrink-0 rounded-full bg-white/10 px-5 text-base font-bold text-white ring-1 ring-inset ring-white/25">
          닫기
        </button>
      </header>
      <CityMap
        base={base}
        stops={stops}
        next={nextIdx}
        done={nextIdx}
        interactive
        className="safe-bottom min-h-0 flex-1"
        inset={{ top: 24, right: 76, bottom: 36, left: 24 }}
        label={`${date} ${team}조 동선 지도, 전체 화면`}
      />
    </div>
  );
}
