// The end of a visit: what the phone's own camera and recorder made at the booth is taken in right here, while
// it is the newest thing in the album. A web app cannot look into the album by itself, so it asks each time.
// A teammate's "방문 끝" ends the visit for the whole team: the others get the same question as a card on Home.
import { useState } from "react";
import { keepDraft, openSheet, pick, quickSave, setCapture, useCapture, type SheetState, type Target } from "../lib/capture";
import type { Capture } from "../lib/db";
import { isIOS } from "../lib/files";
import { tidyMemo } from "../lib/memo";
import { RECORD_ITEMS, useRecords } from "./CaptureRow";
import { Icon } from "./Icon";
import { MemoField } from "./MemoField";
import { Button, clearToast } from "./ui";

/** Does this booth already have something in words: a memo, a recording or a caption? */
export const hasWords = (records: Pick<Capture, "kind" | "memo">[]) => records.some((r) => r.kind === "memo" || r.kind === "audio" || !!r.memo?.trim());

/** Opens the closing sheet; `end` is the check-out itself. */
export function endVisit(target: Target, end: () => unknown) {
  clearToast(); // "도착을 기록했어요" would lie over the buttons
  setCapture({ burst: null }); // the check-out has its own line with an undo
  openSheet("finish", target, {
    after: () => {
      markAsked(target.scheduleId);
      void end();
    },
  });
}

// When this phone was last asked about a visit. Kept in memory as well: a full storage must not stop a visit from
// ending. Real clock, as the check-ins are. A visit ended again after an undo is asked about again.
const askedKey = "uploadAsked";
const askedNow = new Map<string, number>();
function askedAt(id: string): number {
  let kept = 0;
  try {
    kept = Number(JSON.parse(localStorage.getItem(askedKey) || "{}")[id]) || 0;
  } catch {
    /* unreadable: the memory counts */
  }
  return Math.max(kept, askedNow.get(id) ?? 0);
}
export function markAsked(id?: string, at = Date.now()) {
  if (!id) return;
  askedNow.set(id, at);
  try {
    localStorage.setItem(askedKey, JSON.stringify({ ...JSON.parse(localStorage.getItem(askedKey) || "{}"), [id]: at }));
  } catch {
    /* see above */
  }
}

/** The latest booth visit the team finished in the last two hours and this phone was not asked about. */
export function visitToAsk<T extends { id: string; kind: string }>(items: T[], arrival: (id: string) => { left?: number } | undefined, now: number): T | undefined {
  const left = (s: T) => arrival(s.id)?.left ?? 0;
  return items
    .filter((s) => (s.kind === "방문" || s.kind === "필수") && left(s) && now - left(s) < 2 * 3600_000 && askedAt(s.id) + 60_000 < left(s))
    .sort((a, b) => left(b) - left(a))[0];
}

function UploadButtons({ target }: { target: Target }) {
  const { busy } = useCapture();
  const look = "btn-ember flex min-h-[3.6rem] items-center justify-center gap-2 rounded-2xl px-2 font-bold disabled:opacity-50";
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <button disabled={busy} onClick={() => pick("photo", target, "album")} className={look}>
          <Icon name="camera" size={20} /> 사진·영상
        </button>
        <button disabled={busy} onClick={() => pick("audio", target, "album")} className={look}>
          <Icon name="mic" size={20} /> 녹음
        </button>
      </div>
      {isIOS() && <p className="m-0 text-[0.92rem] text-muted">'음성 메모' 녹음은 먼저 [공유] → ['파일'에 저장]을 해 주세요.</p>}
    </>
  );
}
const tallyOf = (records: Capture[]) => RECORD_ITEMS.map((it) => ({ ...it, n: records.filter((r) => r.kind === it.kind).length })).filter((x) => x.n).map((x) => `${x.label} ${x.n}`).join(" · ");

/** On Home after a visit somebody else of the team ended. */
export function AfterVisit({ target, onDone }: { target: Target; onDone: () => void }) {
  const { busy } = useCapture();
  const records = useRecords(target);
  const tally = tallyOf(records);
  return (
    <section className="flex flex-col gap-3 rounded-[22px] bg-white p-5 card-edge" aria-label="방금 마친 방문의 파일 올리기">
      <div>
        <p className="m-0 text-[1.1rem] font-bold">{target.companyName}에서 찍은 것을 올려 주세요</p>
        <p className="m-0 mt-1 text-[0.95rem] text-muted" role="status">{busy ? "담는 중이에요…" : tally ? `이 휴대폰에서 담은 기록: ${tally}` : "휴대폰 기본앱으로 찍고 녹음한 것을 골라요. 고르면 바로 전송해요."}</p>
      </div>
      <UploadButtons target={target} />
      <button onClick={onDone} disabled={busy} className="min-h-11 rounded-xl font-bold text-navy disabled:opacity-50">
        {records.length ? "다 올렸어요" : "올릴 것이 없어요"}
      </button>
    </section>
  );
}

export function FinishSheet({ sheet, member }: { sheet: SheetState; member: string }) {
  const records = useRecords(sheet.target);
  const { busy: storing } = useCapture(); // picked files are being kept: the visit ends after them
  const [saving, setBusy] = useState(false);
  const busy = saving || storing;
  const [error, setError] = useState("");
  const memo = tidyMemo(sheet.text);
  const tally = tallyOf(records);

  async function finish() {
    if (busy) return;
    setBusy(true);
    try {
      if (memo) {
        await quickSave(member, "memo", sheet.target, { memo }, true);
        keepDraft(sheet.target, "");
      }
      setCapture({ sheet: null, burst: null });
      sheet.after?.();
    } catch {
      setError("저장하지 못했어요. 다시 눌러 주세요.");
      setBusy(false);
    }
  }
  return (
    <>
      <div>
        <p className="m-0 text-[1.1rem] font-bold">이 부스에서 찍은 것을 올려 주세요</p>
        <p className="m-0 mt-1 text-muted" role="status">
          {storing ? "담는 중이에요…" : tally ? `담은 기록: ${tally}` : "휴대폰 기본앱으로 찍고 녹음한 것을 골라요. 고르면 바로 전송해요."}
        </p>
      </div>
      <UploadButtons target={sheet.target} />
      <p className="m-0 mt-1 font-bold">
        한 줄 메모 <span className="font-medium text-muted">(선택)</span>
      </p>
      <MemoField sheet={sheet} rows={3} />
      {error && (
        <p className="m-0 font-bold text-alert" role="alert">
          {error}
        </p>
      )}
      <Button big className="w-full" disabled={busy} onClick={() => void finish()}>
        {memo ? "메모 저장하고 방문 끝" : "방문 끝"}
      </Button>
      {!memo && !hasWords(records) && (
        <Button tone="secondary" className="w-full" disabled={busy} onClick={() => openSheet("audio", sheet.target, { after: sheet.after })}>
          <Icon name="mic" size={20} /> 음성으로 남기고 방문 끝
        </Button>
      )}
    </>
  );
}
