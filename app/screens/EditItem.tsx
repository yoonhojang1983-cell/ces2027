// Change one item of the team's schedule on site: time, length, building and booth, name, memo.
// The change is shown at once and reaches every phone of the same team; "계획대로" undoes it.
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Button, Sheet, toast } from "../components/ui";
import { changeText } from "../lib/edits";
import { allCompanies, boothOf } from "../lib/plan";
import { loadExhibitors, norm, onExhibitors, searchExhibitors, type ExHit, type ExPack } from "../lib/exhibitors";
import { useChecks } from "../lib/checkins";
import { useNav } from "../lib/nav";
import { useApp } from "../lib/store";
import { useVisitNow } from "../lib/visit";
import { hhmm, lvNow, toMinutes } from "../lib/time";

const BUILDINGS = ["LVCC West", "LVCC North", "LVCC Central", "LVCC South", "Venetian Hall G", "Venetian A–D", "Fontainebleau", "숙소"];
const LENGTHS = [15, 20, 30, 40, 45, 60, 90];
const KINDS = ["방문", "식사", "이동", "정리", "관람"];

function split(place: string) {
  const booth = boothOf(place) ?? "";
  return { building: booth ? place.replace(booth, " ").replace(/\s+/g, " ").replace(/[\s·,#-]+$/, "").trim() : place, booth };
}

/** `visit`: add a visit that was not on the plan (kind fixed, time now); it goes into the evening briefing by itself.
 *  `arrive`: added on the spot, so the team is checked in to it at once (and out of the visit it was on). */
export function EditItem({ id, date, visit, arrive, onClose }: { id?: string; date: string; visit?: boolean; arrive?: boolean; onClose: () => void }) {
  const { seed, planSeed, me, editPlan, memberName } = useApp();
  const { check } = useChecks();
  const nav = useNav();
  const open = useVisitNow();
  const item = id ? seed?.schedule.find((s) => s.id === id) : undefined;
  const planned = id ? planSeed?.schedule.find((s) => s.id === id) : undefined;
  const p0 = split(item?.place ?? "");
  const [start, setStart] = useState(() => {
    if (item) return item.start;
    const now = lvNow();
    return visit && now.date === date ? hhmm(Math.floor(now.minutes / 5) * 5) : "10:00";
  });
  const [minutes, setMinutes] = useState(item?.minutes ?? 30);
  const [kind, setKind] = useState(item?.kind ?? "방문");
  const isVisit = !item && visit;
  const [title, setTitle] = useState(item?.title ?? "");
  // A booth found on the spot is most likely in the building of the visit just before.
  const [building, setBuilding] = useState(() => p0.building || (!id && visit && arrive && open ? split(open.item.place).building : ""));
  const [booth, setBooth] = useState(p0.booth);
  const [note, setNote] = useState(item?.note ?? "");
  const [busy, setBusy] = useState(false);
  // One id for the new item while the sheet is open, so pressing save again after a failure changes the
  // same item instead of adding a second one.
  const newId = useRef(`X${Date.now().toString(36)}`);
  // The visit that was open when the sheet opened (check-ins load a moment later on a fresh start).
  const touched = useRef(false);
  useEffect(() => {
    if (!id && visit && arrive && open && !touched.current && !building) setBuilding(split(open.item.place).building);
  }, [id, visit, arrive, open, building]);
  const companies = useMemo(() => (seed ? allCompanies(seed) : []), [seed]);
  // Name search: our own list first, then the whole CES directory (stored on the phone, so offline too).
  const [ex, setEx] = useState<ExPack | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    const read = () => void loadExhibitors().then((x) => !gone && setEx(x));
    read();
    const off = onExhibitors(read); // the list arrived while this sheet is open
    return () => {
      gone = true;
      off();
    };
  }, []);
  const [sug, setSug] = useState(false);
  const q = title.trim();
  const isBoothQ = /^\d{3,6}$/.test(q);
  const planHits = useMemo(() => {
    if (!sug || (!isBoothQ && norm(q).length < 2)) return [];
    const k = norm(q);
    const found = companies.filter((c) => (isBoothQ ? !!c.booth?.startsWith(q) : norm(c.name).includes(k)));
    // The name or booth typed in full first.
    const exact = (c: (typeof companies)[number]) => (isBoothQ ? c.booth === q : norm(c.name).startsWith(k));
    return [...found.filter(exact), ...found.filter((c) => !exact(c))].slice(0, 3);
  }, [sug, q, isBoothQ, companies]);
  const exHits = useMemo(() => {
    if (!sug || !ex) return [];
    const mine = new Set(planHits.map((c) => norm(c.name) + "|" + (c.booth ?? "")));
    return searchExhibitors(ex.rows, q, 10)
      .filter((h) => !mine.has(norm(h.name) + "|" + h.booth))
      .slice(0, 8 - planHits.length);
  }, [sug, ex, q, planHits]);
  function pickHit(h: ExHit) {
    setTitle(h.name);
    setBooth(/^\d{4,6}$/.test(h.booth) ? h.booth : "");
    if (h.place) setBuilding(h.place);
    touched.current = true;
    setSug(false);
  }

  if (!seed || !me) return null;
  const team = `${me.team}조`;
  const valid = /^\d{2}:\d{2}$/.test(start) && title.trim().length > 0 && minutes >= 0 && minutes <= 720;
  const place = [building.trim(), booth.trim()].filter(Boolean).join(" ");

  // Picking a company from the list fills in its hall and booth.
  function pickTitle(v: string) {
    setTitle(v);
    const c = companies.find((x) => x.name === v);
    if (!c) return;
    // Hall and booth change together, so another company's booth is never left behind.
    setBooth(c.booth && /^\d{4,6}$/.test(c.booth) ? c.booth : "");
    touched.current = true;
    setBuilding(c.hall && c.hall !== "미확인" ? c.hall.replace(/ · .*$/, "").replace(/^Venetian Expo /, "Venetian ").replace(/ Hall$/, "") : "");
  }

  async function save(extra: { deleted?: boolean; reset?: boolean } = {}) {
    setBusy(true);
    try {
      const sid = item?.id ?? newId.current;
      if (extra.reset || extra.deleted) await editPlan({ schedule: sid, ...extra });
      else await editPlan({ schedule: sid, date: item?.date ?? date, start, minutes, kind: item?.kind ?? kind, title: title.trim(), place, note: note.trim() });
      if (isVisit && arrive && !extra.reset && !extra.deleted) {
        // Here now: the booth before is done, and the team is at this one (records then go with it).
        const before = open && open.item.id !== sid ? open.item : undefined;
        if (before) await check(before, "leave");
        await check({ id: sid, date, team: me!.team, start, minutes, kind: "방문", title: title.trim(), place, note: note.trim() }, "arrive");
        toast(`${before ? `${before.title} 방문을 마치고 ` : ""}${title.trim()} 도착을 ${team}에 알렸어요.`);
        nav.open({ kind: "booth", id: sid }, "editItem"); // straight on to its records
        return;
      }
      toast(extra.reset ? "계획대로 되돌렸어요." : extra.deleted ? `일정을 취소했어요. ${team} 모두에게 보여요.` : isVisit ? "방문을 추가했어요. 회의 브리핑에도 들어가요." : `${team} 모두의 일정에 반영했어요.`);
      onClose();
    } catch {
      toast("저장하지 못했어요. 한 번 더 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }

  const field = "min-h-[3.1rem] w-full rounded-2xl border border-line bg-white px-4 text-[1.05rem] outline-none focus:border-navy";
  return (
    <Sheet title={item ? "일정 고치기" : isVisit ? "계획 외 방문 추가" : "일정 추가"} onClose={onClose}>
      {isVisit && (
        <p className="m-0 text-[1rem]">
          {arrive ? "지금 방문한 부스를 일정에 넣고 우리 조 도착을 알려요. " : "계획에 없던 기업에 방문했으면 여기에 남겨요. "}기업 목록에서 고르거나, 목록에 없으면 이름을 적어요. 저녁 <b>회의 브리핑</b>에 그 기업 장표가 자동으로 생겨요.
        </p>
      )}
      {isVisit && arrive && open && (
        <p className="m-0 rounded-2xl bg-white px-4 py-3 text-[1rem] card-edge">
          저장하면 지금 방문 중인 <b>{open.item.title}</b> 방문을 마치고, 이 부스 도착을 알려요.
        </p>
      )}
      <p className="m-0 flex items-center gap-2 text-[0.95rem] text-muted">
        <Icon name="people" size={20} className="shrink-0" /> 바꾼 내용은 {team} 모두의 폰에 바로 보여요. 누가 언제 바꿨는지도 함께 남아요. 시간·이름·장소는 저녁 회의 브리핑에서 두 조가 함께 봐요. 메모는 {team}만 봐요.
      </p>
      {item?.edited && (
        <p className="m-0 rounded-2xl bg-white px-4 py-3 text-[0.95rem] card-edge">
          <b>{memberName(item.edited.by)}</b>님이 <span className="num">{new Date(item.edited.at).toLocaleTimeString("ko-KR", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit", hour12: false })}</span>에 바꿈 · {changeText(item)}
          {planned && (
            <span className="block text-muted">
              원래 계획: <span className="num">{planned.start}</span> {planned.title} · {planned.place}
            </span>
          )}
        </p>
      )}

      <section className="card flex flex-col gap-5 p-5">
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="font-bold">시작</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={`${field} num`} />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="font-bold">끝</span>
            <span className="num flex min-h-[3.1rem] items-center px-1 text-[1.05rem] text-muted">{/^\d{2}:\d{2}$/.test(start) ? hhmm(toMinutes(start) + minutes) : "-"}</span>
          </div>
        </div>
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-2 font-bold">걸리는 시간</legend>
          <div className="flex flex-wrap gap-2">
            {LENGTHS.map((m) => (
              <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className="chip num min-h-[2.9rem] rounded-full px-4 font-bold">
                {m}분
              </button>
            ))}
            <label className="flex items-center gap-1">
              <input type="number" min={0} max={720} value={minutes || ""} onChange={(e) => setMinutes(Math.max(0, Math.min(720, Math.round(Number(e.target.value)) || 0)))} className={`${field} num w-24`} aria-label="걸리는 시간(분)" />
              <span>분</span>
            </label>
          </div>
        </fieldset>

        {!item && !isVisit && (
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 font-bold">종류</legend>
            <div className="flex flex-wrap gap-2">
              {KINDS.map((k) => (
                <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className="chip min-h-[2.9rem] rounded-full px-4 font-bold">
                  {k}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="font-bold">{isVisit ? "기업 이름 또는 부스 번호" : "이름 (기업은 이름·부스 번호로 찾으면 부스가 채워져요)"}</span>
          <input
            value={title}
            autoComplete="off"
            onChange={(e) => {
              pickTitle(e.target.value);
              setSug(true);
            }}
            onKeyDown={(e) => e.key === "Escape" && setSug(false)}
            onFocus={(e) => {
              setSug(true);
              // The on-screen keyboard takes the lower half: once it is up, bring the box (and the list
              // under it) to the top of what is left.
              // (After the last size change: the browser scrolls the box into view itself while the keyboard opens.)
              const box = e.currentTarget.parentElement;
              const vv = window.visualViewport;
              let t = setTimeout(() => go(), 450);
              const go = () => box?.scrollIntoView({ block: "start" });
              const later = () => {
                clearTimeout(t);
                t = setTimeout(go, 150);
              };
              vv?.addEventListener("resize", later);
              setTimeout(() => vv?.removeEventListener("resize", later), 1500);
            }}
            className={field}
            placeholder={isVisit ? "예: 영문 기업명 앞 글자, 부스 번호 5자리" : "예: 기업명, 부스 번호, 점심, 재방문"}
            aria-describedby="edit-find-note"
          />
        </label>
        {(planHits.length > 0 || exHits.length > 0) && (
          <ul className="m-0 -mt-2 list-none overflow-hidden rounded-2xl bg-white p-0 card-edge" aria-label="찾은 기업">
            {planHits.map((c) => (
              <li key={c.id + c.status} className="border-b border-line last:border-0">
                <button type="button" onClick={() => { pickTitle(c.name); setSug(false); }} className="press-flat flex min-h-[3.3rem] w-full flex-col items-start justify-center px-4 py-2 text-left">
                  <b className="text-[1rem]">{c.name}</b>
                  <span className="text-[0.86rem] text-muted">
                    <span className="font-bold text-navy">우리 목록</span> · {[c.hall && c.hall !== "미확인" ? c.hall : "", c.booth && c.booth !== "미확인" ? `부스 ${c.booth}` : ""].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            ))}
            {exHits.map((h) => (
              <li key={h.id + h.booth} className="border-b border-line last:border-0">
                <button type="button" onClick={() => pickHit(h)} className="press-flat flex min-h-[3.3rem] w-full flex-col items-start justify-center px-4 py-2 text-left">
                  <b className="text-[1rem]">{h.name}</b>
                  <span className="text-[0.86rem] text-muted">{[h.place, h.booth && `부스 ${h.booth}${h.more ? ` 외 ${h.more}개` : ""}`].filter(Boolean).join(" · ") || "장소 미공개"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p id="edit-find-note" className="m-0 -mt-2 text-[0.85rem] text-muted">
          {sug && ex && !planHits.length && !exHits.length && (isBoothQ || norm(q).length >= 2) ? "찾는 기업이 목록에 없어요. 이름을 그대로 적어 저장해도 돼요. " : ""}
          {ex
            ? `CES 2027 참가기업 ${ex.n.toLocaleString()}개사(${Number(ex.at.slice(5, 7))}/${Number(ex.at.slice(8, 10))} 기준)에서 2글자 이상 또는 부스 번호 3자리 이상으로 찾아요.`
            : ex === null
              ? "전체 참가기업 목록을 아직 받지 못했어요. 인터넷에 연결되면 저절로 받아요. 지금은 우리 목록에서만 찾아요."
              : ""}
        </p>

        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-2 font-bold">건물</legend>
          <div className="flex flex-wrap gap-2">
            {BUILDINGS.map((b) => (
              <button key={b} type="button" aria-pressed={building === b} onClick={() => { touched.current = true; setBuilding(b); }} className="chip min-h-[2.9rem] rounded-full px-4 font-bold">
                {b}
              </button>
            ))}
          </div>
          <input value={building} onChange={(e) => { touched.current = true; setBuilding(e.target.value); }} className={`${field} mt-2`} aria-label="건물·장소 직접 입력" placeholder="직접 입력 (예: LVCC North 2층)" />
        </fieldset>

        <label className="flex flex-col gap-1.5">
          <span className="font-bold">부스 번호</span>
          <input inputMode="numeric" value={booth} onChange={(e) => setBooth(e.target.value.replace(/[^\d]/g, "").slice(0, 6))} className={`${field} num`} placeholder="예: 62939 (없으면 비워 두기)" />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="font-bold">메모</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className={field} placeholder="예: 담당자 요청으로 30분 늦춤" />
        </label>
      </section>

      <Button big className="w-full" disabled={!valid || busy} onClick={() => save()}>
        {item ? `${team} 일정에 반영` : isVisit ? (arrive ? "추가하고 도착 알리기" : "방문 추가") : `${team} 일정에 추가`}
      </Button>
      {item && (
        <div className="grid grid-cols-2 gap-3">
          {item.edited ? (
            <Button tone="secondary" disabled={busy} onClick={() => window.confirm(item.edited?.from ? "원래 계획으로 되돌릴까요?" : "추가한 일정을 지울까요?") && save({ reset: true })}>
              {item.edited.from ? "계획대로 되돌리기" : "추가한 일정 지우기"}
            </Button>
          ) : (
            <span />
          )}
          {!item.cancelled && (!item.edited || item.edited.from) ? (
            <Button tone="secondary" className="text-alert" disabled={busy} onClick={() => window.confirm(`${me?.team}조 모두의 일정에서 '${item.title}'을(를) 취소할까요?`) && save({ deleted: true })}>
              이 일정 취소
            </Button>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}
