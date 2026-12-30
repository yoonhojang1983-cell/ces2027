// "오늘 재평가": at the daily meeting each team agrees one field score per company it visited that day.
// The pre-trip scores are the starting point; only what the visit changed needs a new tap.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../components/Icon";
import { Button, Sheet } from "../components/ui";
import { useBackClose } from "../lib/back";
import { teamArrival, useChecks } from "../lib/checkins";
import { db } from "../lib/db";
import { evalKey, FACTORS, gradeOf, NOTE_MAX, saveEval, totalOf, useEvals } from "../lib/evals";
import { useLiveQuery } from "../lib/live";
import { boothOf, companyForItem, daySchedule } from "../lib/plan";
import { useApp } from "../lib/store";
import { hhmm, lvNow } from "../lib/time";
import type { Company, EvalRow } from "../lib/types";

const VISIT = new Set(["방문", "필수", "투어"]);
const LEADERS = new Set(["lead", "collector", "admin"]);

type Row = { company: Company; booth?: string; visited: boolean };

const diffText = (d: number) => (d > 0 ? `▲${d}` : d < 0 ? `▼${-d}` : "변동 없음");
const diffTone = (d: number) => (d > 0 ? "text-[#12805c]" : d < 0 ? "text-[#c94d00]" : "text-muted");

/** The day's companies to score, per team, and how many of the visited ones have today's score. */
export function useDayScores(date: string) {
  const { seed, me, news } = useApp();
  const { checks } = useChecks();
  const { evals, local, relay } = useEvals();

  // Each team's company visits of the day, visited ones first (a forgotten check-in can still be scored).
  const rowsOf = (team: string): Row[] => {
    if (!seed || !me) return [];
    const members = new Set(seed.members.filter((m) => m.team === team).map((m) => m.id));
    const mine = team === me.team;
    const byCompany = new Map<string, Row>();
    for (const s of daySchedule(seed, team, date)) {
      if (!VISIT.has(s.kind)) continue;
      const c = companyForItem(seed, s);
      if (!c) continue;
      // A company on the plan twice counts as visited if either visit was checked in.
      const arrived = !!teamArrival(news?.checkins ?? [], mine ? checks : {}, members, mine ? me.id : undefined, s.id);
      const r = byCompany.get(c.id);
      if (r) r.visited ||= arrived;
      else byCompany.set(c.id, { company: c, booth: boothOf(s.place), visited: arrived });
    }
    // Scores the team saved for this day on a company this phone's plan does not show (the other team's own changes).
    for (const e of evals.values()) {
      const c = e.team === team && e.date === date && !byCompany.has(e.company) ? seed.companies.find((x) => x.id === e.company) : undefined;
      if (c) byCompany.set(c.id, { company: c, booth: c.booth, visited: true });
    }
    return [...byCompany.values()].sort((a, b) => Number(b.visited) - Number(a.visited));
  };
  const doneToday = (team: string, r: Row) => evals.get(evalKey(team, r.company.id))?.date === date;
  return { evals, local, relay, rowsOf, doneToday };
}

export function RescoreSection({ date }: { date: string }) {
  const { seed, me } = useApp();
  const { evals, local, relay, rowsOf, doneToday } = useDayScores(date);
  const [open, setOpen] = useState<{ team: string; row: Row } | null>(null);
  const teams = useMemo(() => (me ? [me.team, ...["A", "B"].filter((t) => t !== me.team)] : []), [me]);
  if (!seed || !me) return null;
  const canEdit = (team: string) => team === me.team || LEADERS.has(me.role);

  return (
    <section className="rounded-[22px] bg-white px-5 py-3 card-edge lg:col-span-2" aria-label="오늘 재평가">
      <h2 className="m-0 py-1 sec-title">오늘 재평가</h2>
      <p className="m-0 pb-2 text-[0.92rem] text-muted">일과 후 회의에서 조별로 합의한 점수를 기업마다 하나씩 남겨요. 출장 전 점수에서 달라진 요인만 바꾸면 돼요.</p>
      <div className="grid gap-x-8 lg:grid-cols-2">
        {teams.map((team) => {
          const rows = rowsOf(team);
          const visited = rows.filter((r) => r.visited);
          return (
            <div key={team} className="border-t border-line pt-2 lg:border-0">
              <p className="m-0 flex items-baseline justify-between gap-3 py-2 font-bold">
                <span>{team}조</span>
                <span className="num text-right text-[0.92rem] font-semibold text-muted">
                  {!rows.length ? "방문 기업 없음" : visited.length ? `방문 ${visited.length}개사 중 ${visited.filter((r) => doneToday(team, r)).length}개사 입력` : `방문 표시 없음 · 예정 ${rows.length}개사`}
                </span>
              </p>
              <ul className="m-0 list-none p-0">
                {rows.map((r, i) => {
                  const k = evalKey(team, r.company.id);
                  const e = evals.get(k);
                  const today = e?.date === date ? e : undefined;
                  const refused = local[k]?.refused;
                  const pre = r.company.score;
                  const firstUnvisited = !r.visited && (i === 0 || rows[i - 1].visited);
                  return (
                    <li key={r.company.id} className="border-t border-line first:border-0">
                      {firstUnvisited && visited.length > 0 && <p className="m-0 pb-1 pt-3 text-[0.82rem] font-semibold text-muted">방문 표시가 없는 일정</p>}
                      <button onClick={() => setOpen({ team, row: r })} className="flex min-h-[3.6rem] w-full items-center gap-3 py-2 text-left" aria-label={`${r.company.name} 재평가 ${today ? `${today.total}점` : "점수 입력 전"}`}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">{r.company.name}</span>
                          <span className="block text-[0.86rem] text-muted">
                            {r.booth ? `부스 ${r.booth} · ` : ""}
                            {r.visited ? "방문 완료" : "방문 표시 없음"}
                            {pre ? <span className="whitespace-nowrap">{` · 사전 ${pre}점 ${r.company.grade ?? ""}`}</span> : null}
                            {!today && e ? <span className="num whitespace-nowrap">{` · ${e.date} 현장 ${e.total}점`}</span> : null}
                          </span>
                        </span>
                        {refused ? (
                          <span className="shrink-0 text-right text-[0.86rem] font-bold text-[#b0480c]">
                            보내지 못함
                            <span className="block font-semibold">다시 저장</span>
                          </span>
                        ) : today ? (
                          <span className="num shrink-0 text-right">
                            <b className="block text-[1.15rem]">
                              {today.total}
                              <span className="ml-1 text-[0.9rem]">{gradeOf(today.total)}</span>
                            </b>
                            {today.pending ? <span className="block text-[0.8rem] font-semibold text-[#b0480c]">보내는 중</span> : pre ? <span className={`block text-[0.8rem] font-semibold ${diffTone(today.total - pre)}`}>{diffText(today.total - pre)}</span> : null}
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full px-3 py-1.5 text-[0.92rem] font-bold text-navy ring-1 ring-navy/25">{canEdit(team) ? "점수 입력" : "입력 전"}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
      {open &&
        createPortal(
          <RescoreSheet
            team={open.team}
            company={open.row.company}
            booth={open.row.booth}
            date={date}
            saved={evals.get(evalKey(open.team, open.row.company.id))}
            current={relay.get(evalKey(open.team, open.row.company.id))}
            draft={local[evalKey(open.team, open.row.company.id)]?.refused ? local[evalKey(open.team, open.row.company.id)] : undefined}
            readOnly={!canEdit(open.team)}
            onClose={() => setOpen(null)}
          />,
          document.body,
        )}
    </section>
  );
}

export function RescoreSheet({ team, company, booth, date, saved, current, draft, readOnly, onClose }: { team: string; company: Company; booth?: string; date: string; saved?: EvalRow; current?: EvalRow; draft?: EvalRow; readOnly: boolean; onClose: () => void }) {
  useBackClose(true, onClose);
  const { me, memberName } = useApp();
  const pre = company.pre;
  // The pre-trip score where it is a whole point (a half is left to the meeting).
  const prefill = () => FACTORS.map((_, i) => (pre && Number.isInteger(pre[i]) ? pre[i] : undefined));
  // Start from a refused draft, else the saved score (today's, or an earlier day's), else the pre-trip score.
  const start = draft ?? saved;
  const [f, setF] = useState<(number | undefined)[]>(() => start?.f ?? prefill());
  const [note, setNote] = useState(start?.note ?? "");
  const [base, setBase] = useState(saved?.rev);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  // Someone else saved while this sheet was open: take it in if nothing was changed here, else say so.
  const replaced = !!saved && saved.rev !== base;
  useEffect(() => {
    if (replaced && !dirty && !draft && saved) {
      setF(saved.f);
      setNote(saved.note ?? "");
      setBase(saved.rev);
    }
  }, [replaced, dirty, draft, saved]);
  // Viewing the other team's sheet before they scored: nothing is filled in, so pre-trip points are not mistaken for theirs.
  const shownF = readOnly ? (saved?.f ?? FACTORS.map(() => undefined)) : f;
  const shownNote = readOnly ? (saved?.note ?? "") : note;
  const records = useLiveQuery(() => db.captures.filter((c) => !c.deletedAt && c.companyId === company.id).toArray(), [company.id]) ?? [];
  const complete = shownF.every((x): x is number => typeof x === "number");
  const total = complete ? totalOf(shownF as number[]) : undefined;
  const preTotal = company.score;
  const memos = records.filter((r) => r.memo).slice(0, 6);
  const thumbs = records.filter((r) => r.thumb && r.kind !== "card").slice(0, 8);
  const choose = (i: number, n: number) => {
    setDirty(true);
    setF((x) => x.map((v, j) => (j === i ? n : v)));
  };

  async function save() {
    if (!complete || !me || busy || readOnly) return;
    setBusy(true);
    try {
      // Made from the score the relay holds now (the member was told if it changed while the sheet was open).
      await saveEval({ team, company: company.id, name: company.name, date, f: f as number[], note: note.trim(), by: me.id }, current?.rev);
      onClose();
    } finally {
      setBusy(false);
    }
  }
  const diff = total !== undefined && preTotal ? total - preTotal : undefined;
  const who = (e: EvalRow) => `${memberName(e.by).split(" ")[0]} · ${e.date === date ? "" : `${e.date} `}${hhmm(lvNow(e.at).minutes)}`;
  const status = draft ? "보내지 못했어요. 그사이 다른 점수가 저장됐을 수 있어요. 확인 후 다시 저장해 주세요." : saved ? `${who(saved)} 저장${saved.pending ? " · 보내는 중" : ""}${saved.date !== date ? " · 이전 점수" : ""}` : readOnly ? "아직 입력 전" : "저장 전";
  const left = shownF.filter((x) => x === undefined).length;

  return (
    <Sheet title={`${company.name} 재평가`} onClose={onClose} wide>
      {/* Phone: one column in reading order. Tablet: summary and opinion pinned on the left, factors on the right. */}
      <div className="flex flex-col gap-4 p-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-6 lg:px-6 lg:pt-6">
      {/* Hero: continues the sheet's dark header. The live total and its grade band are the one loud thing here. */}
      <section aria-label="평가 요약" className="-mx-4 -mt-4 rounded-b-[30px] bg-night px-5 pb-6 pt-4 text-white lg:mx-0 lg:mt-0 lg:col-start-1 lg:row-start-1 lg:rounded-[30px] lg:px-7 lg:py-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="num m-0 text-[0.9rem] font-semibold text-sky">
              현장 재평가 · {date} · {team}조 합의
            </p>
            <h2 className="m-0 mt-1 line-clamp-2 text-[1.85rem] font-bold leading-tight tracking-[-0.02em] [overflow-wrap:normal]">{company.name}</h2>
            <p className="num m-0 mt-1 text-[0.92rem] text-white/60">
              {booth ? `부스 ${booth}` : "부스 미정"}
              {preTotal ? ` · 사전 ${preTotal}점 ${company.grade ?? ""}` : ""}
            </p>
          </div>
          <div className="shrink-0 text-right" aria-live="polite">
            <p className="num m-0 leading-none">
              {total !== undefined ? <span className="text-[3.4rem] font-bold tracking-[-0.045em]">{total}</span> : <span className="text-[3.4rem] font-light tracking-[-0.045em] text-white/35" aria-label="총점 미정">–</span>}
            </p>
            <p className="m-0 mt-1 text-[0.95rem] font-semibold">
              {total !== undefined ? (
                <>
                  <span className="mr-1.5 inline-grid h-7 w-7 place-items-center rounded-full bg-white text-[0.95rem] font-bold text-night">{gradeOf(total)}</span>
                  {diff !== undefined && <span className={`num ${diff > 0 ? "text-[#6be3a6]" : diff < 0 ? "text-amber" : "text-white/60"}`}>{diff > 0 ? `▲${diff}` : diff < 0 ? `▼${-diff}` : "±0"}</span>}
                </>
              ) : (
                <span className="text-white/70">{readOnly ? "미입력" : `${left}개 남음`}</span>
              )}
            </p>
          </div>
        </div>
        <GradeGauge total={total} pre={preTotal} />
        <p className={`m-0 mt-4 text-[0.88rem] ${draft || saved?.pending ? "font-semibold text-amber" : "text-white/70"}`}>{status}</p>
      </section>

      <div className="flex flex-col gap-4 lg:col-start-2 lg:row-span-3 lg:row-start-1">
      <p className="m-0 flex flex-wrap gap-x-3 gap-y-0.5 px-1 text-[0.86rem] text-muted">
        {["미흡", "다소 미흡", "보통", "우수", "매우 우수"].map((w, i) => (
          <span key={w} className="whitespace-nowrap">
            <b className="num mr-1 text-ink">{i + 1}</b>
            {w}
          </span>
        ))}
      </p>

      {/* One row per factor: name and what it weighs, then the five points as one wide control with the pre-trip pin under it. */}
      <section aria-label="요인별 점수" className="rounded-[26px] bg-white px-4 py-1 card-edge lg:px-6">
        {FACTORS.map((fac, i) => {
          const p = pre?.[i];
          const half = p !== undefined && !Number.isInteger(p) ? p : undefined;
          const undecided = !readOnly && shownF[i] === undefined && half !== undefined;
          const v = shownF[i];
          // Shown on the same 20-point scale as the factor score next to it.
          const d = v !== undefined && p !== undefined ? Math.round((v - p) * 4 * 10) / 10 : undefined;
          return (
            <div key={fac.name} className="border-t border-line py-4 first:border-0">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="m-0 text-[1.08rem] font-bold tracking-[-0.01em]">{fac.name}</h3>
                <p className="num m-0 shrink-0 text-[0.9rem] text-muted">
                  {d !== undefined && d !== 0 ? <b className={`mr-2 ${d > 0 ? "text-[#12805c]" : "text-[#c94d00]"}`}>{d > 0 ? `▲${d}` : `▼${-d}`}</b> : null}
                  <span className="font-bold text-ink">{v !== undefined ? v * 4 : "–"}</span>
                  <span>/20</span>
                </p>
              </div>
              <p className="m-0 mt-0.5 text-[0.86rem] leading-snug text-muted">{fac.hint}</p>
              {undecided && <p className="m-0 mt-1 text-[0.86rem] font-semibold leading-snug text-[#b0480c]">사전 {half}점이에요. 현장에서 본 대로 정해 주세요(기준 {Math.floor(half!)}점 또는 {Math.ceil(half!)}점).</p>}
              <div className="relative mt-3 pb-6">
                <div className="grid grid-cols-5 gap-1 rounded-[18px] bg-paper p-1" role="radiogroup" aria-label={`${fac.name} 점수`}>
                  {[1, 2, 3, 4, 5].map((n) => {
                    const on = v === n;
                    const candidate = undecided && (n === Math.floor(half!) || n === Math.ceil(half!));
                    return (
                      <button
                        key={n}
                        role="radio"
                        aria-checked={on}
                        aria-label={`${fac.name} ${n}점`}
                        disabled={readOnly}
                        onClick={() => choose(i, n)}
                        className={`num h-12 rounded-[14px] text-[1.2rem] font-bold transition-[background-color,color,box-shadow,transform] duration-200 active:scale-[0.96] disabled:cursor-default ${on ? "bg-navy text-white shadow-[0_10px_20px_-12px_rgba(14,47,90,0.95)]" : candidate ? "bg-white text-[#b0480c] ring-2 ring-inset ring-[#c45a0c]" : "text-ink/75 hover:bg-white hover:text-ink"}`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
                {p !== undefined && (
                  // The pin sits under the pre-trip point; a half sits on the line between its two points.
                  <span className="pointer-events-none absolute bottom-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `calc(0.25rem + (100% - 1.5rem) * ${(p - 0.5) / 5} + 0.25rem * ${p - 1})` }} aria-hidden>
                    <span className={`h-0 w-0 border-x-[5px] border-b-[6px] border-x-transparent ${half !== undefined ? "border-b-[#e8923f]" : "border-b-ink/35"}`} />
                    <span className={`num whitespace-nowrap text-[0.8rem] font-semibold leading-tight ${half !== undefined ? "text-[#b0480c]" : "text-muted"}`}>사전 {p}</span>
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </section>

      </div>
      <label className="block rounded-[26px] bg-white px-4 pb-3 pt-4 card-edge lg:col-start-1 lg:row-start-2 lg:px-6">
        <span className="flex items-baseline justify-between">
          <span className="text-[1.02rem] font-bold">종합 의견</span>
          <span className="num text-[0.82rem] text-muted">
            {shownNote.length}/{NOTE_MAX}
          </span>
        </span>
        <textarea
          value={shownNote}
          maxLength={NOTE_MAX}
          onChange={(e) => {
            setDirty(true);
            setNote(e.target.value);
          }}
          disabled={readOnly}
          rows={4}
          placeholder="달라진 점과 근거를 적어요. 예: 국내 공공 실적, 실증 가능성·비용, 성능 수치 근거, 보안·폐쇄망, 국내 협력사"
          className="mt-2 block w-full resize-y rounded-2xl bg-paper px-4 py-3 text-[1.02rem] leading-relaxed outline-none transition-shadow focus:bg-white focus:ring-2 focus:ring-navy/30"
        />
      </label>

      {(memos.length > 0 || thumbs.length > 0) && (
        <section aria-label="이 휴대폰의 기록" className="px-1 lg:col-start-1 lg:row-start-3">
          <p className="m-0 mb-2 flex items-center gap-1.5 text-[0.95rem] font-bold text-muted">
            <Icon name="memo" size={17} /> 참고: 이 휴대폰의 기록 {records.length}건
          </p>
          {thumbs.length > 0 && (
            <div className="mb-2 grid grid-cols-4 gap-1.5">
              {thumbs.map((t) => (
                <img key={t.id} src={t.thumb} alt="" className="aspect-square w-full rounded-xl object-cover" />
              ))}
            </div>
          )}
          <ul className="m-0 list-none p-0">
            {memos.map((m) => (
              <li key={m.id} className="border-t border-line py-2 text-[0.95rem] first:border-0">
                {m.memo}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* The save bar stays in reach while the sheet scrolls. */}
      <div className="sticky bottom-0 z-20 -mx-4 bg-gradient-to-t from-paper from-70% to-paper/0 px-4 pb-3 pt-6 lg:col-span-2 lg:mx-0 lg:px-0">
        {replaced && dirty && saved && (
          <div role="alert" className="mb-2 flex items-center gap-3 rounded-2xl bg-white px-4 py-3 text-[0.95rem] card-edge">
            <p className="m-0 flex-1 font-semibold text-[#b0480c]">
              {memberName(saved.by).split(" ")[0]}님이 방금 {saved.total}점을 저장했어요. 지금 저장하면 이 입력으로 바뀌어요.
            </p>
            <button
              onClick={() => {
                setF(saved.f);
                setNote(saved.note ?? "");
                setBase(saved.rev);
                setDirty(false);
              }}
              className="min-h-[2.75rem] shrink-0 rounded-xl px-3 font-bold text-navy ring-1 ring-navy/25"
            >
              그 점수 보기
            </button>
          </div>
        )}
        {readOnly ? (
          <p className="m-0 rounded-2xl bg-white px-4 py-3 text-center text-muted card-edge">{saved ? "" : "아직 현장 점수가 입력되지 않았어요. "}{team}조 점수는 {team}조 조원이나 총괄·관리자가 입력해요.</p>
        ) : (
          <Button big onClick={() => void save()} disabled={!complete || busy} className="w-full">
            {busy ? "저장하는 중…" : complete ? `${team}조 합의 점수 ${total}점 · ${gradeOf(total!)}등급 저장` : `${left}개 요인을 더 정해 주세요`}
          </Button>
        )}
      </div>
      </div>
    </Sheet>
  );
}

/** 50–100 drawn to scale: C below 65, B 65–74, A 75–84, S 85 and up. The field total rides on it; the pre-trip total is a tick below. */
function GradeGauge({ total, pre }: { total?: number; pre?: number }) {
  const pct = (x: number) => Math.min(100, Math.max(0, ((x - 50) / 50) * 100));
  const at = (x: number) => `${pct(x)}%`;
  const bands = [
    { g: "C", from: 50, to: 65 },
    { g: "B", from: 65, to: 75 },
    { g: "A", from: 75, to: 85 },
    { g: "S", from: 85, to: 100 },
  ];
  const now = total !== undefined ? gradeOf(total) : undefined;
  return (
    <div className="relative mt-5 pt-1" role="img" aria-label={`등급 구간. 현장 ${total ?? "미정"}점, 사전 ${pre ?? "없음"}점`}>
      <div className="flex h-2.5 gap-[3px]">
        {bands.map((b) => (
          <span key={b.g} className={`rounded-full transition-colors duration-300 ${now === b.g ? "bg-white" : "bg-white/18"}`} style={{ width: `${((b.to - b.from) / 50) * 100}%` }} />
        ))}
      </div>
      {total !== undefined && <span className="absolute top-0 h-[18px] w-[18px] -translate-x-1/2 rounded-full border-[3px] border-night bg-amber shadow-[0_0_0_2px_rgba(255,255,255,0.9)] transition-[left] duration-300" style={{ left: `clamp(9px, ${pct(total)}%, calc(100% - 9px))` }} aria-hidden />}
      {pre !== undefined && <span className="absolute top-[15px] h-2 w-[2px] -translate-x-1/2 bg-white/60" style={{ left: at(pre) }} aria-hidden />}
      <div className="mt-3 flex text-[0.78rem]">
        {bands.map((b) => (
          <span key={b.g} className={`num ${now === b.g ? "font-bold text-white" : "text-white/70"}`} style={{ width: `${((b.to - b.from) / 50) * 100}%` }}>
            {b.g} <span className="font-normal">{b.g === "S" ? "85+" : b.g === "C" ? "~64" : `${b.from}`}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
