// 회의 브리핑: the evening meeting's slides, made by the app from the day's records, check-ins and scores.
// 1600×900 slides scaled to the screen; arrows, PageUp/PageDown, Space, swipe; F for full screen; print = one A4 page each.
// The records refresh every minute, so what members send during the meeting shows up without reopening.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../components/Icon";
import { useChecks } from "../lib/checkins";
import { db } from "../lib/db";
import { evalKey, FACTORS, gradeOf, useEvals } from "../lib/evals";
import { daySchedule, tripDates } from "../lib/plan";
import { buildDay, reviewFile, useReview, type Bundle, type ReviewCapture } from "../lib/review";
import { useApp } from "../lib/store";
import { dateKey, dateLabel, hhmm, lvNow } from "../lib/time";
import type { EvalRow } from "../lib/types";
import { useWakeLock } from "../lib/wake";
import { RescoreSheet } from "./Rescore";

const W = 1600;
const H = 900;
const LEADERS = new Set(["lead", "collector", "admin"]);
const KIND: Record<string, string> = { photo: "사진", video: "영상", doc: "문서", memo: "메모", tiro: "녹음(Tiro)" };
const time = (ms?: number) => (ms ? hhmm(lvNow(ms).minutes) : "");
const safeUrl = (u?: string) => (u && /^https:\/\//.test(u) ? u : undefined);
/** Only pictures go into an image: a data URL of an image type, or this phone's own file. */
const safeImg = (u?: string) => (u && (/^data:image\/(jpeg|png|webp|gif);base64,/.test(u) || u.startsWith("blob:")) ? u : undefined);

type Slide = { id: string; title: string; dark?: boolean; node: ReactNode };
type Light = { list: ReviewCapture[]; i: number };

export function Brief({ date: first, onClose }: { date: string; onClose: () => void }) {
  const { seed, me, news, memberName } = useApp();
  // The screen stays on while the meeting runs.
  useWakeLock(true);
  const { checks } = useChecks();
  const { evals, local, relay } = useEvals();
  const [date, setDate] = useState(first);
  const [teamPick, setTeamPick] = useState<"all" | "A" | "B">("all");
  const { captures, at, state, reload } = useReview(date);
  const [i, setI] = useState(0);
  const [light, setLight] = useState<Light | null>(null);
  const [score, setScore] = useState<Bundle | null>(null);
  const dates = useMemo(() => (seed ? tripDates(seed) : []), [seed]);
  const evalList = useMemo(() => [...evals.values()], [evals]);
  const day = useMemo(() => (seed ? buildDay(seed, date, captures, news?.checkins ?? [], checks, me?.id, me?.team, evalList) : null), [seed, date, captures, news?.checkins, checks, me?.id, me?.team, evalList]);
  const name = useCallback((id: string) => memberName(id).split(" ")[0], [memberName]);

  const slides = useMemo<Slide[]>(() => {
    if (!seed || !day) return [];
    const teams = day.teams.filter((t) => teamPick === "all" || t.team === teamPick);
    const all = teams.flatMap((t) => t.bundles);
    const loose = day.loose.filter((r) => teamPick === "all" || seed.members.find((m) => m.id === r.member)?.team === teamPick);
    const records = [...all.flatMap((b) => b.records), ...loose];
    const count = (k: string) => records.filter((r) => r.kind === k).length;
    // Scored that day, or already again on a later day (when an earlier day is looked back on).
    const scored = (b: Bundle) => {
      const e = evals.get(evalKey(b.team, b.company.id));
      return !!e && dateKey(e.date) >= dateKey(date);
    };
    const left = all.filter((b) => !scored(b));
    const next = dates[dates.indexOf(date) + 1];
    const out: Slide[] = [];
    const jump = (b: Bundle) => () => {
      const k = out.findIndex((s) => s.id === `c-${b.team}-${b.company.id}`);
      if (k >= 0) setI(k);
    };

    // Cover: the day in numbers, then each team's running order.
    const lead = teams.map((t) => `${t.team}조 ${t.bundles.length}개사`).join(" · ");
    out.push({
      id: "cover",
      title: "표지",
      dark: true,
      node: (
        <div className="bs-in">
          <div className="bs-top"><span>CES 2027 하루정리 회의</span><span className="num">{at ? `자료 ${time(at)} 기준 (현지)` : "자료 불러오는 중"}</span></div>
          <div>
            <h1 className="bs-h1">{dateLabel(date)} 하루정리 회의</h1>
            <p className="bs-sub">{all.length ? `${lead} 방문 · ${left.length ? `현장 점수 ${left.length}개사 합의 남음` : "현장 점수 모두 입력"}` : "아직 방문 기록이 없음"}</p>
          </div>
          <div className="bs-agenda" style={{ gridTemplateColumns: `repeat(${teams.length}, minmax(0,1fr))` }}>
            {teams.map((t) => {
              const seen = new Set(t.bundles.map((b) => b.company.id));
              const rows = [...t.bundles, ...t.planned.filter((b) => !seen.has(b.company.id))];
              return (
                <div key={t.team}>
                  <h3 className="bs-h3">{t.team}조 · {t.bundles.length}개사</h3>
                  <ol>
                    {rows.slice(0, 9).map((b) => {
                      const on = seen.has(b.company.id);
                      return (
                        <li key={b.company.id} className={on ? "" : "off"}>
                          <span className="t num">{time(b.arrive) || b.start || "계획 외"}</span>
                          <span className="min-w-0">
                            {on ? <button className="bs-link" onClick={jump(b)}>{b.company.name}</button> : b.company.name}
                            <span className="s">{[b.company.product, b.booth && `부스 ${b.booth}`].filter(Boolean).join(" · ")}</span>
                          </span>
                          <span className="s num">{on ? (b.records.length ? `기록 ${b.records.length}` : "기록 없음") : "미방문"}</span>
                        </li>
                      );
                    })}
                    {rows.length > 9 && <li className="off"><span /><span className="s">외 {rows.length - 9}개사</span><span /></li>}
                  </ol>
                </div>
              );
            })}
          </div>
          <div className="bs-stats">
            {(
              [
                [`${all.length}`, "방문 기업(개사)"],
                [`${count("photo")}`, "사진"],
                [`${count("video")}`, "영상"],
                [`${count("memo") + count("doc") + count("tiro")}`, "메모·문서·녹음"],
              ] as const
            ).map(([v, k]) => (
              <div key={k}><b className="num">{v}</b><span>{k}</span></div>
            ))}
          </div>
        </div>
      ),
    });

    // One slide per company, in the order each team visited.
    for (const t of teams) {
      t.bundles.forEach((b, k) => {
        const e = evals.get(evalKey(b.team, b.company.id));
        const ag = e?.date === date ? e : undefined;
        const pics = b.records.filter((r) => (r.kind === "photo" || r.kind === "video") && (r.thumb || r.file || r.local));
        const words = b.records.filter((r) => !pics.includes(r));
        const when = b.arrive ? `${time(b.arrive)}${b.leave ? `–${time(b.leave)}` : ""} 방문` : b.start ? `${b.start} 예정 · 방문 표시 없음` : "계획 외 방문";
        const tally = (["photo", "video", "memo", "doc", "tiro"] as const).map((kd) => [KIND[kd], b.records.filter((r) => r.kind === kd).length] as const).filter(([, n]) => n);
        const canEdit = !!me && (b.team === me.team || LEADERS.has(me.role));
        out.push({
          id: `c-${b.team}-${b.company.id}`,
          title: `${b.team}조 ${b.company.name}`,
          node: (
            <div className="bs-in">
              <div className="bs-top"><span>{b.team}조 · {k + 1}/{t.bundles.length}</span><span className="num">{when}</span></div>
              <div>
                <h2 className="bs-h2">
                  {b.company.name}
                  {!b.planned && <span className="bs-tag">계획 외</span>}
                </h2>
                <p className="bs-facts">
                  {b.company.product && <b>{b.company.product}</b>}
                  <span className="num">{[b.booth && `부스 ${b.booth}`, b.company.hall].filter(Boolean).join(" · ")}</span>
                  {b.company.country && <span>{b.company.country}</span>}
                </p>
              </div>
              <div className="bs-grid">
                <div className="bs-panel">
                  <ScoreBlock pre={b.company.score} grade={b.company.grade} agreed={ag} earlier={!ag && e ? e : undefined} later={!!e && dateKey(e.date) > dateKey(date)} by={ag ? name(ag.by) : ""} />
                  <Factors pre={b.company.pre} f={ag?.f} />
                  {!ag && !(e && dateKey(e.date) > dateKey(date)) && <p className="bs-decide">회의에서 정할 것: {b.team}조 합의 점수</p>}
                  {canEdit && (
                    <button className="bs-btn" onClick={() => setScore(b)}>
                      <Icon name="edit" size={22} /> {ag ? "점수 고치기" : "점수 입력"}
                    </button>
                  )}
                  {b.company.summary && <p className="bs-summary">{b.company.summary}</p>}
                </div>
                <div className="bs-panel bs-scroll">
                  <h3 className="bs-h3">기록 {b.records.length}건{tally.length ? ` · ${tally.map(([n, c]) => `${n} ${c}`).join(" · ")}` : ""}</h3>
                  {pics.length > 0 && <Media items={pics} title={b.company.name} name={name} open={(list, i) => setLight({ list, i })} />}
                  {words.length > 0 && (
                    <div className="bs-memos">
                      {words.map((r) => (
                        <div key={r.id} className="bs-memo">
                          <span className="w num">{time(r.createdAt)}<br />{name(r.member)}</span>
                          <span>
                            {r.kind === "doc" && <b className="mr-2">문서 {r.fileName ?? ""}</b>}
                            {r.kind === "tiro" && (safeUrl(r.url) ? <a href={safeUrl(r.url)} target="_blank" rel="noopener noreferrer" className="mr-2 font-bold text-navy">Tiro 녹음 열기</a> : <b className="mr-2">Tiro 녹음</b>)}
                            {r.memo}
                            {r.local && <span className="bs-tag">보내기 전</span>}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {b.records.length === 0 && <p className="bs-empty">{b.arrive ? "이 기업의 기록이 없음. 방문 표시만 있음." : "이 기업의 기록이 없음."}</p>}
                </div>
              </div>
            </div>
          ),
        });
      });
    }

    // Records that name no company of the day.
    const loosePics = loose.filter((r) => (r.kind === "photo" || r.kind === "video") && (r.thumb || r.file || r.local));
    if (loose.length) {
      out.push({
        id: "loose",
        title: "기업 미지정 기록",
        node: (
          <div className="bs-in">
            <div className="bs-top"><span>기업 미지정 기록</span><span className="num">{loose.length}건</span></div>
            <h2 className="bs-h2">어느 기업 기록인지 정하기</h2>
            <div className={loosePics.length ? "bs-grid" : "contents"}>
            {loosePics.length > 0 && (
              <div className="bs-panel">
                <Media items={loosePics} title="기업 미지정" name={name} open={(list, i) => setLight({ list, i })} />
              </div>
            )}
            <div className="bs-panel bs-scroll" style={{ flex: 1 }}>
              <div className="bs-memos">
                {loose.filter((r) => !loosePics.includes(r)).map((r) => (
                  <div key={r.id} className="bs-memo">
                    <span className="w num">{time(r.createdAt)}<br />{name(r.member)}</span>
                    <span className="flex items-start gap-4">
                      <span className="min-w-0 flex-1">{KIND[r.kind]}{r.companyName ? ` · ${r.companyName}` : ""}{r.memo ? ` · ${r.memo}` : ""}{r.fileName && r.kind === "doc" ? ` · ${r.fileName}` : ""}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
            </div>
          </div>
        ),
      });
    }

    // Closing: what the meeting decides, and the first visits of the next day.
    const rows: [string, string, string][] = [];
    for (const b of left) rows.push([`${b.team}조`, b.company.name, `현장 합의 점수 입력${b.company.score ? ` (사전 ${b.company.score}점)` : ""}`]);
    for (const t of teams) {
      const seen = new Set(t.bundles.map((b) => b.company.id));
      for (const b of t.planned) if (!seen.has(b.company.id)) rows.push([`${t.team}조`, b.company.name, "미방문 사유, 재방문 여부"]);
    }
    const tomorrow = next ? teams.map((t) => ({ team: t.team, items: daySchedule(seed, t.team, next).filter((s) => ["방문", "필수", "투어"].includes(s.kind)).slice(0, 4) })) : [];
    const PER = 8;
    const pages = Math.max(1, Math.ceil(rows.length / PER));
    for (let pg = 0; pg < pages; pg++) {
      const part = rows.slice(pg * PER, pg * PER + PER);
      const lastPage = pg === pages - 1;
      out.push({
        id: pg ? `close-${pg}` : "close",
        title: pages > 1 ? `마무리 ${pg + 1}/${pages}` : "마무리",
        dark: true,
        node: (
          <div className="bs-in">
            <div className="bs-top"><span>마무리{pages > 1 ? ` ${pg + 1}/${pages}` : ""}</span><span className="num">현장 점수 {all.length - left.length}/{all.length}개사 입력</span></div>
            <h2 className="bs-h2">오늘 회의에서 정할 것</h2>
            <table className="bs-dec">
              <thead><tr><th style={{ width: 120 }}>조</th><th style={{ width: "34%" }}>기업</th><th>정할 내용</th></tr></thead>
              <tbody>
                {part.map((r) => <tr key={r.join("|")}><td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td></tr>)}
                {rows.length === 0 && <tr><td colSpan={3}>남은 결정 사항 없음</td></tr>}
                {!lastPage && <tr><td /><td colSpan={2}>다음 장에 이어짐</td></tr>}
                {lastPage && <tr><td>전체</td><td>후속 조치</td><td>담당·기한</td></tr>}
              </tbody>
            </table>
            {lastPage && tomorrow.some((t) => t.items.length) && (
              <div className="bs-next">
                <h3 className="bs-h3">내일 {dateLabel(next!)} 첫 방문</h3>
                <div style={{ display: "grid", gridTemplateColumns: `repeat(${tomorrow.length}, minmax(0,1fr))`, gap: 48 }}>
                  {tomorrow.map((t) => (
                    <p key={t.team} className="m-0">
                      <b>{t.team}조</b>{" "}
                      {t.items.length ? t.items.map((x) => `${x.start} ${x.title}`).join(" · ") : "방문 일정 없음"}
                    </p>
                  ))}
                </div>
              </div>
            )}
            {lastPage && <p className="bs-sub" style={{ marginTop: "auto" }}>회의 녹음(Tiro)과 이 기록을 합쳐 {dateLabel(date)} 일지를 작성함.</p>}
          </div>
        ),
      });
    }
    return out;
  }, [seed, day, teamPick, evals, date, dates, at, me, name]);

  const n = slides.length;
  const cur = Math.min(i, Math.max(0, n - 1));
  const go = useCallback((k: number) => setI(Math.max(0, Math.min(n - 1, k))), [n]);
  // The refresh every minute can add a company before the one on screen: stay on the same slide.
  const shownId = useRef<string | undefined>(undefined);
  const order = slides.map((s) => s.id).join("|");
  const lastOrder = useRef(order);
  useEffect(() => {
    if (lastOrder.current !== order) {
      lastOrder.current = order;
      const k = slides.findIndex((s) => s.id === shownId.current);
      if (k >= 0 && k !== cur) {
        setI(k);
        return;
      }
    }
    shownId.current = slides[cur]?.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, cur]);

  if (!seed || !me) return null;
  const sheet = score
    ? (() => {
        const k = evalKey(score.team, score.company.id);
        return (
          <RescoreSheet
            team={score.team}
            company={score.company}
            booth={score.booth}
            date={date}
            saved={evals.get(k)}
            current={relay.get(k)}
            draft={local[k]?.refused ? local[k] : undefined}
            readOnly={!(score.team === me.team || LEADERS.has(me.role))}
            onClose={() => setScore(null)}
          />
        );
      })()
    : null;

  return createPortal(
    <>
      <Deck
        slides={slides}
        at={cur}
        go={go}
        onClose={onClose}
        paused={!!light || !!score}
        bar={
          <>
            <select className="bs-field" aria-label="날짜" value={date} onChange={(e) => { setDate(e.target.value); shownId.current = "cover"; setI(0); }}>
              {dates.map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}
            </select>
            <select className="bs-field" aria-label="조" value={teamPick} onChange={(e) => { setTeamPick(e.target.value as "all" | "A" | "B"); shownId.current = "cover"; setI(0); }}>
              <option value="all">두 조 함께</option>
              <option value="A">A조</option>
              <option value="B">B조</option>
            </select>
            <button className="bs-field hidden sm:inline-flex" onClick={() => void reload()} title="지금 다시 불러오기">
              {state === "loading" ? "불러오는 중" : state === "offline" ? (at ? `인터넷 없음 · ${time(at)} 자료` : "인터넷 없음") : state === "error" ? (at ? `갱신 실패 · ${time(at)} 자료` : "불러오지 못함 · 다시") : `${time(at)} 갱신`}
            </button>
          </>
        }
      />
      {light && <Lightbox light={light} setLight={setLight} name={name} />}
      {sheet}
    </>,
    document.body,
  );
}

function ScoreBlock({ pre, grade, agreed, earlier, later, by }: { pre?: number; grade?: string; agreed?: EvalRow; earlier?: EvalRow; later?: boolean; by: string }) {
  const d = agreed && pre ? agreed.total - pre : undefined;
  const move = d === undefined ? null : <b className={d > 0 ? "up" : d < 0 ? "down" : ""}>{d > 0 ? ` ▲${d}` : d < 0 ? ` ▼${-d}` : " 변동 없음"}</b>;
  const line = agreed ? `${by} 입력${agreed.pending ? " · 보내는 중" : ""}${agreed.note ? ` · ${agreed.note}` : ""}` : earlier ? `${earlier.date} 현장 ${earlier.total}점${later ? " 입력" : " · 오늘 점수 입력 전"}` : "현장 점수 입력 전";
  return (
    <div className="bs-score">
      {agreed ? (
        <>
          <span className="big num">{agreed.total}</span>
          <span className="g">{gradeOf(agreed.total)}</span>
        </>
      ) : (
        <span className="big num" style={{ color: "#b9c3d1" }}>–</span>
      )}
      <span className="pre num">
        사전 {pre ?? "–"}점 {grade ?? ""}
        {move}
        <br />
        {line}
      </span>
    </div>
  );
}

function Factors({ pre, f }: { pre?: number[]; f?: number[] }) {
  return (
    <div className="bs-factors">
      {FACTORS.map((fac, k) => {
        const p = pre?.[k];
        const v = f?.[k];
        const shown = v ?? p ?? 0;
        return (
          <div key={fac.name} className="bs-f">
            <span>{fac.name}</span>
            <span className="track">
              <i style={{ width: `${(shown / 5) * 100}%`, background: v !== undefined ? undefined : "#b9c3d1" }} />
              {v !== undefined && p !== undefined && <u style={{ left: `calc(${(p / 5) * 100}% - 1px)` }} />}
            </span>
            <span className="v num">{v !== undefined ? <><b>{v}</b> · 사전 {p ?? "–"}</> : `사전 ${p ?? "–"}`}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Slides scaled to the screen; keys, swipe, full screen and print. */
function Deck({ slides, at, go, onClose, bar, paused }: { slides: Slide[]; at: number; go: (k: number) => void; onClose: () => void; bar: ReactNode; paused: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.4);
  const [full, setFull] = useState(false);
  const n = slides.length;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const fit = () => {
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setScale(Math.max(0.1, Math.min(w / W, h / H)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    // The whole page, so the large photo view and the score sheet (outside the slides) show in full screen too.
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (paused) return;
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if ((e.key === "Enter" || e.key === " ") && t?.closest?.("a,button")) return;
      const k = e.key;
      if (k === "ArrowRight" || k === "PageDown" || k === " ") go(at + 1);
      else if (k === "ArrowLeft" || k === "PageUp") go(at - 1);
      else if (k === "Home") go(0);
      else if (k === "End") go(n - 1);
      else if (k === "f" || k === "F") toggleFull();
      else if (k === "Escape" && !document.fullscreenElement) onClose();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [at, n, go, toggleFull, onClose, paused]);
  // Swipe left or right to turn a slide (a slide's own scrolling lists keep their vertical scroll).
  const start = useRef<{ x: number; y: number } | null>(null);

  return (
    <div ref={root} className={`bs-root ${full ? "is-full" : ""}`} role="dialog" aria-modal="true" aria-label="회의 브리핑">
      <div className="bs-bar no-print" role="toolbar" aria-label="브리핑 조작">
        <button className="bs-field" onClick={onClose}>← 나가기</button>
        {bar}
        <span className="ml-auto" />
        <select className="bs-field hidden max-w-[16rem] md:inline-flex" aria-label="장표 고르기" value={at} onChange={(e) => go(Number(e.target.value))}>
          {slides.map((s, k) => <option key={s.id} value={k}>{k + 1}. {s.title}</option>)}
        </select>
        <button className="bs-field" onClick={() => go(at - 1)} disabled={at === 0} aria-label="이전 장표">◀</button>
        <span className="num w-[4.2rem] shrink-0 whitespace-nowrap text-center font-semibold" aria-live="polite">{n ? at + 1 : 0} / {n}</span>
        <button className="bs-field" onClick={() => go(at + 1)} disabled={at >= n - 1} aria-label="다음 장표">▶</button>
        <button className="bs-field" onClick={toggleFull} title="전체 화면(F)"><Icon name="expand" size={20} /><span className="hidden sm:inline">{full ? "전체 화면 끝" : "전체 화면"}</span></button>
        <button className="bs-field hidden lg:inline-flex" onClick={() => window.print()} title="장표마다 가로 A4 한 쪽, 인쇄 창에서 「PDF로 저장」">PDF 저장</button>
      </div>
      <div
        ref={stage}
        className="bs-stage"
        onPointerDown={(e) => {
          if (e.isPrimary) start.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerCancel={() => (start.current = null)}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(at + (dx < 0 ? 1 : -1));
          else if (full && Math.abs(dx) < 8 && Math.abs(dy) < 8 && !(e.target as HTMLElement).closest("a,button,select")) go(at + 1);
        }}
      >
        <div className="bs-fit" style={{ width: W * scale, height: H * scale }}>
          {slides.map((s, k) => (
            <section key={s.id} className={`bs-slide ${s.dark ? "dark" : ""} ${k === at ? "on" : ""}`} style={{ transform: `scale(${scale})` }} aria-label={`${k + 1}. ${s.title}`} aria-hidden={k !== at}>
              {s.node}
              <span className="bs-no num">{k + 1} / {n}</span>
            </section>
          ))}
        </div>
      </div>
      <p className="bs-help bs-rotate no-print" style={{ fontWeight: 700, color: "var(--color-ink)" }}>휴대폰을 가로로 돌리면 장표가 크게 보여요.</p>
      <p className="bs-help no-print">← → 넘기기 · 화면을 옆으로 밀어도 넘어감 · F 전체 화면 · 사진을 누르면 크게 보임 · 기록은 1분마다 새로 불러옴</p>
    </div>
  );
}

/** Photos and videos of one company as a fanned pile of cards: tabs by kind, a strip of small previews to pick from, ‹ › or ↑ ↓ to go through. */
function Media({ items, title, name, open }: { items: ReviewCapture[]; title: string; name: (id: string) => string; open: (list: ReviewCapture[], i: number) => void }) {
  const photos = items.filter((r) => r.kind === "photo");
  const videos = items.filter((r) => r.kind === "video");
  const [kind, setKind] = useState<"all" | "photo" | "video">("all");
  const list = kind === "photo" ? photos : kind === "video" ? videos : items;
  const tabs = (
    [
      ["all", "전체", items.length],
      ["photo", "사진", photos.length],
      ["video", "영상", videos.length],
    ] as const
  ).filter(([k, , n]) => k === "all" || (n > 0 && n < items.length));
  return (
    <div className="bs-mediabox">
      {tabs.length > 1 && (
        <div className="bs-tabs" role="tablist" aria-label="기록 종류">
          {tabs.map(([k, label, n]) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>
              {label} <span className="num">{n}</span>
            </button>
          ))}
        </div>
      )}
      <Pile key={kind} items={list} title={title} name={name} open={(i) => open(list, i)} />
    </div>
  );
}

function Pile({ items, title, name, open }: { items: ReviewCapture[]; title: string; name: (id: string) => string; open: (i: number) => void }) {
  const [at, setAt] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const n = items.length;
  const k = n ? ((at % n) + n) % n : 0;
  const go = useCallback((i: number) => setAt(i), []);
  // ↑ ↓ go through the pile on the slide on screen (← → stay for the slides).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!ref.current?.closest(".bs-slide.on") || document.querySelector(".bs-lb")) return;
      if (e.key === "ArrowDown") setAt((x) => x + 1);
      else if (e.key === "ArrowUp") setAt((x) => x - 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>(`[data-i="${k}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [k]);
  const start = useRef<number | null>(null);
  const swiped = useRef(false);
  if (!n) return null;
  // The front card and up to two behind it; the one just passed slides away to the left.
  const pos = (i: number) => {
    const d = (i - k + n) % n;
    if (d < 3) return `p${d}`;
    if (n > 3 && d === n - 1) return "pout";
    return "";
  };
  return (
    <div ref={ref} className="bs-pilebox">
      <div
        className="bs-pile"
        onPointerDown={(e) => {
          e.stopPropagation();
          start.current = e.clientX;
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          const s = start.current;
          start.current = null;
          swiped.current = s !== null && Math.abs(e.clientX - s) > 40;
          if (swiped.current) setAt((x) => x + (e.clientX < s! ? 1 : -1));
        }}
        onClickCapture={(e) => {
          // A swipe is not a tap on the card.
          if (swiped.current) e.stopPropagation();
          swiped.current = false;
        }}
      >
        {items.map((r, i) => {
          const p = pos(i);
          if (!p) return null;
          const front = p === "p0";
          return (
            <article key={r.id} className={`bs-card ${p}`} aria-hidden={!front} onClick={() => (front ? open(i) : p !== "pout" && go(at + ((i - k + n) % n)))}>
              <span className="ph">
                {safeImg(r.thumb) ? <img src={safeImg(r.thumb)} alt="" draggable={false} /> : <span className="bs-noimg"><Icon name={r.kind === "video" ? "video" : "camera"} size={40} /></span>}
                {r.kind === "video" && <span className="play" aria-hidden />}
                {(r.kind === "video" || r.local) && <span className="chip">{r.local ? "보내기 전" : "영상"}</span>}
              </span>
              <span className="tx">
                <span className="k">{KIND[r.kind]} · <span className="num">{time(r.createdAt)}</span> · {name(r.member)}</span>
                <span className="t">{r.memo || `${title} ${KIND[r.kind]}`}</span>
                {front ? (
                  <button className="go" onClick={(e) => { e.stopPropagation(); open(i); }}>
                    크게 보기 →
                  </button>
                ) : null}
              </span>
            </article>
          );
        })}
      </div>
      {n > 1 && (
        <div className="bs-pilenav">
          <button className="bs-round" onClick={() => setAt((x) => x - 1)} aria-label="앞 장">‹</button>
          <span className="num c" aria-live="polite">{k + 1} / {n}</span>
          <button className="bs-round" onClick={() => setAt((x) => x + 1)} aria-label="다음 장">›</button>
          <div ref={strip} className="bs-strip" role="list" aria-label="골라 보기">
            {items.map((r, i) => (
              <button key={r.id} role="listitem" data-i={i} className={i === k ? "on" : ""} onClick={() => go(i)} aria-label={`${i + 1}번째 ${KIND[r.kind]} 고르기`}>
                {safeImg(r.thumb) ? <img src={safeImg(r.thumb)} alt="" draggable={false} /> : <Icon name={r.kind === "video" ? "video" : "camera"} size={20} />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** One record large: Drive's 1600 px picture when online, this phone's own file when not sent yet. */
function Lightbox({ light, setLight, name }: { light: Light; setLight: (l: Light | null) => void; name: (id: string) => string }) {
  const r = light.list[light.i];
  const { me } = useApp();
  const [big, setBig] = useState<{ id: string; src?: string; video?: string; view?: string; failed?: boolean } | null>(null);
  useEffect(() => {
    let gone = false;
    let url: string | undefined;
    (async () => {
      if (r.local) {
        const c = await db.captures.get(r.id);
        if (c?.blob && !gone) {
          url = URL.createObjectURL(c.blob);
          if (!gone) setBig(r.kind === "video" ? { id: r.id, video: url } : { id: r.id, src: url });
        }
        return;
      }
      if (!r.file || !navigator.onLine) return;
      try {
        const got = await reviewFile(r.id);
        if (!gone) setBig({ id: r.id, src: safeImg(got.data), view: safeUrl(got.view), failed: !safeImg(got.data) });
      } catch {
        if (!gone) setBig({ id: r.id, failed: true });
      }
    })();
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [r]);
  const shown = big?.id === r.id ? big : null;
  const swipeX = useRef<number | null>(null);
  const move = useCallback((d: number) => setLight({ list: light.list, i: (light.i + d + light.list.length) % light.list.length }), [light, setLight]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLight(null);
      else if (e.key === "ArrowRight") move(1);
      else if (e.key === "ArrowLeft") move(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, [move, setLight]);
  return (
    <div
      className="bs-lb"
      role="dialog"
      aria-modal="true"
      aria-label="크게 보기"
      onClick={(e) => e.target === e.currentTarget && setLight(null)}
      onPointerDown={(e) => (swipeX.current = e.isPrimary ? e.clientX : null)}
      onPointerUp={(e) => {
        const x = swipeX.current;
        swipeX.current = null;
        if (x !== null && light.list.length > 1 && Math.abs(e.clientX - x) > 50) move(e.clientX < x ? 1 : -1);
      }}
    >
      {shown?.video ? (
        <video src={shown.video} controls autoPlay playsInline />
      ) : shown?.src || safeImg(r.thumb) ? (
        <img src={shown?.src || safeImg(r.thumb)} alt="" className={shown?.src ? "" : "soft"} />
      ) : (
        <p className="m-0 text-white/80">미리보기가 아직 없어요.</p>
      )}
      <p className="m-0 text-center text-[1.05rem] text-white">
        <span className="num">{time(r.createdAt)} · {name(r.member)}</span>
        {r.memo ? ` · ${r.memo}` : ""}
      </p>
      <p className="m-0 text-center text-[0.92rem] text-white/70">
        {r.kind === "video" && !shown?.video && (shown?.view ? <a href={shown.view} target="_blank" rel="noopener noreferrer" className="font-bold text-sky">드라이브에서 영상 재생</a> : me?.role === "admin" ? "영상 링크를 불러오는 중" : "영상은 관리자 PC에서 재생해요")}
        {shown?.failed && "큰 사진을 불러오지 못했어요. 작은 미리보기로 보여요."}
        {!r.file && !r.local && !shown && r.kind === "photo" && "작은 미리보기만 있어요."}
      </p>
      {light.list.length > 1 && (
        <>
          <button className="bs-lb-nav left-3" onClick={() => move(-1)} aria-label="이전 사진">‹</button>
          <button className="bs-lb-nav right-3" onClick={() => move(1)} aria-label="다음 사진">›</button>
        </>
      )}
      <button className="bs-lb-close" onClick={() => setLight(null)} aria-label="닫기">✕</button>
    </div>
  );
}
