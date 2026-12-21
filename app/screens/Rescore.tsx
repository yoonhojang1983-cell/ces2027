// "오늘 재평가": at the daily meeting each team agrees one field score per company it visited that day.
// The pre-trip scores are the starting point; only what the visit changed needs a new tap.
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../components/Icon";
import { Button, Sheet } from "../components/ui";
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

export function RescoreSection({ date }: { date: string }) {
  const { seed, me, news } = useApp();
  const { checks } = useChecks();
  const { evals, local, relay } = useEvals();
  const [open, setOpen] = useState<{ team: string; row: Row } | null>(null);
  const teams = useMemo(() => (me ? [me.team, ...["A", "B"].filter((t) => t !== me.team)] : []), [me]);
  if (!seed || !me) return null;

  // Each team's company visits of the day, visited ones first (a forgotten check-in can still be scored).
  const rowsOf = (team: string): Row[] => {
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
  const canEdit = (team: string) => team === me.team || LEADERS.has(me.role);

  return (
    <section className="rounded-[22px] bg-white px-5 py-3 card-edge lg:col-span-2" aria-label="오늘 재평가">
      <h2 className="m-0 py-1 sec-title">오늘 재평가</h2>
      <p className="m-0 pb-2 text-[0.92rem] text-muted">일과 후 회의에서 조별로 합의한 점수를 기업마다 하나씩 남겨요. 출장 전 점수에서 달라진 요인만 바꾸면 돼요.</p>
      <div className="grid gap-x-8 lg:grid-cols-2">
        {teams.map((team) => {
          const rows = rowsOf(team);
          const visited = rows.filter((r) => r.visited);
          const doneToday = (r: Row) => evals.get(evalKey(team, r.company.id))?.date === date;
          return (
            <div key={team} className="border-t border-line pt-2 lg:border-0">
              <p className="m-0 flex items-baseline justify-between gap-3 py-2 font-bold">
                <span>{team}조</span>
                <span className="num text-right text-[0.92rem] font-semibold text-muted">
                  {!rows.length ? "방문 기업 없음" : visited.length ? `방문 ${visited.length}개사 중 ${visited.filter(doneToday).length}개사 입력` : `방문 표시 없음 · 예정 ${rows.length}개사`}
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

function RescoreSheet({ team, company, booth, date, saved, current, draft, readOnly, onClose }: { team: string; company: Company; booth?: string; date: string; saved?: EvalRow; current?: EvalRow; draft?: EvalRow; readOnly: boolean; onClose: () => void }) {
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
  const by = draft ? "보내지 못했어요. 그사이 다른 점수가 저장됐을 수 있어요. 확인 후 다시 저장해 주세요." : saved ? `${who(saved)}${saved.pending ? " · 보내는 중" : ""}${saved.date !== date ? " (이전 점수)" : ""}` : "새로 입력";

  return (
    <Sheet title={`${company.name} 재평가`} onClose={onClose}>
      {/* Form head: what is scored, by whom. */}
      <section aria-label="평가 대상" className="bg-white ring-1 ring-ink/70">
        <div className="flex items-baseline justify-between gap-3 border-b border-ink/70 px-4 py-3">
          <h2 className="m-0 text-[1.2rem] font-bold tracking-[-0.01em]">현장 재평가표</h2>
          <p className="num m-0 shrink-0 text-[0.95rem] font-semibold text-muted">{date}</p>
        </div>
        <dl className="m-0 grid grid-cols-[4.5rem_1fr] text-[0.98rem] [&>dd]:border-b [&>dd]:border-line [&>dt]:border-b [&>dt]:border-line [&>*:nth-last-child(-n+2)]:border-0">
          <dt className="bg-paper px-3 py-2.5 font-semibold text-muted">기업</dt>
          <dd className="m-0 px-3 py-2.5 font-bold">{company.name}</dd>
          <dt className="bg-paper px-3 py-2.5 font-semibold text-muted">평가</dt>
          <dd className="m-0 px-3 py-2.5">
            {team}조 합의{booth ? <span className="num text-muted"> · 부스 {booth}</span> : null}
          </dd>
          <dt className="bg-paper px-3 py-2.5 font-semibold text-muted">입력</dt>
          <dd className={`m-0 px-3 py-2.5 ${draft || saved?.pending ? "font-semibold text-[#b0480c]" : "text-muted"}`}>{by}</dd>
        </dl>
      </section>

      {/* The sheet itself: one row per factor, the five points as the columns. */}
      <section aria-label="요인별 점수" className="bg-white ring-1 ring-ink/70">
        <p className="m-0 border-b border-line px-3 py-2 text-[0.85rem] text-muted">1 미흡 · 2 다소 미흡 · 3 보통 · 4 우수 · 5 매우 우수 · 요인별 20점 만점(×4)</p>
        <div className="grid grid-cols-[minmax(5.2rem,1fr)_2.3rem_repeat(5,2.15rem)] lg:grid-cols-[minmax(10rem,1fr)_4.5rem_repeat(5,5.5rem)] border-b border-ink/70 bg-paper text-center text-[0.82rem] font-bold text-muted">
          <span className="whitespace-nowrap px-2.5 py-2 text-left">평가 요인</span>
          <span className="border-l border-line py-2">사전</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <span key={n} className="num border-l border-line py-2">
              {n}
            </span>
          ))}
        </div>
        {FACTORS.map((fac, i) => {
          const half = pre && !Number.isInteger(pre[i]) ? pre[i] : undefined;
          const undecided = !readOnly && shownF[i] === undefined && half !== undefined;
          return (
            <div key={fac.name} className="border-b border-line last:border-0">
              <div className="grid grid-cols-[minmax(5.2rem,1fr)_2.3rem_repeat(5,2.15rem)] lg:grid-cols-[minmax(10rem,1fr)_4.5rem_repeat(5,5.5rem)] items-stretch" role="radiogroup" aria-label={`${fac.name} 점수`}>
                <p className="m-0 flex items-center px-2.5 py-2 text-[1.02rem] font-bold leading-tight [overflow-wrap:normal]">{fac.name}</p>
                <span className={`num flex items-center justify-center border-l border-line text-[0.98rem] ${half !== undefined ? "font-bold text-[#b0480c]" : "text-muted"}`}>{pre ? pre[i] : "–"}</span>
                {[1, 2, 3, 4, 5].map((n) => {
                  const on = shownF[i] === n;
                  const candidate = half !== undefined && (n === Math.floor(half) || n === Math.ceil(half));
                  return (
                    <span key={n} className="border-l border-line p-[3px]">
                      <button
                        role="radio"
                        aria-checked={on}
                        aria-label={`${fac.name} ${n}점`}
                        disabled={readOnly}
                        onClick={() => choose(i, n)}
                        className={`num grid h-11 w-full place-items-center rounded-[10px] text-[1.12rem] font-bold transition-colors duration-150 ${on ? "bg-navy text-white shadow-[0_6px_14px_-8px_rgba(14,47,90,0.9)]" : candidate && undecided ? "text-[#b0480c] outline-dashed outline-2 -outline-offset-2 outline-[#d9772f]" : "text-ink/35 hover:bg-paper"} disabled:cursor-default`}
                      >
                        {n}
                      </button>
                    </span>
                  );
                })}
              </div>
              <p className={`m-0 px-2.5 pb-2 text-[0.83rem] leading-snug ${undecided ? "font-semibold text-[#b0480c]" : "text-muted"}`}>{undecided ? `사전 ${half}점: ${Math.floor(half!)}점과 ${Math.ceil(half!)}점 중에서 정해 주세요.` : fac.hint}</p>
            </div>
          );
        })}

        {/* Totals: pre-trip against field, then the grade band the field total falls in. */}
        <div className="grid grid-cols-[1fr_auto] items-end gap-3 border-t-2 border-ink/80 px-3 pb-3 pt-3" aria-live="polite">
          <div>
            <p className="m-0 text-[0.85rem] font-bold text-muted">합계(100점 만점)</p>
            <p className="num m-0 mt-0.5 text-[0.95rem] text-muted">
              사전 {preTotal ?? "–"}점{company.grade ? ` ${company.grade}` : ""}
              {diff !== undefined && <span className={`ml-2 font-bold ${diff > 0 ? "text-[#12805c]" : diff < 0 ? "text-[#c94d00]" : ""}`}>{diff > 0 ? `▲${diff}` : diff < 0 ? `▼${-diff}` : "변동 없음"}</span>}
            </p>
          </div>
          <p className="num m-0 text-right leading-none">
            <span className="text-[2.6rem] font-bold tracking-[-0.03em]">{total ?? "–"}</span>
            <span className="ml-1 text-[1rem] font-semibold text-muted">점</span>
          </p>
        </div>
        <ol className="m-0 grid list-none grid-cols-4 border-t border-line p-0 text-center" aria-label="등급 구간">
          {(
            [
              ["S", "85 이상"],
              ["A", "75–84"],
              ["B", "65–74"],
              ["C", "65 미만"],
            ] as const
          ).map(([g, range]) => {
            const on = total !== undefined && gradeOf(total) === g;
            return (
              <li key={g} aria-current={on || undefined} className={`border-l border-line py-2 first:border-0 ${on ? "bg-navy text-white" : "text-muted"}`}>
                <b className="block text-[1.15rem] leading-tight">{g}</b>
                <span className="num block text-[0.78rem]">{range}</span>
              </li>
            );
          })}
        </ol>
      </section>

      <label className="block bg-white ring-1 ring-ink/70">
        <span className="block border-b border-ink/70 px-3 py-2 text-[0.95rem] font-bold">종합 의견(선택)</span>
        <textarea
          value={shownNote}
          maxLength={NOTE_MAX}
          onChange={(e) => {
            setDirty(true);
            setNote(e.target.value);
          }}
          disabled={readOnly}
          rows={4}
          placeholder="달라진 점과 근거. 예: 국내 공공 실적, 실증 가능성·비용, 성능 수치 근거, 보안·폐쇄망, 국내 협력사"
          className="block w-full resize-y bg-[linear-gradient(transparent_calc(2rem-1px),var(--color-line)_calc(2rem-1px))] bg-[length:100%_2rem] bg-local px-3 pt-[0.3rem] text-[1.02rem] leading-[2rem] outline-none"
        />
      </label>

      {(memos.length > 0 || thumbs.length > 0) && (
        <section aria-label="이 휴대폰의 기록" className="px-1">
          <p className="m-0 mb-2 flex items-center gap-1.5 text-[0.95rem] font-bold text-muted">
            <Icon name="memo" size={17} /> 참고: 이 휴대폰의 기록 {records.length}건
          </p>
          {thumbs.length > 0 && (
            <div className="mb-2 grid grid-cols-4 gap-1.5">
              {thumbs.map((t) => (
                <img key={t.id} src={t.thumb} alt="" className="aspect-square w-full rounded-lg object-cover" />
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
      <div className="sticky bottom-0 -mx-4 border-t border-line bg-paper/95 px-4 pb-3 pt-3 backdrop-blur">
        {replaced && dirty && saved && (
          <div role="alert" className="mb-2 flex items-center gap-3 text-[0.95rem]">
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
          <p className="m-0 text-center text-muted">{saved ? "" : "아직 현장 점수가 입력되지 않았어요. "}{team}조 점수는 {team}조 조원이나 총괄·관리자가 입력해요.</p>
        ) : (
          <Button big onClick={() => void save()} disabled={!complete || busy} className="w-full">
            {busy ? "저장하는 중…" : complete ? `${team}조 합의 점수 ${total}점(${gradeOf(total!)}) 저장` : `${shownF.filter((x) => x === undefined).length}개 요인을 더 정해 주세요`}
          </Button>
        )}
      </div>
    </Sheet>
  );
}
