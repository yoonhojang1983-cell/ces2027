// Home: the day at a glance. Field mode puts the city map, the route and the next stop first;
// review mode (after the day's last item) turns to what was recorded and what is left to send.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { CityMap, type Mate } from "../components/CityMap";
import { Icon } from "../components/Icon";
import { Button, Pill, Sheet, toast } from "../components/ui";
import { art, endOf, stopIndexFor, useDay, VENUE_ART, venueLogo, type Mode, useClock } from "../lib/day";
import { db } from "../lib/db";
import { memberXY, placeStops, stopXY } from "../lib/geo";
import { useLiveQuery } from "../lib/live";
import { ago } from "../lib/location";
import { useNav } from "../lib/nav";
import { boothOf, companyForItem, daySchedule, tripDates } from "../lib/plan";
import { googleGoUrl, stopOfText, textOf, walking } from "../lib/route";
import { useApp } from "../lib/store";
import { dateLabel, dow, hhmm, lastShuttle, lvNow, nowMs, spanText, toMinutes } from "../lib/time";
import type { News, ScheduleItem, Seed, MapBase, Member } from "../lib/types";
import { sendSentence } from "./Summary";
import { useWakeLock } from "../lib/wake";
import { CHECK_KINDS, useChecks, useTeamArrival } from "../lib/checkins";
import { useVisitNow } from "../lib/visit";
import { CaptureRow } from "../components/CaptureRow";
import { WifiSend } from "../components/WifiSend";
import { openSheet, pick } from "../lib/capture";
import { MemoNote } from "../components/MemoNote";
import { AfterVisit, endVisit, markAsked, visitToAsk } from "../components/VisitEnd";
import { memoOf } from "../lib/memo";
import { oneBooth, targetOf } from "./BoothRecord";
import { eul } from "../lib/josa";
import { DayPapers } from "./DayPapers";
import { RescoreSection, useDayScores } from "./Rescore";

const VISIT = new Set(["방문", "필수", "투어"]);

/** Everyone who shares a position, this phone included, for the maps. Hidden after 30 minutes. */
export function useMates(): { mates: Mate[]; list: { id: string; name: string; at: number; lat: number; lng: number; me: boolean }[] } {
  const { news, seed, base, me, settings } = useApp();
  const tick = useClock().minutes; // re-check ages every minute, also with no network
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => matesOf(news, seed, base, me, settings.share), [news, seed, base, me, settings.share, tick]);
}
function matesOf(news: News | null, seed: Seed | null, base: MapBase | null, me: Member | null, shareOn: boolean) {
  if (!news || !seed || !base || !shareOn) return { mates: [], list: [] };
  const now = Date.now();
  const fresh = news.locations.filter((l) => now - l.at < 30 * 60_000);
  const list = fresh.map((l) => {
    const m = seed.members.find((x) => x.id === l.id);
    return { id: l.id, name: m?.name ?? "참관단", at: l.at, lat: l.lat, lng: l.lng, me: l.id === me?.id, team: m?.team ?? "A", acc: l.acc };
  });
  const mates: Mate[] = list.map((l) => ({
    id: l.id,
    label: l.me ? "나" : l.name.length >= 3 ? l.name.slice(1, 3) : l.name,
    name: l.me ? "나" : l.name,
    team: l.team as "A" | "B",
    xy: memberXY(base, { ...l, hall: "" }),
    stale: now - l.at > 10 * 60_000,
    acc: l.acc,
    me: l.me,
  }));
  // Me first, then my own team, then the others; newest first within each.
  const mine = (t: string) => Number(t === me?.team);
  return { mates, list: list.sort((a, b) => Number(b.me) - Number(a.me) || mine(b.team) - mine(a.team) || b.at - a.at) };
}

/** Straight-line distance (rounded to 10 m) and an 8-way compass direction from a to b. */
function apart(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const k = Math.PI / 180;
  const dy = (b.lat - a.lat) * 111_320;
  const dx = (b.lng - a.lng) * 111_320 * Math.cos(a.lat * k);
  const m = Math.round(Math.hypot(dx, dy) / 10) * 10;
  const deg = (Math.atan2(dx, dy) / k + 360) % 360;
  const dir = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"][Math.round(deg / 45) % 8];
  return { m, dir };
}

const MODES: { m: Mode; title: string; sub: string }[] = [
  { m: "field", title: "현장", sub: "동선·체크인" },
  { m: "review", title: "정리", sub: "회의·일지" },
];

/** Field or review: a slim switch that says what each is for, so nobody has to press it to find out. */
function ModeBar({ day }: { day: Day }) {
  const idx = day.mode === "field" ? 0 : 1;
  const manual = day.chosen && day.mode !== day.auto;
  return (
    // On a wide screen the bar stays under the header (76px, like the schedule's day bar), so the map never moves.
    <div className="bleed -mt-4 bg-night pb-2.5 pt-1.5 text-white lg:sticky lg:top-[calc(60px+env(safe-area-inset-top))] lg:z-20 lg:flex lg:h-[76px] lg:items-center lg:py-0">
      <div className="gut flex w-full items-center gap-2">
        <div role="radiogroup" aria-label="화면 모드" className="relative grid min-w-0 flex-1 grid-cols-2 rounded-full bg-white/[0.07] p-[3px] ring-1 ring-inset ring-white/10 md:max-w-[26rem] md:flex-none md:basis-[26rem]">
          <span aria-hidden className="seg-thumb pointer-events-none absolute bottom-[3px] left-[3px] top-[3px] w-[calc(50%-3px)] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.25),0_4px_12px_rgba(0,0,0,0.2)]" style={{ transform: `translateX(${idx * 100}%)` }} />
          {MODES.map((x) => {
            const on = day.mode === x.m;
            return (
              <button
                key={x.m}
                role="radio"
                aria-checked={on}
                aria-label={`${x.title}: ${x.sub}`}
                onClick={() => day.setMode(x.m)}
                className={`press-flat relative z-[1] flex min-h-11 min-w-0 items-center justify-center whitespace-nowrap rounded-full px-2 transition-colors duration-200 ${on ? "text-night" : "text-white/90"}`}
              >
                <span className="inline-flex min-w-0 items-baseline gap-1.5">
                  <b className={`text-[0.98rem] ${on ? (x.m === "field" ? "text-ember" : "text-navy") : ""}`}>{x.title}</b>
                  {/* On a narrow phone with the extra button the short purpose moves out of the way. */}
                  <span className={`truncate text-[0.76rem] font-semibold ${on ? "text-night/70" : "text-white/70"} ${manual ? "hidden min-[400px]:inline" : ""}`}>{x.sub}</span>
                </span>
              </button>
            );
          })}
        </div>
        {manual ? (
          <button onClick={day.autoAgain} className="press-flat min-h-11 shrink-0 whitespace-nowrap rounded-full px-3 text-[0.8rem] font-bold text-sky ring-1 ring-inset ring-white/15" aria-label="직접 고른 화면이에요. 시간에 맞춰 자동 전환으로 되돌리기">
            자동 전환
          </button>
        ) : (
          <p className="m-0 hidden text-[0.82rem] text-white/70 md:block">
            {day.mode === "field" ? "일정이 끝나면 저절로 정리 화면으로 바뀌어요." : "다음 날 아침엔 현장 화면으로 바뀌어요."}
          </p>
        )}
      </div>
    </div>
  );
}

export function Home() {
  const { me, seed } = useApp();
  const day = useDay();
  useWakeLock(day.mode === "field");
  if (!seed || !me || !day.view) {
    return <p className="m-0 rounded-[22px] bg-white p-5">일정을 받는 중이에요. 인터넷에 연결되어 있는지 확인해 주세요.</p>;
  }
  return (
    <>
      <ModeBar day={day} />
      {day.mode === "field" ? <Field day={day} /> : <Review day={day} />}
    </>
  );
}

type Day = ReturnType<typeof useDay>;

function Field({ day }: { day: Day }) {
  const { seed, base, me, news, memberName, settings, editPlan } = useApp();
  const nav = useNav();
  const { view, clock } = day;
  const v = view!;
  const { checks, check } = useChecks();
  // "미방문 · 일정 빼기": the same as 이 일정 취소 in the edit sheet, one tap from the field card.
  const [skipping, setSkipping] = useState(false);
  async function skip(s: ScheduleItem) {
    // What the evening briefing does with it: a planned visit stays as not visited; an item added on
    // site or a tour simply goes.
    const planned = (s.kind === "방문" || s.kind === "필수") && !(s.edited && !s.edited.from);
    const after = planned ? "저녁 회의 브리핑에는 미방문으로 남아요." : "저녁 회의 브리핑에서도 빠져요.";
    if (!window.confirm(`'${s.title}'에 가지 않고 ${me?.team}조 일정에서 뺄까요?\n${me?.team}조 모두의 일정에서 빠지고, ${after}`)) return;
    setSkipping(true);
    try {
      await editPlan({ schedule: s.id, deleted: true });
      // Undo: an item as planned goes back to the plan; one already changed or added on site is saved
      // again as it was (the latest change wins, so it is no longer taken off).
      const undo = () =>
        void (s.edited ? editPlan({ schedule: s.id, date: s.date, start: s.start, minutes: s.minutes, kind: s.kind, title: s.title, place: s.place, note: s.note }) : editPlan({ schedule: s.id, reset: true }))
          .then(() => toast("일정을 되돌렸어요."))
          .catch(() => toast("되돌리지 못했어요. 일정 탭의 [고치기]에서 되돌려 주세요."));
      toast(`${eul(s.title)} 일정에서 뺐어요. 다음 일정으로 넘어가요.`, undo);
    } catch {
      toast("일정에서 빼지 못했어요. 한 번 더 눌러 주세요.");
    } finally {
      setSkipping(false);
    }
  }
  const arrival = useTeamArrival(checks);
  const { mates } = useEveryone();
  const stops = useMemo(() => (base && seed ? placeStops(base, seed, v.stops) : []), [base, seed, v.stops]);
  // The card follows the team: a visit in progress first (even past its slot), otherwise the first item
  // from now on that the team has not finished.
  const open = useVisitNow();
  const ahead = [v.now, v.next, ...v.later].filter(Boolean) as ScheduleItem[];
  const undone = (s: ScheduleItem) => !(CHECK_KINDS.has(s.kind) && arrival(s.id)?.left);
  const [, answered] = useState(0);
  const ask = v.preview || !seed ? undefined : visitToAsk(seed.schedule.filter((s) => s.team === me?.team && s.date === v.date), arrival, Date.now());
  const main = v.preview ? (v.now ?? v.next) : (open?.item ?? ahead.find(undone) ?? v.now ?? v.next);
  const visiting = !!main && !v.preview && CHECK_KINDS.has(main.kind) && !!arrival(main.id) && !arrival(main.id)!.left;
  const hasNext = !!main && ahead.some((s) => s.id !== main.id && undone(s) && toMinutes(s.start) >= toMinutes(main.start));
  const headIdx = main ? stopIndexFor(v.stops, textOf(main), v.preview ? 0 : v.stops.length - 1) : 0;
  const company = main && companyForItem(seed!, main);
  const booth = main && boothOf(main.place);
  const mainStop = v.stops[headIdx];
  const startsIn = main && main !== v.now && !v.preview ? toMinutes(main.start) - clock.minutes : 0;
  const left = lastShuttle(v.date) - clock.minutes;
  const pinned = (news?.notices ?? []).filter((n) => !n.acked).sort((a, b) => b.at - a.at);
  const later = ahead.filter((s) => s.id !== main?.id && undone(s) && toMinutes(s.start) >= toMinutes(main?.start ?? "00:00")).slice(0, 3);
  const korea = (clock.minutes + 17 * 60) % (24 * 60);

  return (
    <div className="bleed flex flex-col lg:mx-0 lg:mt-[16px] lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(25rem,1fr)] lg:items-start lg:gap-6">
      <div className="relative lg:sticky lg:top-[calc(152px+env(safe-area-inset-top))] lg:overflow-hidden lg:rounded-[28px] lg:shadow-[0_24px_60px_-34px_rgba(10,30,60,0.7)]">
        <CityMap base={base!} stops={stops} mates={mates} next={headIdx} done={v.preview ? 0 : headIdx} className="h-[44dvh] min-h-[300px] lg:h-[calc(100dvh-248px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] lg:min-h-[260px]" inset={{ top: 84, bottom: 92, left: 16, right: 16 }} label={`오늘 동선과 동료 위치 지도. 방문할 곳 ${stops.length}개`}>
          <button onClick={() => nav.open({ kind: "mates" })} className="press-flat absolute inset-0 z-0" aria-label="지도 크게 보기" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-night from-15% to-transparent" />
          <div className="absolute left-4 top-3 text-white">
            <p className="num m-0 text-[1.55rem] font-semibold leading-tight">
              {v.date.replace("/", ".")} <span className="text-[1rem] font-medium text-white/70">{dow(v.date)}요일</span>
            </p>
            <p className="m-0 text-[0.9rem] text-white/75">
              {me!.team}조 · 현지 <span className="num">{hhmm(clock.minutes)}</span> · 한국 <span className="num">{hhmm(korea)}</span>
            </p>
          </div>
          <div className="absolute bottom-10 left-3 z-10 flex flex-wrap gap-2">
            <button onClick={() => nav.open({ kind: "mates" })} className="flex min-h-[2.5rem] items-center gap-1.5 rounded-full bg-white px-3.5 text-[0.88rem] font-bold text-night shadow-lg">
              <Icon name="people" size={17} />
              출장자 위치 {mates.filter((m) => !m.me).length ? <span className="num">{mates.filter((m) => !m.me).length}명</span> : settings.share ? "" : "· 공유 꺼짐"}
            </button>
          </div>
          <span className="pointer-events-none absolute bottom-10 right-3 z-10 flex items-center gap-1 rounded-full bg-night/70 px-3 py-1.5 text-[0.85rem] font-semibold text-white ring-1 ring-white/15">
            <Icon name="expand" size={16} /> 크게
          </span>
        </CityMap>
      </div>

      <div className="gut relative z-10 -mt-7 flex flex-col gap-4 rounded-t-[28px] bg-paper pb-2 pt-4 lg:mt-0 lg:rounded-none lg:bg-transparent lg:px-0 lg:pt-0">
        {pinned.slice(0, 2).map((n) => (
          <button key={n.id} onClick={() => nav.open({ kind: "notices" })} className={`rounded-[20px] p-4 text-left ring-1 ${n.important || n.sos ? "bg-[#fff4f2] ring-alert/40" : "bg-white ring-ink/10"}`}>
            <span className="mb-1 flex items-center gap-2">
              <Pill tone={n.important || n.sos ? "alert" : "navy"}>{n.sos ? "SOS" : n.important ? "중요 공지" : "공지"}</Pill>
              <span className="text-[0.9rem] text-muted">{memberName(n.from)}</span>
            </span>
            <span className="block text-[1.1rem] font-bold">{n.body}</span>
            <span className="mt-1 block text-[0.95rem] font-semibold text-navy">눌러서 [확인했어요]</span>
          </button>
        ))}

        {v.preview && (
          <div className="flex items-center gap-3 rounded-[20px] bg-white p-3 card-edge">
            <img src={art("art/mode-field.webp")} alt="" className="h-16 w-16 shrink-0 object-contain" />
            <p className="m-0 text-[0.98rem]">
              출장 전이에요. <b className="num">{dateLabel(v.date)}</b> 일정을 미리 보여 드려요.
            </p>
          </div>
        )}

        {ask && (
          <AfterVisit
            target={targetOf(ask, companyForItem(seed!, ask))}
            onDone={() => {
              markAsked(ask.id);
              answered((n) => n + 1);
            }}
          />
        )}
        {main ? (
          <article className="rounded-[24px] bg-white p-5 shadow-[0_18px_40px_-28px_rgba(10,30,60,0.55)] card-edge">
            <div className="flex items-center justify-between gap-3">
              <p className="m-0 text-[1rem] font-bold text-ember">
                {visiting ? "방문 중" : main === v.now ? "지금" : "다음"}
                {!visiting && startsIn > 0 && startsIn < 12 * 60 ? ` · ${spanText(startsIn)} 뒤` : ""}
              </p>
              {/* The time, booth or name of this item turned out different on the spot: change it right here
                  (the same sheet as the schedule tab; the whole team sees the change). */}
              <span className="flex shrink-0 items-center gap-2">
                <span className="num text-[1rem] text-muted">
                  {main.start}–{hhmm(endOf(main))}
                </span>
                <button onClick={() => nav.open({ kind: "editItem", id: main.id, date: main.date })} className="press-flat inline-flex h-10 items-center gap-1 whitespace-nowrap rounded-full bg-white px-3 text-[0.9rem] font-bold text-navy ring-1 ring-inset ring-navy/15" aria-label={`${main.title} 일정 고치기`}>
                  <Icon name="edit" size={15} /> 고치기
                </button>
              </span>
            </div>
            <div className="mt-1 flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="m-0 text-[1.55rem] font-bold leading-snug">{main.title}</h2>
                <p className="m-0 mt-1 text-[1rem] text-muted">
                  {main.place.replace(/\s*\d{4,6}\s*$/, "")}
                  {booth && (
                    <>
                      {" "}
                      부스 <b className="num text-ink">{booth}</b>
                    </>
                  )}
                </p>
                {main.note && !memoOf(main) && <p className="m-0 mt-1 text-[0.95rem] text-muted">{main.note}</p>}
              </div>
              {mainStop && VENUE_ART[mainStop.key] && (
                <span className="-mr-2 -mt-1 flex w-24 shrink-0 flex-col items-center gap-1">
                  <img src={art(VENUE_ART[mainStop.key]!)} alt="" className="h-20 w-24 object-contain" />
                  {(() => {
                    const logo = venueLogo(mainStop.key, seed);
                    return logo ? <img src={logo.src} alt={logo.alt} className="h-5 w-auto max-w-[6rem] object-contain" /> : null;
                  })()}
                </span>
              )}
            </div>

            {memoOf(main) && <MemoNote text={memoOf(main)!} className="mt-3" />}

            {!v.preview &&
              CHECK_KINDS.has(main.kind) &&
              (!arrival(main.id) ? (
                // A planned booth either gets visited (check in) or is given up on site: taking it off
                // the team's schedule moves the card on to the next one, and the briefing lists it as not visited.
                <div className="mt-4 grid grid-cols-[1.7fr_1fr] gap-2">
                  <Button big tone="ember" className="w-full" disabled={skipping} onClick={() => check(main, "arrive")}>
                    도착했어요
                  </Button>
                  <Button big tone="secondary" className="w-full !px-2" disabled={skipping} onClick={() => void skip(main)} aria-label={`${main.title} 방문하지 않고 일정에서 빼기`}>
                    <span className="flex flex-col items-center leading-tight">
                      <span>미방문</span>
                      <span className="text-[0.8rem] font-semibold text-muted">일정 빼기</span>
                    </span>
                  </Button>
                </div>
              ) : !arrival(main.id)!.left ? (
                <>
                  {arrival(main.id)!.by !== me!.id && (
                    <p className="m-0 mt-3 text-[0.92rem] font-semibold text-ok">
                      {memberName(arrival(main.id)!.by).split(" ")[0]}님이 <span className="num">{hhmm(lvNow(arrival(main.id)!.at).minutes)}</span>에 {me!.team}조 도착을 알렸어요
                    </p>
                  )}
                  <div className="mt-4">
                    <CaptureRow big target={{ companyId: company?.id, companyName: company?.name ?? main.title, scheduleId: main.id }} onList={() => nav.open({ kind: "booth", id: main.id })} />
                  </div>
                  <Button big className="mt-3 w-full" onClick={() => void (oneBooth(main) ? endVisit(targetOf(main, company), () => check(main, "leave")) : check(main, "leave"))}>
                    {hasNext ? "방문 끝 → 다음" : "방문 끝"}
                  </Button>
                </>
              ) : (
                <p className="m-0 mt-4 rounded-2xl bg-paper p-3 text-center font-bold text-ok">방문을 마쳤어요</p>
              ))}

            {!v.preview && (
              <button onClick={() => nav.open({ kind: "editItem", date: v.date, visit: true, arrive: true })} className="press-flat mt-3 flex min-h-[3rem] w-full items-center justify-center gap-2 rounded-2xl font-bold text-navy ring-1 ring-inset ring-navy/15">
                <Icon name="plus" size={20} /> 계획에 없던 부스에 도착했어요
              </button>
            )}

            <div className="mt-4 grid grid-cols-4 gap-1 border-t border-line pt-3">
              {mainStop && (
                <Quick href={googleGoUrl(mainStop, headIdx > 0 && walking(v.stops[headIdx - 1].key, mainStop.key))} icon="pin" label="길찾기" />
              )}
              <Quick onClick={() => nav.showOnMap(booth)} icon="map" label="부스 위치" />
              {company ? <Quick onClick={() => nav.open({ kind: "company", id: company.id })} icon="company" label="기업 카드" /> : <Quick onClick={() => nav.record(undefined, main.id)} icon="camera" label="기록" />}
              <Quick onClick={() => nav.open({ kind: "interpret" })} icon="translate" label="통역" />
            </div>
          </article>
        ) : (
          <p className="m-0 rounded-[22px] bg-white p-5">오늘 남은 일정이 없어요. 수고 많으셨어요.</p>
        )}

        {!v.preview && left > 0 && left < 12 * 60 && (
          <p className={`m-0 rounded-2xl px-4 py-3 font-bold ${left <= 30 ? "bg-[#fde8e6] text-alert" : "bg-white"}`}>
            퇴근 셔틀 막차 <span className="num">{hhmm(lastShuttle(v.date))}</span>까지 {spanText(left)}
          </p>
        )}

        <DayStrip day={day} active={headIdx} />

        <button onClick={() => nav.open({ kind: "amenities", at: mainStop?.key })} className="flex min-h-[3.6rem] items-center gap-3 rounded-[20px] bg-white px-4 text-left card-edge">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-paper text-navy">
            <Icon name="food" size={22} />
          </span>
          <span className="min-w-0 flex-1">
            <b className="block">근처 식당·카페·편의점</b>
            <span className="block truncate text-[0.88rem] text-muted">{mainStop ? `${mainStop.key === "hotel" ? "호텔" : mainStop.name} 주변` : "지금 있는 곳 주변"} · 걸어서 몇 분인지 보여요</span>
          </span>
        </button>

        {later.length > 0 && (
          <section className="rounded-[22px] bg-white px-5 py-3 card-edge">
            <h2 className="m-0 py-1 sec-title">이어서</h2>
            <ul className="m-0 list-none p-0">
              {later.map((s) => (
                <li key={s.id} className="flex gap-4 border-t border-line py-3 first:border-0">
                  <span className="num w-14 shrink-0 pt-0.5 font-semibold">{s.start}</span>
                  <span className="min-w-0">
                    <span className="block font-bold">{s.title}</span>
                    <span className="block truncate text-[0.92rem] text-muted">{s.place}</span>
                  </span>
                </li>
              ))}
            </ul>
            <button onClick={() => nav.setTab("plan")} className="min-h-[3rem] w-full rounded-2xl text-[1rem] font-bold text-navy">
              하루 일정 모두 보기
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

function Quick({ icon, label, onClick, href }: { icon: string; label: string; onClick?: () => void; href?: string }) {
  const cls = "flex min-h-[4.2rem] flex-col items-center justify-center gap-1 rounded-2xl text-[0.9rem] font-semibold text-navy active:bg-paper";
  const body: ReactNode = (
    <>
      <Icon name={icon} size={24} />
      {label}
    </>
  );
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${cls} no-underline`}>
      {body}
    </a>
  ) : (
    <button onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

/** The day's buildings in order, with the illustration of each venue and how to get there. */
export function DayStrip({ day, active }: { day: Day; active?: number }) {
  const v = day.view!;
  const first = (key: string) => v.items.find((s) => stopOfText(s.place, null) === key || (key.startsWith("lvcc") && stopOfText(s.place, null) === "lvcc"));
  return (
    <section aria-label="오늘 동선">
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className="m-0 sec-title">오늘 동선</h2>
        <span className="text-[0.9rem] text-muted">{v.stops.length - 1}번 이동</span>
      </div>
      <ol className="scroll-x bleed gut my-0 flex list-none gap-2 overflow-x-auto pb-1 lg:mx-0 lg:px-0">
        {v.stops.map((st, i) => {
          const prev = v.stops[i - 1];
          const at = st.key === "hotel" ? (i === 0 ? v.items[0]?.start : undefined) : first(st.key)?.start;
          const on = i === active;
          return (
            <li key={`${st.key}${i}`} className="flex shrink-0 items-center gap-2">
              {prev && <span className="text-[0.8rem] font-semibold text-muted">{walking(prev.key, st.key) ? "도보" : "셔틀"}</span>}
              <div className={`flex w-[8.6rem] flex-col overflow-hidden rounded-[18px] ${on ? "bg-night text-white" : "bg-white card-edge"}`}>
                <div className="flex h-[5rem] items-end justify-center px-2 pt-2">
                  {VENUE_ART[st.key] ? (
                    <img src={art(VENUE_ART[st.key]!)} alt="" className="h-full w-full object-contain drop-shadow-[0_6px_8px_rgba(10,30,60,0.18)]" />
                  ) : (
                    <span className="num text-[1.6rem] font-semibold text-navy/60">H</span>
                  )}
                </div>
                <div className="px-3 py-2">
                  <p className="m-0 flex items-baseline gap-1.5 text-[0.95rem] font-bold leading-tight">
                    {st.key !== "hotel" && <span className={`num ${on ? "text-ember" : "text-navy"}`}>{i}</span>}
                    <span className="truncate">{st.key === "hotel" ? "호텔" : st.name.replace("Venetian Expo", "Venetian").replace("LVCC ", "")}</span>
                  </p>
                  <p className={`num m-0 text-[0.85rem] ${on ? "text-white/70" : "text-muted"}`}>{at ?? (i === v.stops.length - 1 ? "귀가" : "")}</p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Review({ day }: { day: Day }) {
  const { seed, me, sync, online, base } = useApp();
  const nav = useNav();
  const { mates } = useMates();
  const v = day.view!;
  const scores = useDayScores(v.date);
  const { checks } = useChecks();
  const arrival = useTeamArrival(checks);
  const stops = useMemo(() => (base && seed ? placeStops(base, seed, v.stops) : []), [base, seed, v.stops]);
  // From local (Las Vegas) midnight of the day shown.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const since = useMemo(() => Math.floor((nowMs() - day.clock.minutes * 60_000) / 60_000) * 60_000, [day.clock.date]);
  const today = useLiveQuery(() => db.captures.where("createdAt").above(since).filter((c) => !c.deletedAt).toArray(), [since]) ?? [];
  const visits = v.items.filter((s) => VISIT.has(s.kind));
  const done = visits.filter((s) => arrival(s.id)).length;
  const dates = tripDates(seed!);
  const tomorrow = dates[dates.indexOf(v.date) + 1];
  const nextItems = tomorrow ? daySchedule(seed!, me!.team, tomorrow).slice(0, 3) : [];
  const photos = today.filter((c) => c.thumb).slice(0, 8);
  const visitedCos = ["A", "B"].flatMap((t) => scores.rowsOf(t).filter((r) => r.visited).map((r) => [t, r] as const));

  return (
    <div className="bleed flex flex-col">
      <div className="relative h-[36dvh] min-h-[260px] overflow-hidden bg-night lg:h-[30dvh]">
        <img src={art("art/hero-night.webp")} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_40%] opacity-80" />
        <div className="absolute inset-0 bg-gradient-to-b from-night/70 via-transparent to-night" />
        <div className="absolute bottom-10 left-4 right-4 text-white">
          <p className="num m-0 text-[1rem] text-white/70">
            {v.date.replace("/", ".")} {dow(v.date)}요일 · {me!.team}조
          </p>
          <h1 className="m-0 text-[2rem] font-bold leading-tight">오늘 하루 정리</h1>
        </div>
      </div>

      <div className="gut relative z-10 -mt-7 flex flex-col gap-4 rounded-t-[28px] bg-paper pb-2 pt-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
        {/* First thing in the evening: the meeting runs from this, both teams' records of the day as slides, one company each. */}
        <section className="flex items-center gap-4 rounded-[22px] bg-white p-4 card-edge lg:col-span-2 lg:px-6">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-night text-white">
            <Icon name="today" size={28} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[1.06rem] font-bold">회의 브리핑</span>
            <span className="block text-[0.92rem] text-muted">두 조가 오늘 남긴 사진·영상·메모를 기업별 장표로 모았어요. 회의 때 태블릿이나 TV에 띄워요.</span>
          </span>
          <Button className="shrink-0" onClick={() => nav.open({ kind: "brief", date: v.date })}>
            열기
          </Button>
        </section>

        <dl className="m-0 grid grid-cols-3 rounded-[22px] lg:col-span-2 bg-white py-4 card-edge">
          {(
            [
              ["방문", `${done}/${visits.length}`],
              ["오늘 기록", `${today.length}`],
              ["보낼 것", `${sync.waiting}`],
            ] as const
          ).map(([k, val], i) => (
            <div key={k} className={`flex flex-col items-center ${i ? "border-l border-line" : ""}`}>
              <dt className="text-[0.9rem] text-muted">{k}</dt>
              <dd className="num m-0 text-[1.7rem] font-semibold">{val}</dd>
            </div>
          ))}
        </dl>

        <section className="rounded-[22px] bg-white px-5 py-3 card-edge">
          <h2 className="m-0 py-1 sec-title">오늘 방문 일정</h2>
          {visits.length === 0 ? (
            <p className="m-0 py-2 text-muted">오늘은 기업 방문 일정이 없어요.</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {visits.map((s) => {
                const c = companyForItem(seed!, s);
                const n = today.filter((r) => (c && r.companyId === c.id) || r.scheduleId === s.id).length;
                return (
                  <li key={s.id} className="flex items-center gap-3 border-t border-line py-3 first:border-0">
                    <span className="num w-14 shrink-0 text-muted">{s.start}</span>
                    <button onClick={() => c && nav.open({ kind: "company", id: c.id })} className="min-w-0 flex-1 text-left">
                      <span className="block truncate font-bold">{s.title}</span>
                      <span className="block text-[0.9rem]">
                        <span className={arrival(s.id) ? "font-semibold text-[#12805c]" : "text-muted"}>{arrival(s.id) ? "방문 완료" : "방문 표시 없음"}</span>
                        <span className="text-muted"> · </span>
                        <span className={n ? "text-muted" : "font-semibold text-[#c94d00]"}>{n ? `기록 ${n}건` : "기록 없음"}</span>
                      </span>
                    </button>
                    <button onClick={() => nav.record(c?.id, s.id)} className="min-h-[3rem] shrink-0 rounded-2xl px-3 font-bold text-navy ring-1 ring-navy/25">
                      {n ? "더하기" : "남기기"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <button onClick={() => nav.open({ kind: "editItem", date: v.date, visit: true })} className="mt-1 flex min-h-[3rem] w-full items-center justify-center gap-2 border-t border-line pt-2 font-bold text-navy">
            <Icon name="plus" size={20} /> 계획 외 방문 추가
          </button>
        </section>

        <RescoreSection date={v.date} />

        {/* The meeting is over: close the day, and the log (after the last day, the trip report) is written on the admin's PC. */}
        <DayPapers date={v.date} visited={visitedCos.length} scored={visitedCos.filter(([t, r]) => scores.doneToday(t, r)).length} waiting={sync.waiting} />

        {photos.length > 0 && (
          <section aria-label="오늘 찍은 사진">
            <div className="grid grid-cols-4 gap-1.5">
              {photos.map((p) => (
                <img key={p.id} src={p.thumb} alt="" className="aspect-square w-full rounded-xl object-cover" />
              ))}
            </div>
            <button onClick={() => nav.setTab("summary")} className="mt-1 min-h-[3rem] w-full rounded-2xl font-bold text-navy">
              기록 모두 보기
            </button>
          </section>
        )}

        <section className="rounded-[22px] bg-night p-4 text-white">
          <div className="flex items-center gap-4">
            <img src={art("art/mode-review.webp")} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover" />
            <div className="min-w-0 flex-1">
              <p className="m-0 font-bold">오늘 찍고 녹음한 것 담기</p>
              <p className="m-0 text-[0.92rem] text-white/75">{sendSentence(sync.waiting, sync.sent, online, sync.originals)}</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <WifiSend ghost />
            <Button tone="ghost" className="!min-h-[2.8rem] !text-[0.95rem]" onClick={() => pick("photo", {}, "album", { sort: true })}>
              사진·영상 담기
            </Button>
            <Button tone="ghost" className="!min-h-[2.8rem] !text-[0.95rem]" onClick={() => pick("audio", {}, "album", { sort: true })}>
              녹음 파일 담기
            </Button>
            <Button tone="ghost" className="!min-h-[2.8rem] !text-[0.95rem]" onClick={() => openSheet("tiro", {})}>
              회의 녹음 링크
            </Button>
            <Button tone="ghost" className="!min-h-[2.8rem] !text-[0.95rem]" onClick={() => nav.setTab("summary")}>
              보내기 확인
            </Button>
          </div>
        </section>

        {nextItems.length > 0 && (
          <section className="rounded-[22px] bg-white px-5 py-3 card-edge">
            <h2 className="m-0 py-1 sec-title">
              내일 <span className="num">{tomorrow}</span> {dow(tomorrow)}요일 첫 일정
            </h2>
            <ul className="m-0 list-none p-0">
              {nextItems.map((s) => (
                <li key={s.id} className="flex gap-4 border-t border-line py-3 first:border-0">
                  <span className="num w-14 shrink-0 font-semibold">{s.start}</span>
                  <span className="min-w-0">
                    <span className="block font-bold">{s.title}</span>
                    <span className="block truncate text-[0.92rem] text-muted">{s.place}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {base && stops.length > 1 && (
          <section className="overflow-hidden rounded-[22px] card-edge">
            <button onClick={() => nav.open({ kind: "mates" })} className="press-flat block w-full text-left" aria-label="지도 크게 보기">
              <CityMap base={base} stops={stops} mates={mates} done={stops.length} className="h-52" inset={{ top: 12, bottom: 12, left: 12, right: 12 }} label="오늘 다녀온 길과 동료 위치" />
              <span className="flex items-center justify-between bg-white px-4 py-3 text-[0.95rem] text-muted">
                오늘 다녀온 길 · {stops.length - 1}번 이동{mates.length ? ` · 동료 ${mates.length}명` : ""}
                <span className="font-bold text-navy">크게 보기</span>
              </span>
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

/** The big map: everyone sharing, the route, and a way to each of them. */
/** Everyone on the trip: a live position when the member shares it, otherwise the building of their
 *  last check-in today (from the schedule), otherwise nothing. */
function useEveryone() {
  const { seed, planSeed, base, news, me } = useApp();
  const { list } = useMates();
  const { checks } = useChecks();
  const tick = useClock().minutes;
  return useMemo(() => {
    if (!seed || !base || !me) return { people: [], mates: [] as Mate[] };
    const now = Date.now();
    const today = lvNow(now).date;
    const items = new Map([...(planSeed?.schedule ?? []), ...seed.schedule].map((s) => [s.id, s]));
    // My own check-ins count at once, before the relay has them.
    const rows = [
      ...(news?.checkins ?? []).filter((c) => !(c.member === me.id && c.schedule in checks)),
      ...Object.entries(checks).map(([schedule, c]) => ({ member: me.id, schedule, arrive: c.arrive, title: undefined as string | undefined, place: undefined as string | undefined })),
    ];
    const people = seed.members.map((m) => {
      const live = list.find((l) => l.id === m.id);
      // Only today's check-ins (Las Vegas date): yesterday's building says nothing about now.
      // Teams move together: any teammate's check-in today places the whole team.
      const mates = new Set(seed.members.filter((x) => x.team === m.team).map((x) => x.id));
      const todays = rows
        .filter((c) => mates.has(c.member) && c.arrive && c.arrive <= now + 5 * 60_000 && lvNow(c.arrive).date === today)
        .sort((a, b) => b.arrive! - a.arrive!);
      // The latest check-in whose building the map knows (an unknown place falls back to the one before).
      let found: { at: number; item: ScheduleItem; xy?: [number, number]; by: string } | undefined;
      for (const last of todays) {
        // The name and place the member saw when checking in (their team may have changed the item).
        const known = items.get(last.schedule);
        if (!known && !last.title) continue;
        const item = { ...(known ?? { id: last.schedule, date: today, team: m.team, start: "", minutes: 0, kind: "방문", note: "" }), title: last.title || known?.title || "", place: last.place || known?.place || "" } as ScheduleItem;
        const key = stopOfText(textOf(item), null);
        const xy = key && key !== "same" ? stopXY(base, seed, key) : /LVCC/i.test(item.place) ? stopXY(base, seed, "lvcc") : undefined;
        found ??= { at: last.arrive!, item, xy, by: last.member };
        if (xy) {
          found = { at: last.arrive!, item, xy, by: last.member };
          break;
        }
      }
      return { m, me: m.id === me.id, live, check: found };
    });
    // Several people checked in at one building: spread their tags in a small ring.
    const seen = new Map<string, number>();
    const mates: Mate[] = [];
    for (const p of people) {
      const short = p.me ? "나" : p.m.name.length >= 3 ? p.m.name.slice(1, 3) : p.m.name;
      if (p.live) {
        mates.push({ id: p.m.id, label: short, name: p.me ? "나" : p.m.name, team: p.m.team, xy: memberXY(base, { ...p.live, hall: "", acc: 0 }), stale: now - p.live.at > 10 * 60_000, acc: 0, me: p.me });
      } else if (p.check?.xy) {
        const k = p.check.xy.join(",");
        const i = seen.get(k) ?? 0;
        seen.set(k, i + 1);
        const a = (i * 2 * Math.PI) / 6;
        const r = i ? 70 : 0;
        mates.push({ id: p.m.id, label: short, name: p.me ? "나" : p.m.name, team: p.m.team, xy: [p.check.xy[0] + Math.cos(a) * r, p.check.xy[1] + Math.sin(a) * r], stale: false, acc: 0, me: p.me, checkin: true });
      }
    }
    return { people, mates };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, planSeed, base, news, me, list, tick, checks]);
}

export function MatesSheet({ onClose, focus: first }: { onClose: () => void; focus?: string }) {
  const [focus, setFocus] = useState<string | undefined>(first);
  const mapBox = useRef<HTMLDivElement>(null);
  const { base, seed, settings, setSettings, me, memberName } = useApp();
  const nav = useNav();
  const day = useDay();
  const { list } = useMates();
  const { people, mates } = useEveryone();
  const stops = useMemo(() => (base && seed && day.view ? placeStops(base, seed, day.view.stops) : []), [base, seed, day.view]);
  const v = day.view;
  const head = v && (v.now ?? v.next) ? stopIndexFor(v.stops, textOf((v.now ?? v.next)!), 0) : undefined;
  if (!base || !me) return null;
  const mine = list.find((x) => x.me);
  const shown = mates.length;
  const teams: ("A" | "B")[] = me.team === "B" ? ["B", "A"] : ["A", "B"];
  return (
    <Sheet title="출장자 모두의 위치" onClose={onClose} wide>
      <div ref={mapBox} />
      <div className="relative">
        <CityMap base={base} stops={stops} mates={mates} focusId={focus} next={head} done={v?.preview ? 0 : head} interactive className="h-[56dvh]" inset={{ top: 16, right: 68, bottom: 28, left: 16 }} label={`출장자 ${shown}명의 위치와 오늘 동선 지도`} />
        <p className="pointer-events-none absolute bottom-3 left-3 m-0 rounded-full bg-night/75 px-3 py-1.5 text-[0.85rem] font-semibold text-white ring-1 ring-white/15 backdrop-blur">
          지도에 <span className="num">{shown}</span>명 / 전체 <span className="num">{people.length}</span>명
        </p>
      </div>
      <div className="flex flex-col gap-4 px-4 pb-4">
        <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.9rem] text-muted">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-full bg-water" /> A조
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-full bg-[#18a879]" /> B조
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-full ring-2 ring-white ring-offset-0 bg-muted/60" /> 원: 실시간 위치
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-[3px] border border-dashed border-muted bg-muted/30" /> 네모: 조가 마지막으로 체크인한 건물
          </span>
        </p>

        {teams.map((t) => (
          <section key={t}>
            <h2 className="m-0 mb-2 flex items-baseline gap-2 text-[1.05rem] font-bold">
              {t}조 {t === me.team && <span className="text-[0.85rem] font-semibold text-muted">우리 조</span>}
            </h2>
            <ul className="m-0 list-none rounded-[22px] bg-white px-5 py-1 card-edge">
              {people
                .filter((p) => p.m.team === t)
                .map((p) => {
                  const on = focus === p.m.id;
                  const gap = mine && p.live && !p.me ? apart(mine, p.live) : null;
                  const where = p.live
                    ? `실시간 위치 · ${ago(p.live.at)}${gap && gap.m >= 30 ? ` · 나와 직선 ${gap.m < 1000 ? `${gap.m}m` : `${(gap.m / 1000).toFixed(1)}km`}` : gap ? " · 바로 근처" : ""}`
                    : p.check
                      ? `${p.check.by === p.m.id ? "체크인" : `${p.check.by === me.id ? "내가" : `${memberName(p.check.by).split(" ")[0]}님이`} 조 도착 알림`} ${hhmm(lvNow(p.check.at).minutes)} · ${p.check.item.title} (${p.check.item.place.replace(/\s*\d{4,6}\s*$/, "")})`
                      : "아직 위치·체크인이 없어요";
                  const canShow = !!(p.live || p.check?.xy);
                  return (
                    <li key={p.m.id} className="border-t border-line first:border-0">
                      <button
                        disabled={!canShow}
                        onClick={() => {
                          setFocus(on ? undefined : p.m.id);
                          mapBox.current?.scrollIntoView({ block: "start", behavior: "smooth" });
                        }}
                        aria-pressed={on}
                        className="flex min-h-[3.6rem] w-full items-center justify-between gap-3 py-3 text-left disabled:opacity-100"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center text-[0.85rem] font-bold text-white ${p.live ? "rounded-full" : "rounded-[12px]"} ${canShow ? (t === "A" ? "bg-water" : "bg-[#18a879]") : "bg-line text-muted"}`}>
                            {p.me ? "나" : p.m.name.slice(1, 3) || p.m.name}
                          </span>
                          <span className="min-w-0">
                            <b>{p.me ? `${p.m.name} (나)` : p.m.name}</b> <span className="text-[0.9rem] text-muted">{p.m.title}</span>
                            <span className="block text-[0.92rem] text-muted">{where}</span>
                          </span>
                        </span>
                        {canShow && <span className={`inline-flex min-h-[2.5rem] shrink-0 items-center rounded-full px-3.5 text-[0.9rem] font-bold ${on ? "bg-night text-white" : "bg-white text-navy ring-1 ring-navy/25"}`}>{on ? "전체" : "보기"}</span>}
                      </button>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}

        {!settings.share && (
          <div className="rounded-[22px] bg-white p-5 card-edge">
            <p className="m-0 mb-3">위치 공유를 켜면 원(실시간)으로 보여요. 켜지 않아도 조원 한 명이 일정에서 [도착 체크인]을 누르면 그 조 모두가 그 건물에 네모로 보여요. 위치는 30분이 지나면 지워지고, 출장 기간(1/5~1/9)에 미국 안에서만 보내요.</p>
            <Button className="w-full" onClick={() => setSettings({ share: true, shareMode: "24h", sharePaused: false, shareSince: Date.now() })}>
              위치 공유 켜기
            </Button>
          </div>
        )}
        <p className="m-0 text-[0.88rem] text-muted">위치와 체크인은 출장자끼리 이 앱 지도에서만 보여요. 다른 앱이나 지도 서비스로 보내지 않아요.</p>
        <button
          onClick={() => {
            nav.setPlanView("booth");
            nav.setTab("plan");
          }}
          className="min-h-[3rem] rounded-2xl font-bold text-navy"
        >
          전시장 평면도 보기
        </button>
      </div>
    </Sheet>
  );
}
