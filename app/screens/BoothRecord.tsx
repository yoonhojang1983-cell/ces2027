// The record screen of one booth visit. A check-in opens it, and the same screen opens again from the
// schedule, the floor plan and the "+기록" key, so nobody has to look for where a booth's records go.
import { useState } from "react";
import { CaptureRow, useRecords } from "../components/CaptureRow";
import { Icon } from "../components/Icon";
import { Button, Section, Sheet } from "../components/ui";
import type { Target } from "../lib/capture";
import { CHECK_KINDS, useChecks, useTeamArrival } from "../lib/checkins";
import { useNav, type Nav } from "../lib/nav";
import { boothOf, companyForItem } from "../lib/plan";
import { useApp } from "../lib/store";
import { hhmm, lvNow } from "../lib/time";
import type { Company, ScheduleItem } from "../lib/types";
import { MoreForm } from "./Record";
import { CaptureSheet, KIND } from "./Summary";

/** What the records of a schedule item belong to; the same everywhere, so every screen counts alike. */
export const targetOf = (s: ScheduleItem, c?: Company): Target => ({ companyId: c?.id, companyName: c?.name ?? s.title, scheduleId: s.id });

/** One company at one booth. A tour or a shared session (orientation, free viewing) shows many or none. */
const oneBooth = (s: ScheduleItem) => s.kind === "방문" || s.kind === "필수";

/** To the records of a visit. While a tour or a shared session runs the record tab opens instead, where
 *  the company on show is picked. */
export function openRecords(nav: Nav, s: ScheduleItem, going = true) {
  if (!oneBooth(s) && going) nav.record(undefined, s.id);
  else nav.open({ kind: "booth", id: s.id });
}

/** Under an item of the schedule: the way into its records, during the visit and after it. */
export function BoothRecordKey({ item, n, open }: { item: ScheduleItem; n: number; open: boolean }) {
  const nav = useNav();
  const what = oneBooth(item) ? "이 부스 기록" : "이 일정 기록";
  return (
    <button
      onClick={() => openRecords(nav, item, open)}
      aria-label={`${item.title} 기록 ${open ? "남기기" : "보기"}, ${n}건`}
      className={`press-flat flex min-h-[3.25rem] w-full items-center gap-2.5 rounded-2xl px-4 text-left font-bold ${open ? "btn-ember" : "bg-paper text-navy"}`}
    >
      <Icon name={open ? "camera" : "doc"} size={20} className="shrink-0" />
      <span className="min-w-0 flex-1">{open ? `${what} 남기기` : what}</span>
      <span className="num shrink-0 text-[0.95rem]">{n ? `${n}건` : open ? "" : "추가"}</span>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
        <path d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

export function BoothRecord({ id, onClose }: { id: string; onClose: () => void }) {
  const { seed, me, memberName } = useApp();
  const nav = useNav();
  const { checks, check } = useChecks();
  const arr = useTeamArrival(checks)(id);
  const item = seed?.schedule.find((s) => s.id === id);
  const company = seed && item ? companyForItem(seed, item) : undefined;
  const target: Target = item ? targetOf(item, company) : { scheduleId: id };
  const records = useRecords(target);
  const [more, setMore] = useState<"doc" | "video" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = records.find((r) => r.id === openId);
  if (!me) return null;
  if (!item)
    return (
      <Sheet title="부스 기록" onClose={onClose}>
        <p className="m-0">이 일정이 지금 목록에 없어요. 취소되었거나 아직 받지 못했어요. 닫고 [일정]에서 다시 열어 주세요.</p>
      </Sheet>
    );
  const booth = boothOf(item.place);
  const time = (ms: number) => <span className="num">{hhmm(lvNow(ms).minutes)}</span>;

  return (
    <>
      <Sheet title={target.companyName ?? item.title} onClose={onClose}>
        <section className="rounded-[24px] bg-white p-5 card-edge">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className={`m-0 text-[1.05rem] font-bold ${arr && !arr.left ? "text-ember" : "text-muted"}`}>
              {!arr ? (
                "아직 도착 전이에요"
              ) : arr.left ? (
                <>
                  방문 마침 · {time(arr.at)}–{time(arr.left)}
                </>
              ) : (
                <>
                  방문 중 · {time(arr.at)} 도착{arr.by !== me.id ? ` (${memberName(arr.by).split(" ")[0]}님이 알림)` : ""}
                </>
              )}
            </p>
            <p className="m-0 text-[0.95rem] text-muted">
              {booth ? (
                <>
                  부스 <b className="num text-ink">{booth}</b>
                </>
              ) : (
                item.place
              )}
            </p>
          </div>
          {/* Records can be added before the check-in and after "방문 끝" too: they stay with this booth. */}
          <CaptureRow big noCount target={target} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(["doc", "video"] as const).map((k) => (
              <Button key={k} tone={more === k ? "primary" : "secondary"} aria-expanded={more === k} onClick={() => setMore(more === k ? null : k)}>
                <Icon name={k} size={20} /> {KIND[k]}
              </Button>
            ))}
          </div>
          {more && <MoreForm key={more} kind={more} target={target} member={me.id} onDone={() => setMore(null)} />}
          <button onClick={() => nav.record()} className="-mb-2 mt-2 min-h-[2.75rem] w-full rounded-xl font-bold text-navy underline underline-offset-4">
            다른 기업 기록하기
          </button>
        </section>

        {/* Arriving is for today only; an older visit still open can be closed. */}
        {CHECK_KINDS.has(item.kind) && !arr?.left && (arr || item.date === lvNow().date) && (
          <Button big tone={arr ? "primary" : "ember"} className="w-full" onClick={() => void check(item, arr ? "leave" : "arrive").then(() => arr && onClose())}>
            {arr ? "방문 끝" : "도착 체크인"}
          </Button>
        )}

        <Section title={`${oneBooth(item) ? "이 부스" : "이 일정"} 기록 ${records.length}건`}>
          {records.length === 0 ? (
            <p className="m-0 text-muted">위 단추로 남기면 여기에 바로 쌓여요.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {records.map((r) => (
                <li key={r.id} className="border-t border-line first:border-0">
                  <button onClick={() => setOpenId(r.id)} className="flex w-full items-center gap-3 rounded-2xl py-2 text-left active:bg-paper" aria-label={`${KIND[r.kind]} 기록 자세히 보기`}>
                    {r.thumb ? (
                      <img src={r.thumb} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                    ) : (
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-paper text-[0.8rem] font-bold">{KIND[r.kind]}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 block font-semibold">{r.memo || r.fileName || r.url || KIND[r.kind]}</span>
                      <span className="block text-[0.88rem] text-muted">
                        {KIND[r.kind]} · {time(r.createdAt)} · {r.state === "sent" ? "보냄" : "보낼 기록"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 mt-2 text-[0.88rem] text-muted">이 기기에서 남긴 기록이에요. 조원 기록까지는 저녁 회의 브리핑에서 함께 봐요.</p>
        </Section>

        <div className="grid grid-cols-2 gap-2">
          {company && (
            <Button tone="secondary" onClick={() => nav.open({ kind: "company", id: company.id })}>
              기업 정보
            </Button>
          )}
          {booth && (
            <Button tone="secondary" onClick={() => nav.showOnMap(booth)}>
              평면도
            </Button>
          )}
        </div>
      </Sheet>
      {opened && <CaptureSheet c={opened} onClose={() => setOpenId(null)} />}
    </>
  );
}
