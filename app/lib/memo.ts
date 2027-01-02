import type { ScheduleItem } from "./types";

/** Points the daily log and the trip report ask for; a tap starts a line with the heading. */
export const MEMO_HEADS = ["핵심 기술", "수치·사양", "가격·조건", "당사 적용", "협력 제안", "후속 연락", "전시 참고"];

/** Adds "가격·조건: " on its own line; a heading already there is not written twice. */
export function addHead(text: string, head: string) {
  if (text.split("\n").some((l) => l.startsWith(`${head}:`))) return text;
  const t = text.replace(/\s+$/, "");
  return `${t}${t ? "\n" : ""}${head}: `;
}

/** A heading nobody wrote anything after is not a memo. */
export const tidyMemo = (text: string) =>
  text
    .split("\n")
    .filter((l) => !MEMO_HEADS.some((h) => l.trim() === `${h}:`))
    .join("\n")
    .trim();

/** The note of a visit is a memo for the people going there (a time moved at the company's request).
 *  Other items carry travel directions in the same field; those have their own place on screen. */
export const memoOf = (s: Pick<ScheduleItem, "kind" | "note">) => (s.kind === "방문" || s.kind === "필수" ? s.note?.trim() || undefined : undefined);
