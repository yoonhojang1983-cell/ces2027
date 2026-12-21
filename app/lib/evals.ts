// Field re-scores agreed at the daily meeting: one per team and company, the 5 factors of the pre-trip rubric.
import { toast } from "../components/ui";
import { db, getKv, setKv } from "./db";
import { haptic } from "./haptic";
import { useLiveQuery } from "./live";
import { useApp } from "./store";
import { kick, uid } from "./sync";
import type { EvalRow } from "./types";

export const FACTORS = [
  { name: "기술성", hint: "비교우위, 완성도·실증 실적, 우리 현장 활용성" },
  { name: "권리성", hint: "특허·표준·인증, 독자 엔진. 확인이 안 되면 3점" },
  { name: "시장성", hint: "시장 규모·성장성, 물·에너지 인프라 시장 점유 가능성" },
  { name: "사업성", hint: "도입 비용 대비 효과, 상용화 단계, 수익모델 연결" },
  { name: "전략 정합도", hint: "VISION 2030 과제, AI Labs·AI 홍보혁신 연계" },
] as const;
export const NOTE_MAX = 500; // the relay keeps this much

/** 제33조 등급: S ≥ 85, A 75–84, B 65–74, C < 65. */
export function gradeOf(total: number) {
  return total >= 85 ? "S" : total >= 75 ? "A" : total >= 65 ? "B" : "C";
}
export const totalOf = (f: number[]) => f.reduce((a, b) => a + b, 0) * 4;
export const evalKey = (team: string, company: string) => `${team}:${company}`;

type Local = Record<string, EvalRow>;

/**
 * Which copy to show for one team and company. Saves are told apart by their id (rev), never by
 * comparing this phone's clock with the relay's.
 */
export function pickEval(relay: EvalRow | undefined, local: EvalRow | undefined): EvalRow | undefined {
  if (!local || (relay && relay.rev === local.rev)) return relay;
  if (local.refused) return relay; // the agreed score stays; the sheet offers the refused draft again
  return { ...local, pending: !local.sent };
}

/** Drop local copies the relay has settled. `asked` is when this news request started, on this phone's clock. */
export function settledEvals<T extends { team: string; company: string; rev?: string; sent?: boolean; sentAt?: number }>(local: Record<string, T>, relay: T[], asked: number) {
  const rows = new Map(relay.map((e) => [evalKey(e.team, e.company), e]));
  const keep: Record<string, T> = {};
  for (const [k, e] of Object.entries(local)) {
    const r = rows.get(k);
    if (r && r.rev === e.rev) continue; // the relay holds this very save
    // Sent before this request, yet the relay shows another save: a later save replaced it.
    if (e.sent && e.sentAt !== undefined && e.sentAt < asked) continue;
    keep[k] = e;
  }
  return keep;
}

/** The agreed scores: the relay's rows, with this phone's saves it has not shown yet laid over them. */
export function useEvals() {
  const { news } = useApp();
  const local = useLiveQuery(() => getKv<Local>("evalsLocal", {}), []) ?? {};
  const relay = new Map<string, EvalRow>();
  for (const e of news?.evals ?? []) relay.set(evalKey(e.team, e.company), e);
  const evals = new Map(relay);
  for (const [k, e] of Object.entries(local)) {
    const shown = pickEval(evals.get(k), e);
    if (shown) evals.set(k, shown);
  }
  return { evals, local, relay };
}

/** `base` is the id of the relay's score this one was made from: a save from an older score is refused. */
export async function saveEval(e: Omit<EvalRow, "total" | "at" | "rev" | "pending" | "sent" | "sentAt" | "refused">, base: string | undefined) {
  const rev = uid();
  const row: EvalRow = { ...e, note: e.note.slice(0, NOTE_MAX), total: totalOf(e.f), at: Date.now(), rev };
  const k = evalKey(e.team, e.company);
  // The local copy and its request are written together; only the newest save of a company is sent,
  // so an older one retried later cannot overwrite it.
  await db.transaction("rw", db.kv, db.outbox, async () => {
    const local = await getKv<Local>("evalsLocal", {});
    await setKv("evalsLocal", { ...local, [k]: row });
    const older = await db.outbox.filter((o) => o.action === "eval.save" && o.payload.team === e.team && o.payload.company === e.company).primaryKeys();
    await db.outbox.bulkDelete(older);
    await db.outbox.add({ key: rev, action: "eval.save", payload: { team: e.team, company: e.company, name: e.name, date: e.date, f: e.f, note: row.note, base }, label: `${e.name ?? e.company} 재평가`, createdAt: Date.now(), tries: 0 });
  });
  kick();
  haptic("success");
  toast(`${e.name ?? "기업"} 현장 점수 ${row.total}점(${gradeOf(row.total)}등급)을 저장했어요.`);
  return row;
}
