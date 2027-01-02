import { useEffect, useMemo, useState } from "react";
import { Button, Empty, Pill, Section, Sheet, toast } from "../components/ui";
import { db, type Capture } from "../lib/db";
import { useBackClose } from "../lib/back";
import { useLiveQuery } from "../lib/live";
import { useNav } from "../lib/nav";
import { allCompanies, focusDate } from "../lib/plan";
import { lvNow } from "../lib/time";
import { useApp } from "../lib/store";
import { WifiSend } from "../components/WifiSend";
import { isIOS, onMobileData, wifiSaid } from "../lib/files";
import { PaperShelf } from "./DayPapers";
import { editCapture, flush, trashCaptures } from "../lib/sync";

export const KIND: Record<Capture["kind"], string> = { photo: "사진", doc: "문서", card: "명함", memo: "메모", video: "영상", audio: "음성", tiro: "회의 녹음", receipt: "영수증" };
const WEEK = 7 * 864e5;

export function sendSentence(waiting: number, sent: number, online: boolean, originals: number) {
  if (!online) return waiting ? `인터넷 없음 · ${waiting}건은 연결되면 보낼게요` : "인터넷 없음 · 기록은 휴대폰에 먼저 저장돼요";
  if (waiting === 0) {
    if (sent === 0) return "아직 보낸 기록이 없어요";
    if (!originals) return "모두 보냈어요";
    if (isIOS() && !wifiSaid()) return `큰 파일 ${originals}건은 Wi-Fi에서 [큰 파일 보내기]를 눌러 주세요`;
    return onMobileData() ? `모두 보냈어요. 큰 파일 ${originals}건은 Wi-Fi에서 보낼게요` : `큰 파일 ${originals}건을 보내는 중이에요`;
  }
  // "waiting" also counts check-ins and confirmations, so this line does not call them all records.
  return sent ? `${sent}건 보냄 · ${waiting}건 보내는 중이에요` : `${waiting}건 보내는 중이에요`;
}

export function Summary() {
  const { sync, online, seed } = useApp();
  const nav = useNav();
  const clock = lvNow();
  const briefDate = seed ? focusDate(seed, clock.date, clock.year).date : "1/6";
  const [sending, setSending] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const all = useLiveQuery(() => db.captures.orderBy("createdAt").reverse().toArray(), []) ?? [];
  const live = all.filter((c) => !c.deletedAt);
  const trash = all.filter((c) => c.deletedAt && Date.now() - c.deletedAt < WEEK);
  const open = live.find((c) => c.id === openId);

  async function remove(c: Capture) {
    await trashCaptures([c.id]);
    toast("휴지통으로 옮겼어요. 7일 안에 되살릴 수 있어요.", () => void trashCaptures([c.id], false));
  }

  async function sendNow() {
    setSending(true);
    await flush();
    setSending(false);
    const left = (await db.outbox.count()) + (await db.captures.filter((c) => !c.deletedAt && c.state !== "sent").count());
    toast(left === 0 ? "모두 보냈어요." : `${left}건은 아직 못 보냈어요. 잠시 뒤 저절로 다시 보내요.`);
  }

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
      <Section title="보내기">
        <p className="m-0 mb-3 text-[1.1rem] font-bold">{sendSentence(sync.waiting, sync.sent, online, sync.originals)}</p>
        <Button tone="secondary" disabled={!online || sync.waiting === 0 || sending} onClick={sendNow}>
          {sending ? "보내는 중…" : "지금 보내기"}
        </Button>
        <div className="mt-2 empty:hidden">
          <WifiSend />
        </div>
      </Section>

      <Section title="회의 브리핑">
        <p className="m-0 mb-3 text-muted">두 조가 남긴 기록을 날짜별·기업별 장표로 볼 수 있어요.</p>
        <Button tone="secondary" onClick={() => nav.open({ kind: "brief", date: briefDate })}>
          브리핑 열기
        </Button>
      </Section>

      <PaperShelf />

      <Section title={`내 기록 ${live.length}건`}>
        {live.length === 0 ? (
          <Empty text="아직 기록이 없어요." action={<Button onClick={() => nav.record()}>첫 기록 남기기</Button>} />
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {live.map((c) => (
              <li key={c.id} className="flex items-center gap-2 border-b border-line py-2 last:border-0">
                <button onClick={() => setOpenId(c.id)} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 text-left active:bg-paper" aria-label={`${KIND[c.kind]} 기록 자세히 보기`}>
                  {c.thumb ? (
                    <img src={c.thumb} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-paper text-[0.85rem] font-bold">{KIND[c.kind]}</span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate font-bold ${c.companyName ? "" : "text-alert"}`}>{c.companyName ?? "기업 미정 · 눌러서 정하기"}</span>
                    <span className="block truncate text-[0.9rem] text-muted">
                      {KIND[c.kind]} · {new Date(c.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} {c.memo ? `· ${c.memo}` : ""}
                    </span>
                    <span className="mt-1 inline-block">
                      {c.state === "sent" ? <Pill tone="ok">보냄</Pill> : c.state === "failed" ? <Pill tone="alert">다시 보낼게요</Pill> : <Pill>보낼 기록</Pill>}
                    </span>
                  </span>
                </button>
                <button onClick={() => remove(c)} className="min-h-[3rem] shrink-0 rounded-xl px-3 font-bold text-muted">
                  지우기
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {trash.length > 0 && (
        <Section title={`휴지통 ${trash.length}건(7일 보관)`}>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {trash.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3">
                <span className="truncate">
                  {KIND[c.kind]} · {c.companyName ?? "기업 미정"}
                </span>
                <Button tone="secondary" onClick={() => void trashCaptures([c.id], false)}>
                  되살리기
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {open && <CaptureSheet c={open} onClose={() => setOpenId(null)} />}
    </div>
  );
}

export function CaptureSheet({ c, onClose }: { c: Capture; onClose: () => void }) {
  useBackClose(true, onClose);
  const { seed } = useApp();
  const companies = useMemo(() => (seed ? allCompanies(seed).sort((a, b) => a.name.localeCompare(b.name)) : []), [seed]);
  const [companyId, setCompanyId] = useState(c.companyId ?? "");
  const [memo, setMemo] = useState(c.memo ?? "");
  const media = c.blob?.type.match(/^(image|audio|video)\//)?.[1];
  const src = useMemo(() => (c.blob && media ? URL.createObjectURL(c.blob) : ""), [c.blob, media]);
  useEffect(() => () => (src ? URL.revokeObjectURL(src) : undefined), [src]);
  const changed = companyId !== (c.companyId ?? "") || memo !== (c.memo ?? "");

  async function save() {
    const co = companies.find((x) => x.id === companyId);
    await editCapture(c, { companyId: co?.id, companyName: co?.name, memo: memo.trim() || undefined });
    toast(c.state === "sent" ? "고쳤어요. 바뀐 내용도 보낼게요." : "고쳤어요.");
    onClose();
  }

  return (
    <Sheet title={`${KIND[c.kind]} 기록`} onClose={onClose}>
      {media === "image" && <img src={src} alt="기록한 사진" className="max-h-[50vh] w-full rounded-2xl bg-white object-contain" />}
      {media === "video" && <video src={src} controls playsInline className="max-h-[50vh] w-full rounded-2xl bg-night" />}
      {media === "audio" && <audio src={src} controls className="w-full" />}
      {c.url && (
        <Section title="링크">
          <a href={c.url} target="_blank" rel="noopener noreferrer" className="break-all font-bold text-navy">
            {c.url}
          </a>
        </Section>
      )}
      {c.fileName && media !== "image" && <Section title="파일">{c.fileName}</Section>}
      <Section title="어느 기업 기록인가요?">
        <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="min-h-[3.1rem] w-full rounded-2xl bg-white card-edge px-3 text-base">
          <option value="">나중에 정할게요</option>
          {companies.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} {x.booth ? `· ${x.booth}` : ""}
            </option>
          ))}
        </select>
      </Section>
      <Section title="메모">
        <textarea value={memo} onChange={(e) => setMemo(e.target.value)} rows={5} className="w-full rounded-2xl border border-line p-3 text-base" />
      </Section>
      <p className="m-0 text-muted">
        {new Date(c.createdAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 기록 ·{" "}
        {c.state === "sent" ? "보냄" : "아직 보내지 않음"}
      </p>
      <Button big disabled={!changed} onClick={save}>
        고친 내용 저장하기
      </Button>
    </Sheet>
  );
}
