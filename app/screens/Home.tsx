// Home: the day at a glance. Field mode puts the city map, the route and the next stop first;
// review mode (after the day's last item) turns to what was recorded and what is left to send.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CityMap, type Mate } from "../components/CityMap";
import { Icon } from "../components/Icon";
import { Button, Pill, Sheet, toast } from "../components/ui";
import { art, endOf, stopIndexFor, useDay, VENUE_ART, venueLogo, type Mode, useClock } from "../lib/day";
import { db } from "../lib/db";
import { getKv, setKv } from "../lib/db";
import { memberXY, placeStops } from "../lib/geo";
import { useLiveQuery } from "../lib/live";
import { ago } from "../lib/location";
import { useNav } from "../lib/nav";
import { boothOf, companyForItem, daySchedule, tripDates } from "../lib/plan";
import { googleGoUrl, stopOfText, textOf, walking } from "../lib/route";
import { useApp } from "../lib/store";
import { enqueue } from "../lib/sync";
import { dateLabel, dow, hhmm, lastShuttle, nowMs, spanText, toMinutes } from "../lib/time";
import type { News, ScheduleItem, Seed, MapBase, Member } from "../lib/types";
import { sendSentence } from "./Summary";
import { useWakeLock } from "../lib/wake";
import { haptic } from "../lib/haptic";

type Checks = Record<string, { arrive?: number; leave?: number }>;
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

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div className="flex rounded-full bg-night/55 p-1 ring-1 ring-white/20 backdrop-blur" role="radiogroup" aria-label="화면 모드">
      {(
        [
          ["field", "현장"],
          ["review", "정리"],
        ] as const
      ).map(([m, label]) => (
        <button
          key={m}
          role="radio"
          aria-checked={mode === m}
          onClick={() => onChange(m)}
          className={`min-h-[2.6rem] rounded-full px-4 text-[0.95rem] font-bold ${mode === m ? "bg-white text-night" : "text-white/80"}`}
        >
          {label}
        </button>
      ))}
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
  return day.mode === "field" ? <Field day={day} /> : <Review day={day} />;
}

type Day = ReturnType<typeof useDay>;

function useChecks() {
  const [checks, setChecks] = useState<Checks>({});
  useEffect(() => {
    getKv<Checks>("myCheckins", {}).then(setChecks);
  }, []);
  async function check(s: ScheduleItem, kind: "arrive" | "leave") {
    const before = checks;
    const next = { ...checks, [s.id]: { ...checks[s.id], [kind]: Date.now() } };
    setChecks(next);
    haptic("success");
    await setKv("myCheckins", next);
    await enqueue("checkin", { schedule: s.id, kind, at: Date.now() }, `${s.title} ${kind === "arrive" ? "도착" : "종료"}`);
    toast(kind === "arrive" ? "도착을 기록했어요." : "방문을 마쳤어요.", async () => {
      setChecks(before);
      await setKv("myCheckins", before);
      await enqueue("checkin", { schedule: s.id, kind: "undo", at: Date.now() }, `${s.title} 되돌리기`);
      const prev = before[s.id];
      if (prev?.arrive) await enqueue("checkin", { schedule: s.id, kind: "arrive", at: prev.arrive }, `${s.title} 도착`);
    });
  }
  return { checks, check };
}

function Field({ day }: { day: Day }) {
  const { seed, base, me, news, memberName, settings } = useApp();
  const nav = useNav();
  const { view, clock } = day;
  const v = view!;
  const { checks, check } = useChecks();
  const { mates } = useMates();
  const stops = useMemo(() => (base && seed ? placeStops(base, seed, v.stops) : []), [base, seed, v.stops]);
  const main = v.now ?? v.next;
  const headIdx = main ? stopIndexFor(v.stops, textOf(main), v.preview ? 0 : v.stops.length - 1) : 0;
  const company = main && companyForItem(seed!, main);
  const booth = main && boothOf(main.place);
  const mainStop = v.stops[headIdx];
  const startsIn = main && !v.now && !v.preview ? toMinutes(main.start) - clock.minutes : 0;
  const left = lastShuttle(v.date) - clock.minutes;
  const pinned = (news?.notices ?? []).filter((n) => !n.acked).sort((a, b) => b.at - a.at);
  const later = (v.now ? [v.next, ...v.later] : v.later).filter(Boolean).slice(0, 3) as ScheduleItem[];
  const korea = (clock.minutes + 17 * 60) % (24 * 60);

  return (
    <div className="-mx-3 -mt-4 flex flex-col">
      <div className="relative">
        <CityMap base={base!} stops={stops} mates={mates} next={headIdx} done={v.preview ? 0 : headIdx} className="h-[44dvh] min-h-[300px]" inset={{ top: 84, bottom: 92, left: 16, right: 16 }} label={`오늘 동선과 동료 위치 지도. 들르는 곳 ${stops.length}곳`}>
          <button onClick={() => nav.open({ kind: "mates" })} className="press-flat absolute inset-0 z-0" aria-label="지도 크게 보기" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-night/90 to-transparent" />
          <div className="absolute left-4 top-3 text-white">
            <p className="num m-0 text-[1.55rem] font-semibold leading-tight">
              {v.date.replace("/", ".")} <span className="text-[1rem] font-medium text-white/70">{dow(v.date)}요일</span>
            </p>
            <p className="m-0 text-[0.9rem] text-white/75">
              {me!.team}조 · 현지 <span className="num">{hhmm(clock.minutes)}</span> · 한국 <span className="num">{hhmm(korea)}</span>
            </p>
          </div>
          <div className="absolute right-3 top-3 z-10">
            <ModeSwitch mode={day.mode} onChange={day.setMode} />
          </div>
          <div className="absolute bottom-10 left-3 z-10 flex flex-wrap gap-2">
            {settings.share ? (
              <span className="rounded-full bg-night/70 px-3 py-1.5 text-[0.85rem] font-semibold text-white ring-1 ring-white/15 backdrop-blur">
                {mates.filter((m) => !m.me).length ? `동료 ${mates.filter((m) => !m.me).length}명 보는 중` : "아직 보이는 동료가 없어요"}
              </span>
            ) : (
              <button onClick={() => nav.open({ kind: "mates" })} className="rounded-full bg-white px-3 py-1.5 text-[0.85rem] font-bold text-night">
                위치 공유를 켜면 동료가 보여요
              </button>
            )}
          </div>
          <span className="pointer-events-none absolute bottom-10 right-3 z-10 flex items-center gap-1 rounded-full bg-night/70 px-3 py-1.5 text-[0.85rem] font-semibold text-white ring-1 ring-white/15">
            <Icon name="expand" size={16} /> 크게
          </span>
        </CityMap>
      </div>

      <div className="relative z-10 -mt-7 flex flex-col gap-4 rounded-t-[28px] bg-paper px-3 pb-2 pt-4">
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

        {main ? (
          <article className="rounded-[24px] bg-white p-5 shadow-[0_18px_40px_-28px_rgba(10,30,60,0.55)] card-edge">
            <div className="flex items-baseline justify-between gap-3">
              <p className="m-0 text-[1rem] font-bold text-ember">
                {v.now ? "지금" : "다음"}
                {startsIn > 0 && startsIn < 12 * 60 ? ` · ${spanText(startsIn)} 뒤` : ""}
              </p>
              <p className="num m-0 text-[1rem] text-muted">
                {main.start}–{hhmm(endOf(main))}
              </p>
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
                {main.note && <p className="m-0 mt-1 text-[0.95rem] text-muted">{main.note}</p>}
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

            {!v.preview &&
              VISIT.has(main.kind) &&
              (!checks[main.id]?.arrive ? (
                <Button big tone="ember" className="mt-4 w-full" onClick={() => check(main, "arrive")}>
                  도착했어요
                </Button>
              ) : !checks[main.id]?.leave ? (
                <Button big className="mt-4 w-full" onClick={() => check(main, "leave")}>
                  방문 끝났어요
                </Button>
              ) : (
                <p className="m-0 mt-4 rounded-2xl bg-paper p-3 text-center font-bold text-ok">방문을 마쳤어요</p>
              ))}

            <div className="mt-4 grid grid-cols-4 gap-1 border-t border-line pt-3">
              {mainStop && (
                <Quick href={googleGoUrl(mainStop, headIdx > 0 && walking(v.stops[headIdx - 1].key, mainStop.key))} icon="pin" label="길찾기" />
              )}
              <Quick onClick={() => nav.showOnMap(booth)} icon="map" label="부스 위치" />
              {company ? <Quick onClick={() => nav.open({ kind: "company", id: company.id })} icon="company" label="기업 카드" /> : <Quick onClick={() => nav.open({ kind: "interpret" })} icon="translate" label="통역" />}
              <Quick onClick={() => nav.record(company?.id, main.id)} icon="camera" label="기록" />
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
            <h2 className="m-0 py-1 text-[1rem] font-semibold text-muted">이어서</h2>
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
        <h2 className="m-0 text-[1rem] font-semibold text-muted">오늘 동선</h2>
        <span className="text-[0.9rem] text-muted">{v.stops.length - 1}번 이동</span>
      </div>
      <ol className="scroll-x -mx-3 m-0 flex list-none gap-2 overflow-x-auto px-3 pb-1">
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
  const { checks } = useChecks();
  const stops = useMemo(() => (base && seed ? placeStops(base, seed, v.stops) : []), [base, seed, v.stops]);
  // From local (Las Vegas) midnight of the day shown.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const since = useMemo(() => Math.floor((nowMs() - day.clock.minutes * 60_000) / 60_000) * 60_000, [day.clock.date]);
  const today = useLiveQuery(() => db.captures.where("createdAt").above(since).filter((c) => !c.deletedAt).toArray(), [since]) ?? [];
  const visits = v.items.filter((s) => VISIT.has(s.kind));
  const done = visits.filter((s) => checks[s.id]?.arrive).length;
  const dates = tripDates(seed!);
  const tomorrow = dates[dates.indexOf(v.date) + 1];
  const nextItems = tomorrow ? daySchedule(seed!, me!.team, tomorrow).slice(0, 3) : [];
  const photos = today.filter((c) => c.thumb).slice(0, 8);

  return (
    <div className="-mx-3 -mt-4 flex flex-col">
      <div className="relative h-[36dvh] min-h-[260px] overflow-hidden bg-night">
        <img src={art("art/hero-night.webp")} alt="" className="absolute inset-0 h-full w-full object-cover object-[50%_40%] opacity-80" />
        <div className="absolute inset-0 bg-gradient-to-b from-night/70 via-transparent to-night" />
        <div className="absolute right-3 top-3">
          <ModeSwitch mode={day.mode} onChange={day.setMode} />
        </div>
        <div className="absolute bottom-10 left-4 right-4 text-white">
          <p className="num m-0 text-[1rem] text-white/70">
            {v.date.replace("/", ".")} {dow(v.date)}요일 · {me!.team}조
          </p>
          <h1 className="m-0 text-[2rem] font-bold leading-tight">오늘 하루 정리</h1>
        </div>
      </div>

      <div className="relative z-10 -mt-7 flex flex-col gap-4 rounded-t-[28px] bg-paper px-3 pb-2 pt-4">
        <dl className="m-0 grid grid-cols-3 rounded-[22px] bg-white py-4 card-edge">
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
          <h2 className="m-0 py-1 text-[1rem] font-semibold text-muted">오늘 방문 일정</h2>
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
                        <span className={checks[s.id]?.arrive ? "font-semibold text-[#12805c]" : "text-muted"}>{checks[s.id]?.arrive ? "방문 완료" : "방문 표시 없음"}</span>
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
        </section>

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

        <section className="flex items-center gap-4 rounded-[22px] bg-night p-4 text-white">
          <img src={art("art/mode-review.webp")} alt="" className="h-20 w-20 shrink-0 rounded-2xl object-cover" />
          <div className="min-w-0 flex-1">
            <p className="m-0 font-bold">녹음과 기록 보내기</p>
            <p className="m-0 text-[0.92rem] text-white/75">{sendSentence(sync.waiting, sync.sent, online, sync.originals)}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button tone="ghost" className="!min-h-[2.8rem] !text-[0.95rem]" onClick={() => nav.record()}>
                Tiro 링크 등록
              </Button>
              <Button tone="ghost" className="!min-h-[2.8rem] !text-[0.95rem]" onClick={() => nav.setTab("summary")}>
                보내기 확인
              </Button>
            </div>
          </div>
        </section>

        {nextItems.length > 0 && (
          <section className="rounded-[22px] bg-white px-5 py-3 card-edge">
            <h2 className="m-0 py-1 text-[1rem] font-semibold text-muted">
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
export function MatesSheet({ onClose, focus: first }: { onClose: () => void; focus?: string }) {
  const [focus, setFocus] = useState<string | undefined>(first);
  const mapBox = useRef<HTMLDivElement>(null);
  const { base, seed, settings, setSettings } = useApp();
  const nav = useNav();
  const day = useDay();
  const { mates, list } = useMates();
  const stops = useMemo(() => (base && seed && day.view ? placeStops(base, seed, day.view.stops) : []), [base, seed, day.view]);
  const v = day.view;
  const head = v && (v.now ?? v.next) ? stopIndexFor(v.stops, textOf((v.now ?? v.next)!), 0) : undefined;
  if (!base) return null;
  return (
    <Sheet title="지도 크게 보기" onClose={onClose} wide>
      <div ref={mapBox} />
      <CityMap base={base} stops={stops} mates={mates} focusId={focus} next={head} done={v?.preview ? 0 : head} interactive className="h-[58dvh]" inset={{ top: 16, right: 68, bottom: 28, left: 16 }} label="동료 위치와 오늘 동선 지도. 두 손가락으로 크기를 바꿔요." />
      <div className="flex flex-col gap-3 px-4 pb-4">
        <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.9rem] text-muted">
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-full bg-water" /> A조
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-full bg-[#18a879]" /> B조
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block h-3 w-3 rounded-full bg-ember" /> 다음 갈 곳
          </span>
          <span>흐린 점: 10분 넘은 위치</span>
        </p>
        {!settings.share ? (
          <div className="rounded-[22px] bg-white p-5 card-edge">
            <p className="m-0 mb-3">위치 공유를 켠 사람끼리만 서로의 위치가 보여요. 위치는 30분이 지나면 지워지고, 출장 기간(1/5~1/9)에 미국 안에서만 보내요.</p>
            <Button className="w-full" onClick={() => setSettings({ share: true, shareMode: "24h", sharePaused: false, shareSince: Date.now() })}>
              위치 공유 켜기
            </Button>
          </div>
        ) : list.length === 0 ? (
          <p className="m-0 rounded-[22px] bg-white p-5 text-muted">지금 보이는 사람이 없어요. 공유를 켠 사람끼리만 보여요.</p>
        ) : (
          <>
          <ul className="m-0 list-none rounded-[22px] bg-white px-5 py-1 card-edge">
            {list.map((l) => {
              const mine = list.find((x) => x.me);
              const gap = mine && !l.me ? apart(mine, l) : null;
              const old = (t: number) => Date.now() - t > 10 * 60_000;
              const gapText = !gap
                ? ""
                : old(mine!.at) || old(l.at)
                  ? `${old(mine!.at) ? "내" : "이 동료"} 위치가 10분 넘게 갱신되지 않아 거리를 계산하지 않았어요`
                  : gap.m < 30
                    ? "바로 근처(30m 안)"
                    : `직선 약 ${gap.m < 1000 ? `${gap.m}m` : `${(gap.m / 1000).toFixed(1)}km`} · ${gap.dir}쪽 · 걸어서 대략 ${Math.max(1, Math.round((gap.m * 1.3) / 70))}분`;
              const on = focus === l.id;
              return (
                <li key={l.id} className="border-t border-line first:border-0">
                  <button
                    onClick={() => {
                      setFocus(on ? undefined : l.id);
                      mapBox.current?.scrollIntoView({ block: "start", behavior: "smooth" });
                    }}
                    aria-pressed={on}
                    className="flex min-h-[3.5rem] w-full items-center justify-between gap-3 py-3 text-left"
                  >
                    <span>
                      <b>{l.me ? "나" : l.name}</b> <span className="text-muted">· {ago(l.at)}</span>
                      {gapText && <span className="num block text-[0.95rem] text-muted">{gapText}</span>}
                    </span>
                    <span className={`inline-flex min-h-[2.5rem] shrink-0 items-center rounded-full px-3.5 text-[0.92rem] font-bold ${on ? "bg-night text-white" : "bg-white text-navy ring-1 ring-navy/25"}`}>{on ? "전체 지도" : "위치 보기"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="m-0 text-[0.88rem] text-muted">동료 위치는 이 앱 지도에서만 보여요. 다른 앱이나 지도 서비스로 보내지 않아요. 거리·시간은 직선거리로 어림한 값이에요.</p>
          </>
        )}
        <button
          onClick={() => {
            onClose();
            nav.setPlanView("booth");
            nav.setTab("plan");
          }}
          className="min-h-[3rem] rounded-2xl font-bold text-navy"
        >
          공유 방식 바꾸기 · 전시장 평면도
        </button>
      </div>
    </Sheet>
  );
}
