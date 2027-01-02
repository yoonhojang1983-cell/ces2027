// The six records of a booth visit, the same six on every screen. Photo and card open the camera at once,
// document the file list; voice, video and memo open a sheet; the line below
// takes what the phone's own camera and recorder made. A badge counts what this booth already has.
// The company and schedule item are already known, so nothing is asked twice. The inputs and the sheet
// live in CaptureHost, so this row can disappear (visit ended) without losing what is being recorded.
import { openSheet, pick, useCapture, type Target } from "../lib/capture";
import { belongsTo, db, type Capture, type CaptureKind } from "../lib/db";
import { useLiveQuery } from "../lib/live";
import { Icon } from "./Icon";

export const RECORD_ITEMS: { kind: CaptureKind; label: string; icon: string }[] = [
  { kind: "photo", label: "사진", icon: "camera" },
  { kind: "audio", label: "음성", icon: "mic" },
  { kind: "memo", label: "메모", icon: "memo" },
  { kind: "video", label: "영상", icon: "video" },
  { kind: "card", label: "명함", icon: "card" },
  { kind: "doc", label: "문서", icon: "doc" },
];

/** The records this phone holds for the target, newest first. */
export function useRecords(t: Target): Capture[] {
  return useLiveQuery(() => db.captures.orderBy("createdAt").reverse().filter((c) => belongsTo(c, t)).toArray(), [t.scheduleId, t.companyId]) ?? [];
}

/** A count for any target from one read of the stored records (for lists with many rows). */
export function useRecordCounter() {
  const all = useLiveQuery(() => db.captures.toArray().then((r) => r.map(({ scheduleId, companyId, deletedAt }) => ({ scheduleId, companyId, deletedAt }))), []) ?? [];
  return (t: Target) => all.filter((c) => belongsTo(c, t)).length;
}

/** onList: opens the list of these records (the count becomes a link). noCount: the screen lists them itself. */
export function CaptureRow({ target, big, onList, noCount }: { target: Target; big?: boolean; onList?: () => void; noCount?: boolean }) {
  const { busy } = useCapture();
  const records = useRecords(target);
  const known = !!(target.scheduleId || target.companyId);
  const count = known ? records.length : 0;
  const have = (k: CaptureKind) => (known ? records.filter((r) => r.kind === k).length : 0);
  const tap = (k: CaptureKind) => {
    if (k === "photo" || k === "card") pick(k, target, "camera");
    else if (k === "doc") pick("doc", target, "album");
    else openSheet(k as "memo" | "audio" | "video", target);
  };
  const who = target.companyName ? `${target.companyName} · ` : "";
  const text = "min-h-[2.75rem] whitespace-nowrap rounded-xl px-1 font-bold text-navy disabled:opacity-50";

  return (
    <div>
      <div className={`grid grid-cols-3 ${big ? "gap-2" : "gap-1.5"}`}>
        {RECORD_ITEMS.map((it) => {
          const n = have(it.kind);
          return (
            <button
              key={it.kind}
              onClick={() => tap(it.kind)}
              disabled={busy}
              aria-label={`${who}${it.label} 남기기${n ? `, 지금 ${n}건` : ""}`}
              className={
                big
                  ? "relative flex min-h-[4.6rem] flex-col items-center justify-center gap-1 rounded-2xl bg-paper font-bold text-navy ring-1 ring-inset ring-navy/10 disabled:opacity-50"
                  : "press-flat inline-flex h-11 items-center justify-center gap-1 rounded-full bg-white text-[0.86rem] font-bold text-navy ring-1 ring-inset ring-navy/15 disabled:opacity-50"
              }
            >
              <Icon name={it.icon} size={big ? 24 : 15} />
              <span className={`whitespace-nowrap ${big ? "text-[0.92rem] tracking-tight text-ink" : ""}`}>{it.label}</span>
              {n > 0 && <span className={`num flex items-center justify-center rounded-full bg-navy font-semibold text-white ${big ? "absolute right-1.5 top-1.5 h-6 min-w-6 px-1.5 text-[0.8rem]" : "h-5 min-w-5 px-1 text-[0.74rem]"}`}>{n}</span>}
            </button>
          );
        })}
      </div>
      <div className={`flex flex-wrap items-center justify-between gap-x-2 ${big ? "mt-1" : "mt-0.5"} text-[0.88rem] text-muted`}>
        {busy ? (
          <span className="flex min-h-[2.75rem] items-center">저장하는 중…</span>
        ) : onList && count ? (
          <button onClick={onList} className={`${text} underline underline-offset-4`}>
            남긴 기록 <span className="num">{count}</span>건 보기
          </button>
        ) : (
          !noCount && <span className="flex min-h-[2.75rem] items-center">{count ? `이 기기에 ${count}건 남겼어요` : ""}</span>
        )}
        <span className="flex flex-1 shrink-0 justify-end gap-x-2">
          <button onClick={() => pick("photo", target, "album")} disabled={busy} className={text}>
            앨범 사진·영상
          </button>
          <button onClick={() => pick("audio", target, "album")} disabled={busy} className={text}>
            녹음 파일
          </button>
          <button onClick={() => pick("card", target, "album")} disabled={busy} className={text}>
            앨범 명함
          </button>
        </span>
      </div>
    </div>
  );
}
