// The four records of a booth visit. Photo and card open the camera at once; memo and Tiro open a sheet.
// The company and schedule item are already known, so nothing is asked twice. The inputs and the sheet
// live in CaptureHost, so this row can disappear (visit ended) without losing what is being recorded.
import { openSheet, pick, useCapture, type Target } from "../lib/capture";
import { belongsTo, db, type Capture, type CaptureKind } from "../lib/db";
import { useLiveQuery } from "../lib/live";
import { Icon } from "./Icon";

const ITEMS: { kind: CaptureKind; label: string; icon: string }[] = [
  { kind: "photo", label: "사진", icon: "camera" },
  { kind: "memo", label: "메모", icon: "memo" },
  { kind: "card", label: "명함", icon: "card" },
  { kind: "tiro", label: "녹음 링크", icon: "mic" },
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
  const count = useRecords(target).length;
  const tap = (k: CaptureKind) => (k === "photo" || k === "card" ? pick(k, target, "camera") : openSheet(k as "memo" | "tiro", target));
  const who = target.companyName ? `${target.companyName} · ` : "";
  const counted = !noCount && !!(target.scheduleId || target.companyId);

  return (
    <div>
      <div className={`grid grid-cols-4 ${big ? "gap-2" : "gap-1.5"}`}>
        {ITEMS.map((it) => (
          <button
            key={it.kind}
            onClick={() => tap(it.kind)}
            disabled={busy}
            aria-label={`${who}${it.label} 남기기`}
            className={
              big
                ? "flex min-h-[4.6rem] flex-col items-center justify-center gap-1 rounded-2xl bg-paper font-bold text-navy ring-1 ring-inset ring-navy/10 disabled:opacity-50"
                : "press-flat inline-flex h-11 items-center justify-center gap-1 rounded-full bg-white text-[0.86rem] font-bold text-navy ring-1 ring-inset ring-navy/15 disabled:opacity-50"
            }
          >
            <Icon name={it.icon} size={big ? 24 : 15} />
            <span className={`whitespace-nowrap ${big ? "text-[0.92rem] tracking-tight text-ink" : ""}`}>{it.label}</span>
          </button>
        ))}
      </div>
      <div className={`flex flex-wrap items-center justify-between gap-x-2 ${big ? "mt-2" : "mt-1.5"} text-[0.88rem] text-muted`}>
        {!busy && onList && count ? (
          <button onClick={onList} className="min-h-[2.75rem] rounded-xl font-bold text-navy underline underline-offset-4">
            남긴 기록 <span className="num">{count}</span>건 보기
          </button>
        ) : (
          <span>{busy ? "저장하는 중…" : counted && count ? `이 기기에 남긴 ${target.scheduleId ? "방문" : "기업"} 기록 ${count}건` : "사진·명함은 누르면 바로 카메라가 열려요"}</span>
        )}
        <span className="flex shrink-0">
          <button onClick={() => pick("photo", target, "album")} disabled={busy} className="min-h-[2.75rem] rounded-xl px-2 font-bold text-navy disabled:opacity-50">
            앨범 사진
          </button>
          <button onClick={() => pick("card", target, "album")} disabled={busy} className="min-h-[2.75rem] rounded-xl px-2 font-bold text-navy disabled:opacity-50">
            앨범 명함
          </button>
        </span>
      </div>
    </div>
  );
}
