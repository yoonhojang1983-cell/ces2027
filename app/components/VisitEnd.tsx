// The end of a visit. With a memo or a voice record already there, one tap ends it. Without any words, the
// booth's photos would be hard to place in the evening, so one line is asked for first; it can be skipped.
import { useState } from "react";
import { keepDraft, openSheet, quickSave, readDraft, setCapture, type SheetState, type Target } from "../lib/capture";
import { belongsTo, db, type Capture } from "../lib/db";
import { tidyMemo } from "../lib/memo";
import { RECORD_ITEMS, useRecords } from "./CaptureRow";
import { Icon } from "./Icon";
import { MemoField } from "./MemoField";
import { Button } from "./ui";

/** Does this booth already have something in words: a memo, a recording or a caption? */
export const hasWords = (records: Pick<Capture, "kind" | "memo">[]) => records.some((r) => r.kind === "memo" || r.kind === "audio" || !!r.memo?.trim());

/** Ends the visit, or asks for the closing line first. `end` is the check-out itself. */
export async function endVisit(target: Target, end: () => unknown) {
  const records = await db.captures.filter((c) => belongsTo(c, target)).toArray().catch(() => [] as Capture[]);
  setCapture({ burst: null }); // the check-out has its own line with an undo
  // A memo begun but not saved would be forgotten: it is shown once more.
  if (hasWords(records) && !tidyMemo(readDraft(target))) return void end();
  openSheet("finish", target, { after: () => void end() });
}

export function FinishSheet({ sheet, member }: { sheet: SheetState; member: string }) {
  const records = useRecords(sheet.target);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const memo = tidyMemo(sheet.text);
  const tally = RECORD_ITEMS.map((it) => ({ ...it, n: records.filter((r) => r.kind === it.kind).length })).filter((x) => x.n);

  async function finish() {
    if (busy) return;
    setBusy(true);
    try {
      if (memo) {
        await quickSave(member, "memo", sheet.target, { memo }, true);
        keepDraft(sheet.target, "");
      }
      setCapture({ sheet: null });
      sheet.after?.();
    } catch {
      setError("저장하지 못했어요. 다시 눌러 주세요.");
      setBusy(false);
    }
  }
  return (
    <>
      <p className="m-0 text-[1.05rem] font-bold">{tally.length ? `이 휴대폰에 남긴 기록: ${tally.map((x) => `${x.label} ${x.n}`).join(" · ")}` : "이 휴대폰에는 아직 남긴 기록이 없어요."}</p>
      <p className="m-0 text-muted">기억이 생생할 때 한 줄만 남겨 두면 저녁 회의와 일지 정리가 쉬워져요. 다른 조원이 적었다면 그대로 끝내도 돼요.</p>
      <MemoField sheet={sheet} rows={4} />
      {error && (
        <p className="m-0 font-bold text-alert" role="alert">
          {error}
        </p>
      )}
      <Button big className="w-full" disabled={busy} onClick={() => void finish()}>
        {memo ? "메모 저장하고 방문 끝" : "그대로 방문 끝"}
      </Button>
      {!memo && (
        <Button tone="secondary" className="w-full" disabled={busy} onClick={() => openSheet("audio", sheet.target, { after: sheet.after })}>
          <Icon name="mic" size={20} /> 음성으로 남기고 방문 끝
        </Button>
      )}
    </>
  );
}
