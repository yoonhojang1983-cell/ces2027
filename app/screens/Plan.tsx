// The schedule as places: pick a day, see its route (our map or the delegation's Google My Maps),
// then the day's items grouped by the building they happen in.
import { useEffect, useMemo, useState } from "react";
import { CityMap } from "../components/CityMap";
import { Icon } from "../components/Icon";
import { art, stopIndexFor, useClock, VENUE_ART } from "../lib/day";
import { placeStops } from "../lib/geo";
import { useNav, type PlanView } from "../lib/nav";
import { boothOf, companyForItem, daySchedule, endOf, focusDate, tripDates } from "../lib/plan";
import { dayStops, googleDayUrl, googleGoUrl, stopInfo, stopOfText, textOf, walking, type Stop, type StopKey } from "../lib/route";
import { useApp } from "../lib/store";
import { dow, hhmm, toMinutes } from "../lib/time";
import type { ScheduleItem } from "../lib/types";
import { MapView } from "./MapView";

const VIEWS: [PlanView, string][] = [
  ["route", "동선"],
  ["google", "Google 지도"],
  ["booth", "전시장 평면도"],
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

export function Plan() {
  const { seed, me, base } = useApp();
  const nav = useNav();
  const clock = useClock();
  const dates = useMemo(() => (seed ? tripDates(seed) : []), [seed]);
  const focus = seed ? focusDate(seed, clock.date, clock.year) : null;
  const [date, setDate] = useState<string | null>(null);
  const d = date ?? focus?.date ?? dates[0];
  const isToday = !!focus && !focus.preview && d === focus.date;
  const chips = useMemo(() => new Map<string, HTMLButtonElement>(), []);
  // Braces matter: newer browsers return a promise from scrollIntoView, and an effect must not.
  useEffect(() => {
    void chips.get(d)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [d, chips]);

  const day = useMemo(() => {
    if (!seed || !me || !d) return null;
    const items = daySchedule(seed, me.team, d);
    const stops = dayStops(seed, items);
    return { items, stops, groups: groupByPlace(seed, items, stops) };
  }, [seed, me, d]);
  const mapStops = useMemo(() => (base && seed && day ? placeStops(base, seed, day.stops) : []), [base, seed, day]);

  if (!seed || !me || !day) return <p className="m-0 rounded-[22px] bg-white p-5">일정을 받는 중이에요.</p>;
  const view = nav.planView;
  const nowItem = isToday ? day.items.find((s) => toMinutes(s.start) <= clock.minutes && clock.minutes < endOf(s)) : undefined;
  const nextIdx = isToday ? Math.max(0, stopIndexFor(day.stops, (nowItem ?? day.items.find((s) => toMinutes(s.start) > clock.minutes))?.place, day.stops.length - 1)) : undefined;

  return (
    <div className="-mx-3 -mt-4 flex flex-col">
      <div className="bg-night px-3 pb-3 pt-3 text-white">
        <ol className="scroll-x m-0 flex list-none gap-2 overflow-x-auto p-0" aria-label="날짜">
          {dates.map((x) => {
            const on = x === d;
            return (
              <li key={x}>
                <button
                  ref={(el) => {
                    if (el) chips.set(x, el);
                  }}
                  onClick={() => setDate(x)}
                  aria-current={on ? "date" : undefined}
                  className={`flex h-[4.2rem] w-[4.1rem] flex-col items-center justify-center rounded-2xl ${on ? "bg-white text-night" : "bg-white/8 text-white ring-1 ring-white/15"}`}
                >
                  <span className="num text-[1.45rem] font-semibold leading-none">{x.split("/")[1]}</span>
                  <span className={`text-[0.85rem] ${on ? "text-night/70" : "text-white/65"}`}>
                    {dow(x)}
                    {focus && !focus.preview && x === focus.date ? " · 오늘" : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-3 grid grid-cols-3 rounded-2xl bg-white/10 p-1" role="tablist" aria-label="보는 방식">
          {VIEWS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => nav.setPlanView(k)} className={`min-h-[2.9rem] rounded-xl text-[0.95rem] font-bold ${view === k ? "bg-white text-night" : "text-white/80"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === "route" && base && (
        <CityMap base={base} stops={mapStops} next={nextIdx} done={nextIdx} interactive className="h-[46dvh] min-h-[300px]" inset={{ top: 16, right: 68, bottom: 28, left: 16 }} label={`${d} ${me.team}조 동선 지도`} />
      )}

      {view === "google" && <GoogleDay mid={seed.mymaps} stops={day.stops} />}

      {view === "booth" ? (
        <div className="px-3 pt-4">
          <MapView />
        </div>
      ) : (
        <Timeline groups={day.groups} stops={day.stops} nowId={nowItem?.id} past={(s) => isToday && endOf(s) <= clock.minutes} openCompany={(id) => nav.open({ kind: "company", id })} />
      )}
    </div>
  );
}

function GoogleDay({ mid, stops }: { mid?: string; stops: Stop[] }) {
  // The frame reports "loaded" before Google draws its tiles; keep the cover a moment longer.
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col bg-night">
      {mid ? (
        <div className="relative h-[52dvh] min-h-[320px] bg-[#e8eaed]">
          <div className={`pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-night text-white/80 transition-opacity duration-500 ${loaded ? "opacity-0" : "opacity-100"}`} aria-hidden={loaded}>
            <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-white/20 border-t-sky" />
            Google 지도를 여는 중이에요
          </div>
          <iframe
            title="참관단 일정 지도(Google 내 지도)"
            src={`https://www.google.com/maps/d/embed?mid=${encodeURIComponent(mid)}&ehbc=2E312F&ll=36.1205,-115.1640&z=13`}
            className="absolute inset-0 h-full w-full border-0"
            onLoad={() => setTimeout(() => setLoaded(true), 1800)}
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      ) : (
        <p className="m-0 px-4 py-6 text-white/80">관리자가 참관단 Google 지도를 연결하면 여기에 보여요.</p>
      )}
      <div className="flex flex-wrap gap-2 px-3 py-3">
        <a href={googleDayUrl(stops)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[3rem] flex-1 items-center justify-center gap-2 rounded-2xl bg-white px-4 font-bold text-night no-underline">
          <Icon name="pin" size={20} /> 이 날 동선 길안내
        </a>
        {mid && (
          <a href={`https://www.google.com/maps/d/viewer?mid=${encodeURIComponent(mid)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[3rem] flex-1 items-center justify-center gap-2 rounded-2xl px-4 font-bold text-white no-underline ring-1 ring-white/30">
            <Icon name="external" size={20} /> Google 지도에서 열기
          </a>
        )}
      </div>
      {mid && <p className="m-0 px-4 pb-3 text-[0.88rem] text-white/65">지도가 안 보이면 관리자가 공유한 Google 계정으로 로그인했는지 확인해 주세요. 지도 왼쪽 위 목록에서 날짜·조를 골라 볼 수 있어요.</p>}
    </div>
  );
}

function Timeline({ groups, stops, nowId, past, openCompany }: { groups: Group[]; stops: Stop[]; nowId?: string; past: (s: ScheduleItem) => boolean; openCompany: (id: string) => void }) {
  const { seed } = useApp();
  return (
    <ol className="m-0 flex list-none flex-col gap-3 px-3 pt-4">
      {groups.map((g, gi) => {
        const prev = groups[gi - 1];
        const walk = prev ? walking(prev.stop.key, g.stop.key) : false;
        const first = g.items[0];
        const last = g.items[g.items.length - 1];
        return (
          <li key={`${g.stop.key}${gi}`}>
            {prev && (
              <div className="flex items-center justify-between gap-2 px-2 pb-2 text-[0.9rem] text-muted">
                <span className="flex items-center gap-2">
                  <span className="inline-block h-5 w-px bg-line" />
                  {walk ? "걸어서 이동" : "셔틀로 이동"}
                </span>
                <a href={googleGoUrl(g.stop, walk)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[2.75rem] items-center gap-1 rounded-xl px-3 font-bold text-navy no-underline">
                  <Icon name="pin" size={18} /> 길찾기
                </a>
              </div>
            )}
            <section className="overflow-hidden rounded-[22px] bg-white ring-1 ring-ink/[0.06]">
              <header className="flex items-center gap-3 border-b border-line px-4 py-3">
                <span className="flex h-14 w-[4.5rem] shrink-0 items-center justify-center">
                  {VENUE_ART[g.stop.key] ? <img src={art(VENUE_ART[g.stop.key]!)} alt="" className="h-full w-full object-contain drop-shadow-[0_4px_6px_rgba(10,30,60,0.16)]" /> : <span className="num text-[1.3rem] font-semibold text-navy/60">H</span>}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 font-bold">{g.stop.name}</p>
                  <p className="num m-0 text-[0.9rem] text-muted">
                    {first.start}–{hhmm(endOf(last))}
                  </p>
                </div>
                {g.n > 0 && g.n < stops.length - 1 && <span className="num flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-night text-[0.95rem] font-semibold text-white">{g.n}</span>}
              </header>
              <ul className="m-0 list-none px-4 py-1">
                {g.items.map((s) => {
                  const c = seed ? companyForItem(seed, s) : undefined;
                  const booth = boothOf(s.place);
                  const now = s.id === nowId;
                  const body = (
                    <>
                      <span className="num w-[3.4rem] shrink-0 pt-0.5 font-semibold">{s.start}</span>
                      <span className="relative flex w-3 shrink-0 justify-center pt-2">
                        <i className={`block h-2.5 w-2.5 rounded-full ${now ? "bg-ember ring-4 ring-ember/25" : s.kind === "방문" || s.kind === "필수" ? "bg-navy" : "bg-line"}`} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block font-bold ${now ? "text-ember" : ""}`}>{s.title}</span>
                        <span className="block text-[0.92rem] text-muted">
                          {s.kind}
                          {booth ? (
                            <>
                              {" "}
                              · 부스 <span className="num">{booth}</span>
                            </>
                          ) : s.place && s.kind !== "방문" ? ` · ${s.place}` : ""}
                          {s.minutes ? ` · ${s.minutes}분` : ""}
                        </span>
                        {c?.short && <span className="mt-0.5 block text-[0.92rem]">{c.short}</span>}
                      </span>
                      {c && <Icon name="company" size={20} className="mt-1 shrink-0 text-navy/50" />}
                    </>
                  );
                  return (
                    <li key={s.id} className={`border-t border-line first:border-0 ${past(s) ? "opacity-50" : ""}`}>
                      {c ? (
                        <button onClick={() => openCompany(c.id)} className="flex w-full gap-2 py-3 text-left">
                          {body}
                        </button>
                      ) : (
                        <div className="flex gap-2 py-3">{body}</div>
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
