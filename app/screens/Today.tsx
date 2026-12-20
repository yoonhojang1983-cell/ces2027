import { useEffect, useMemo, useState } from "react";
import { Button, LinkButton, Pill, Section, toast } from "../components/ui";
import { useNav } from "../lib/nav";
import { boothOf, companyForItem, daySchedule, endOf, focusDate, nowAndNext } from "../lib/plan";
import { dayStops, googleDayUrl, googleGoUrl, walking } from "../lib/route";
import { useApp } from "../lib/store";
import { enqueue } from "../lib/sync";
import { dateLabel, hhmm, lastShuttle, lvNow, spanText } from "../lib/time";
import type { ScheduleItem } from "../lib/types";
import { useWakeLock } from "../lib/wake";
import { getKv, setKv } from "../lib/db";

function useClock() {
  const [n, setN] = useState(lvNow());
  useEffect(() => {
    const t = setInterval(() => setN(lvNow()), 30_000);
    return () => clearInterval(t);
  }, []);
  return n;
}

export function Today() {
  const { me, seed, news, memberName } = useApp();
  const nav = useNav();
  const clock = useClock();
  const [checks, setChecks] = useState<Record<string, { arrive?: number; leave?: number }>>({});
  useWakeLock(true);

  useEffect(() => {
    getKv<Record<string, { arrive?: number; leave?: number }>>("myCheckins", {}).then(setChecks);
  }, []);

  const view = useMemo(() => {
    if (!seed || !me) return null;
    const f = focusDate(seed, clock.date, clock.year);
    const items = daySchedule(seed, me.team, f.date);
    return { ...f, items, stops: dayStops(seed, items), ...nowAndNext(items, clock.minutes, f.preview) };
  }, [seed, me, clock]);

  if (!seed || !me || !view) {
    return <Section title="일정">일정을 받는 중이에요. 인터넷에 연결되어 있는지 확인해 주세요.</Section>;
  }

  const pinned = (news?.notices ?? []).filter((n) => !n.acked).sort((a, b) => b.at - a.at);

  async function check(s: ScheduleItem, kind: "arrive" | "leave") {
    const before = checks;
    const at = Date.now();
    const next = { ...checks, [s.id]: { ...checks[s.id], [kind]: at } };
    setChecks(next);
    await setKv("myCheckins", next);
    await enqueue("checkin", { schedule: s.id, kind, at }, `${s.title} ${kind === "arrive" ? "도착" : "종료"}`);
    toast(kind === "arrive" ? "도착을 기록했어요." : "방문을 마쳤어요.", async () => {
      // Undo: put back what was there and tell the relay (arrive/leave are set again from the earlier values).
      setChecks(before);
      await setKv("myCheckins", before);
      await enqueue("checkin", { schedule: s.id, kind: "undo", at: Date.now() }, `${s.title} 되돌리기`);
      const prev = before[s.id];
      if (prev?.arrive) await enqueue("checkin", { schedule: s.id, kind: "arrive", at: prev.arrive }, `${s.title} 도착`);
    });
  }

  const main = view.now ?? view.next;
  const mainCompany = main && companyForItem(seed, main);
  const booth = main && boothOf(main.place);
  const left = lastShuttle(view.date) - clock.minutes;

  return (
    <div className="flex flex-col gap-4">
      {pinned.slice(0, 2).map((n) => (
        <button key={n.id} onClick={() => nav.open({ kind: "notices" })} className={`rounded-3xl border-2 p-4 text-left ${n.important || n.sos ? "border-alert bg-[#fff5f4]" : "border-navy bg-white"}`}>
          <div className="mb-1 flex items-center gap-2">
            <Pill tone={n.important || n.sos ? "alert" : "navy"}>{n.sos ? "SOS" : n.important ? "중요 공지" : "공지"}</Pill>
            <span className="text-[0.9rem] text-muted">{memberName(n.from)}</span>
          </div>
          <p className="m-0 text-[1.1rem] font-bold">{n.body}</p>
          <span className="mt-2 inline-block text-[0.95rem] font-bold text-navy">눌러서 [확인했어요]</span>
        </button>
      ))}

      {view.preview && (
        <p className="m-0 rounded-2xl bg-white px-4 py-3 text-muted">출장 전이에요. {dateLabel(view.date)} 일정을 미리 보여 드려요.</p>
      )}

      {main ? (
        <section className="flex flex-col gap-4 rounded-3xl bg-navy p-5 text-white">
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <span className="whitespace-nowrap text-[1rem] font-bold text-sky">
              {view.now ? "지금" : "다음"} · {dateLabel(view.date)}
            </span>
            <span className="whitespace-nowrap text-[1rem] text-white/80">
              {main.start}–{hhmm(endOf(main))}
            </span>
          </div>
          <div>
            <h2 className="m-0 text-[1.6rem] font-bold leading-snug">{main.title}</h2>
            <p className="m-0 mt-1 text-[1.05rem] text-white/85">
              {main.place}
              {main.note ? ` · ${main.note}` : ""}
            </p>
          </div>
          {!view.preview &&
            (main.kind === "방문" || main.kind === "필수" || main.kind === "투어") &&
            (!checks[main.id]?.arrive ? (
              <Button big onClick={() => check(main, "arrive")} className="!bg-amber !text-ink">
                도착했어요
              </Button>
            ) : !checks[main.id]?.leave ? (
              <Button big onClick={() => check(main, "leave")} className="!bg-white !text-navy">
                방문 끝났어요
              </Button>
            ) : (
              <p className="m-0 rounded-2xl bg-white/10 p-3 text-center font-bold">방문을 마쳤어요</p>
            ))}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
            <Button tone="secondary" className="!border-white/60 !bg-transparent !text-white" onClick={() => nav.showOnMap(booth)}>
              지도에서 보기
            </Button>
            <Button tone="secondary" className="!border-white/60 !bg-transparent !text-white" onClick={() => nav.record(mainCompany?.id, main.id)}>
              이 일정 기록
            </Button>
            {mainCompany && (
              <Button tone="secondary" className="!border-white/60 !bg-transparent !text-white" onClick={() => nav.open({ kind: "company", id: mainCompany.id })}>
                기업 카드
              </Button>
            )}
            <Button tone="secondary" className="!border-white/60 !bg-transparent !text-white" onClick={() => nav.open({ kind: "cards" })}>
              질문 카드
            </Button>
          </div>
        </section>
      ) : (
        <Section title="오늘 일정">오늘 남은 일정이 없어요. 수고 많으셨어요.</Section>
      )}

      {!view.preview && left > 0 && left < 12 * 60 && (
        <p className={`m-0 rounded-2xl px-4 py-3 font-bold ${left <= 30 ? "bg-[#fde8e6] text-alert" : "bg-white"}`}>
          퇴근 셔틀 막차({hhmm(lastShuttle(view.date))})까지 {spanText(left)}
        </p>
      )}

      <Section title={`${me.team}조 일정 · ${dateLabel(view.date)}`}>
        <ol className="m-0 flex list-none flex-col p-0">
          {view.items.map((s) => {
            const past = !view.preview && endOf(s) <= clock.minutes;
            const current = s.id === view.now?.id;
            return (
              <li key={s.id} className={`flex gap-4 border-b border-line py-3 last:border-0 ${past ? "opacity-50" : ""}`}>
                <span className={`w-[3.6rem] shrink-0 font-bold tabular-nums ${current ? "text-navy" : ""}`}>{s.start}</span>
                <div className="min-w-0 flex-1">
                  <p className={`m-0 font-bold ${current ? "text-navy" : ""}`}>
                    {s.title} {checks[s.id]?.leave ? <Pill tone="ok">완료</Pill> : checks[s.id]?.arrive ? <Pill tone="amber">진행</Pill> : null}
                  </p>
                  <p className="m-0 text-[0.95rem] text-muted">
                    {s.kind} · {s.place} · {s.minutes}분
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </Section>
      <Section title={`오늘 동선 · Google 지도`}>
        <p className="m-0 mb-3 text-muted">같은 조는 모두 같은 동선이 열려요. Google 지도는 건물까지만 안내하고, 부스 위치는 앱의 '지도'에서 봐요.</p>
        <ol className="m-0 mb-3 flex list-none flex-col p-0">
          {view.stops.map((st, i) => {
            const prev = view.stops[i - 1];
            const walk = prev ? walking(prev.key, st.key) : false;
            return (
              <li key={`${st.key}:${i}`} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy text-[0.9rem] font-bold text-white">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 font-bold">{st.name}</p>
                  {prev && <p className="m-0 text-[0.9rem] text-muted">{walk ? "걸어서 이동" : "셔틀로 이동"}</p>}
                </div>
                {prev && (
                  <a href={googleGoUrl(st, walk)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[3rem] shrink-0 items-center rounded-2xl border border-navy px-4 font-bold text-navy">
                    길찾기
                  </a>
                )}
              </li>
            );
          })}
        </ol>
        <LinkButton href={googleDayUrl(view.stops)} external tone="primary" className="w-full">
          하루 동선 한 번에 보기
        </LinkButton>
        <p className="m-0 mt-2 text-[0.9rem] text-muted">'길찾기'는 지금 있는 곳에서 그 건물까지 안내해요. 셔틀 구간은 길 안내 대신 CES 셔틀을 타요.</p>
      </Section>
      <p className="m-0 text-center text-[0.9rem] text-muted">
        현지 시각 {hhmm(clock.minutes)} · 한국 시각 {clock.minutes + 17 * 60 >= 24 * 60 ? "다음 날 " : ""}
        {hhmm((clock.minutes + 17 * 60) % (24 * 60))}
      </p>
    </div>
  );
}
