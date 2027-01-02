// The evening's papers (daily log, trip report): what the relay says about them, in one sentence, and saving a file.
import { TRIP_START } from "./time";

export interface Paper {
  name: string;
  version: number;
  type: "pdf" | "hwpx";
}
export interface Papers {
  close?: { at: number; by: string; tiro?: string; note?: string };
  state?: { state: "writing" | "done" | "failed"; at: number; note?: string };
  files: Paper[];
}
export type PaperStep = "open" | "asked" | "writing" | "done" | "failed";

const STUCK = 150 * 60_000; // the PC gives a run two hours, then the next check takes over
const LATE = 90 * 60_000; // asked this long ago and nothing has started: the admin's PC is probably off

export function papersView(what: string, p: Papers | null, now: number): { step: PaperStep; line: string } {
  const doc = what === "report" ? "결과보고서" : "일지";
  if (p?.state?.state === "writing" && now - p.state.at > STUCK) return { step: "failed", line: `${doc}를 쓰는 데 평소보다 오래 걸려요. 관리자 노트북의 클로드를 확인해 주세요.` };
  if (p?.state?.state === "writing") return { step: "writing", line: `클로드가 ${doc}를 쓰고 있어요. 끝나면 여기에 파일이 나와요.` };
  if (p?.state?.state === "failed") return { step: "failed", line: `${doc}를 끝내지 못했어요. 관리자 노트북의 클로드를 확인해 주세요.` };
  if (p?.state?.state === "done") return { step: "done", line: `${doc}가 완성됐어요. 내용을 확인해 주세요.` };
  // The scheduled check runs on the trip days only.
  if (p?.close && now < TRIP_START) return { step: "asked", line: `연습으로 ${doc}를 맡겼어요. 출장 전에는 관리자가 클로드에 "일지 작성해"라고 말하면 써요.` };
  if (p?.close) return { step: "asked", line: now - p.close.at > LATE ? `${doc}를 맡겼지만 아직 시작하지 않았어요. 관리자 노트북이 켜져 있는지 확인해 주세요. 급하면 노트북의 클로드에 "일지 작성해"라고 말해도 돼요.` : `${doc}를 맡겼어요. 클로드가 30분마다 확인하고 쓰기 시작해요.` };
  // Written on request in words, without the button: the files are there all the same.
  if (p?.files.length) return { step: "done", line: `${doc}가 완성됐어요. 내용을 확인해 주세요.` };
  return { step: "open", line: what === "report" ? "마지막 날 일지가 끝나면 결과보고서(안)도 이어서 만들어요." : "회의가 끝나면 '정리 완료'를 눌러요. 클로드가 기록·합의 점수·회의 녹음을 모아 일지를 써요." };
}

const MIME = { pdf: "application/pdf", hwpx: "application/hwp+zip" };

export function saveFile(file: Pick<Paper, "name" | "type">, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: MIME[file.type] }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
