// "하루 일지": the last step of the evening. A leader closes the day; Claude on the admin's PC then writes the
// day's log from the records, the agreed scores and the meeting recording, and after the last day the trip
// report. Everyone can open the finished files here.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../components/Icon";
import { Button, Section, Sheet, toast } from "../components/ui";
import { useBackClose } from "../lib/back";
import { haptic } from "../lib/haptic";
import { type Paper, type Papers, papersView, saveFile } from "../lib/papers";
import { focusDate, tripDates } from "../lib/plan";
import { call, RelayError } from "../lib/relay";
import { useApp } from "../lib/store";
import { uid } from "../lib/sync";
import { dateKey, dateLabel, hhmm, lvNow, nowMs } from "../lib/time";

const LEADERS = new Set(["lead", "collector", "admin"]);
const at = (ms: number) => {
  const t = lvNow(ms);
  return `${t.date} ${hhmm(t.minutes)}`;
};

/** Where the papers stand, asked again every minute while the screen is in view. */
function usePapers(what: string | null) {
  const [data, setData] = useState<Papers | null>(null);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const load = useCallback(async () => {
    if (!what) return;
    const mine = ++turn.current;
    try {
      const r = await call<Papers>("day.papers", { what });
      if (mine !== turn.current) return;
      setData(r);
      setFailed(false);
    } catch {
      if (mine === turn.current) setFailed(true); // what was shown stays
    }
  }, [what]);
  useEffect(() => {
    setData(null);
    void load();
    const again = () => document.visibilityState === "visible" && void load();
    const id = setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      turn.current++;
      clearInterval(id);
      document.removeEventListener("visibilitychange", again);
    };
  }, [load]);
  return { data, failed, load };
}

export function DayPapers({ date, visited, scored, waiting }: { date: string; visited: number; scored: number; waiting: number }) {
  const { seed, me } = useApp();
  const last = !!seed && tripDates(seed).at(-1) === date;
  const day = usePapers(date);
  const report = usePapers(last ? "report" : null);
  const [open, setOpen] = useState<"day" | "report" | null>(null);
  if (!seed || !me) return null;
  const leader = LEADERS.has(me.role);

  return (
    <section className="rounded-[22px] bg-white px-5 py-4 card-edge lg:col-span-2 lg:px-6" aria-label="하루 일지">
      <h2 className="m-0 sec-title">하루 일지</h2>
      <Block what={date} title={`${dateLabel(date)} 일지`} papers={day.data} failed={day.failed} leader={leader} onAsk={() => setOpen("day")} />
      {last && (report.data?.close || report.data?.state || report.data?.files.length || day.data?.state?.state === "done") ? (
        <div className="mt-4 border-t border-line pt-4">
          <Block what="report" title="출장 결과보고서(안)" papers={report.data} failed={report.failed} leader={leader} onAsk={() => setOpen("report")} />
        </div>
      ) : null}
      {open &&
        createPortal(
          <CloseSheet
            what={open === "report" ? "report" : date}
            papers={open === "report" ? report.data : day.data}
            facts={open === "report" ? [] : [[`점수 입력`, visited ? `방문 ${visited}개사 중 ${scored}개사` : "방문 표시 없음", visited > scored], ["이 휴대폰에서 보낼 기록", waiting ? `${waiting}건 남음` : "모두 보냄", waiting > 0]]}
            onClose={() => setOpen(null)}
            onDone={() => {
              setOpen(null);
              void (open === "report" ? report : day).load();
            }}
          />,
          document.body,
        )}
    </section>
  );
}

/** All days in one place (기록함): an earlier day's log, a day nobody closed that evening, the trip report. */
export function PaperShelf() {
  const { seed, me } = useApp();
  const clock = lvNow();
  const focus = seed ? focusDate(seed, clock.date, clock.year) : null;
  const dates = seed && focus ? tripDates(seed).filter((d) => focus.preview || dateKey(d) <= dateKey(focus.date)) : [];
  const tabs = seed && dates.length === tripDates(seed).length ? [...dates, "report"] : dates;
  const [pick, setPick] = useState<string | null>(null);
  const what = pick ?? focus?.date ?? null;
  const papers = usePapers(what);
  const [open, setOpen] = useState(false);
  if (!me || !what) return null;
  const title = what === "report" ? "출장 결과보고서(안)" : `${dateLabel(what)} 일지`;
  return (
    <Section title="일지·결과보고서">
      <div className="flex flex-wrap gap-2" role="group" aria-label="날짜 고르기">
        {tabs.map((d) => (
          <button key={d} aria-pressed={d === what} onClick={() => setPick(d)} className={`num min-h-[3rem] rounded-full px-4 font-bold ${d === what ? "bg-navy text-white" : "bg-paper text-ink"}`}>
            {d === "report" ? "결과보고서" : d}
          </button>
        ))}
      </div>
      <div className="mt-2">
        <Block what={what} title={title} papers={papers.data} failed={papers.failed} leader={LEADERS.has(me.role)} onAsk={() => setOpen(true)} />
      </div>
      {open &&
        createPortal(
          <CloseSheet
            what={what}
            papers={papers.data}
            facts={[]}
            onClose={() => setOpen(false)}
            onDone={() => {
              setOpen(false);
              void papers.load();
            }}
          />,
          document.body,
        )}
    </Section>
  );
}

function Block({ what, title, papers, failed, leader, onAsk }: { what: string; title: string; papers: Papers | null; failed: boolean; leader: boolean; onAsk: () => void }) {
  const v = papersView(what, papers, nowMs());
  const newest = papers?.files[0]?.version;
  const files = papers?.files.filter((f) => f.version === newest) ?? [];
  return (
    <div className="lg:flex lg:items-start lg:justify-between lg:gap-8">
      <div className="min-w-0" aria-live="polite">
        <p className="m-0 mt-1 text-[1.02rem]">
          {!papers ? (failed ? "인터넷이 연결되면 일지 상태를 보여 드려요." : "일지 상태를 확인하고 있어요.") : v.line}
        </p>
        {papers?.close && (
          <p className="num m-0 mt-0.5 text-[0.9rem] text-muted">
            요청 {at(papers.close.at)}
            {papers.state?.state === "done" ? ` · 완성 ${at(papers.state.at)}` : ""}
          </p>
        )}
        {papers?.state?.note && v.step !== "asked" && <p className="m-0 mt-1 text-[0.95rem] text-[#8a3a08]">{papers.state.note}</p>}
      </div>
      {papers && (
        <div className="mt-3 flex flex-wrap gap-2 lg:mt-0 lg:shrink-0 lg:justify-end">
          {files.map((f) => (
            <FileButton key={f.name} what={what} file={f} title={title} />
          ))}
          {leader && v.step !== "writing" && (
            <Button tone={v.step === "open" ? "primary" : "secondary"} onClick={onAsk}>
              {v.step === "open" ? (what === "report" ? "지금 만들기" : "정리 완료") : v.step === "asked" ? "요청 고치기" : "다시 만들기"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function FileButton({ what, file, title }: { what: string; file: Paper; title: string }) {
  const [busy, setBusy] = useState(false);
  const kind = file.type === "pdf" ? "PDF" : "한글";
  return (
    <Button
      tone="secondary"
      disabled={busy}
      aria-label={`${title} ${kind} 내려받기`}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await call<{ data: string }>("day.paper", { what, name: file.name });
          saveFile(file, r.data);
          toast(`${title} ${kind} 파일을 내려받았어요.`);
        } catch (e) {
          toast(e instanceof RelayError && e.code === "offline" ? "인터넷이 연결되면 다시 눌러 주세요." : e instanceof RelayError && e.code === "too_large" ? "파일이 커서 앱에서 열 수 없어요. 관리자에게 파일을 받아 주세요." : "파일을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="doc" size={20} />
      {busy ? "받는 중" : `${kind} v${file.version}`}
    </Button>
  );
}

function CloseSheet({ what, papers, facts, onClose, onDone }: { what: string; papers: Papers | null; facts: [string, string, boolean][]; onClose: () => void; onDone: () => void }) {
  useBackClose(true, onClose);
  // What it is, as it stood when the sheet was opened (the minute's refresh does not change it under the fingers).
  const [step] = useState(() => papersView(what, papers, nowMs()).step);
  const again = step === "done" || step === "failed";
  const doc = what === "report" ? "결과보고서" : `${dateLabel(what)} 일지`;
  const title = step === "asked" ? `${doc} 요청 고치기` : again ? `${doc} 다시 만들기` : what === "report" ? "결과보고서 만들기" : `${dateLabel(what)} 정리 완료`;
  const [tiro, setTiro] = useState(papers?.close?.tiro ?? "");
  const [note, setNote] = useState(step === "asked" ? (papers?.close?.note ?? "") : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sent = useRef({ text: "", key: "" }); // the same words sent again are the same request; changed words are a new one
  const url = tiro.trim() ? /https:\/\/[^\s"<>]+/.exec(tiro)?.[0] : "";

  async function send() {
    if (busy) return;
    if (tiro.trim() && !url) return setError("Tiro 링크는 https://로 시작해요. 링크만 다시 붙여 넣어 주세요.");
    setBusy(true);
    setError("");
    const text = JSON.stringify([url, note.trim()]);
    if (sent.current.text !== text) sent.current = { text, key: uid() };
    try {
      await call("day.close", { what, tiro: url || "", note: note.trim(), key: sent.current.key });
      haptic("success");
      toast(what === "report" ? "결과보고서를 맡겼어요." : "정리를 마치고 일지를 맡겼어요.");
      onDone();
    } catch (e) {
      setError(e instanceof RelayError && e.code === "offline" ? "인터넷이 연결되지 않아 맡기지 못했어요. 연결된 뒤 다시 눌러 주세요." : e instanceof RelayError && e.code === "forbidden" ? "총괄·취합·관리자만 맡길 수 있어요." : "맡기지 못했어요. 잠시 뒤 다시 눌러 주세요.");
      setBusy(false);
    }
  }
  const field = "mt-2 block w-full rounded-2xl bg-paper px-4 py-3 text-[1.02rem] leading-relaxed outline-none focus:bg-white focus:ring-2 focus:ring-navy/30";
  return (
    <Sheet title={title} onClose={onClose}>
      {facts.length > 0 && (
        <dl className="m-0 rounded-[22px] bg-white px-5 card-edge">
          {facts.map(([k, val, warn]) => (
            <div key={k} className="flex items-baseline justify-between gap-4 border-t border-line py-3 first:border-0">
              <dt>{k}</dt>
              <dd className={`num m-0 text-right font-bold ${warn ? "text-[#b0480c]" : "text-[#12805c]"}`}>{val}</dd>
            </div>
          ))}
        </dl>
      )}
      {facts.some((f) => f[2]) && <p className="m-0 px-1 text-[0.95rem] text-muted">남은 것이 있어도 맡길 수 있어요. 점수가 없는 기업은 일지에 '미입력'으로 나와요.</p>}
      <div className="rounded-[22px] bg-white px-5 py-4 card-edge">
        {what !== "report" && (
          <label className="block">
            <span className="font-bold">회의 녹음 Tiro 링크</span> <span className="text-[0.9rem] text-muted">선택</span>
            <input value={tiro} onChange={(e) => setTiro(e.target.value)} inputMode="url" maxLength={500} placeholder="비워 두면 그날 저녁 녹음을 찾아요" className={field} />
          </label>
        )}
        <label className={`block ${what !== "report" ? "mt-4" : ""}`}>
          <span className="font-bold">{again ? "고칠 내용" : what === "report" ? "보고서에 넣을 말" : "일지에 넣을 말"}</span> <span className="text-[0.9rem] text-muted">선택</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={1000} placeholder={again ? "예: 2번 기업 후속 조치 기한을 1/20로 바꿈" : what === "report" ? "예: 총 집행액, 공유회 일정" : "예: 오후 셔틀 지연으로 방문 1건을 내일로 옮김"} className={`${field} resize-y`} />
        </label>
      </div>
      {error && (
        <p role="alert" className="m-0 px-1 font-semibold text-[#b0480c]">
          {error}
        </p>
      )}
      <Button big onClick={() => void send()} disabled={busy}>
        {busy ? "맡기는 중" : step === "asked" ? "고친 요청 보내기" : again ? "다시 만들기" : what === "report" ? "결과보고서 맡기기" : "정리 완료하고 일지 맡기기"}
      </Button>
      <p className="m-0 px-1 text-[0.95rem] text-muted">관리자 노트북의 클로드가 확정된 양식으로 작성해요. 노트북이 켜져 있고 인터넷에 연결되어 있어야 해요.</p>
    </Sheet>
  );
}
