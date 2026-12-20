import { useState } from "react";
import { Button, Empty, Pill, Section, Sheet, toast } from "../components/ui";
import { canAnnounce, googleWalkUrl } from "../lib/plan";
import { useApp } from "../lib/store";
import { enqueue, uid } from "../lib/sync";

export function Notices({ onClose }: { onClose: () => void }) {
  const { me, seed, news, memberName, refreshNews, online, ackLocal } = useApp();
  const [body, setBody] = useState("");
  const [lastSent, setLastSent] = useState("");
  const [scope, setScope] = useState<"all" | "A" | "B">("all");
  const [important, setImportant] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = [...(news?.notices ?? [])].sort((a, b) => Number(a.acked) - Number(b.acked) || b.at - a.at);

  async function ack(id: string) {
    ackLocal(id);
    await enqueue("notice.ack", { id }, "공지 확인");
    toast(online ? "확인했어요." : "확인했어요. 인터넷이 연결되면 알릴게요.");
    setTimeout(() => void refreshNews().catch(() => undefined), 800);
  }

  async function send() {
    if (!body.trim()) return;
    setBusy(true);
    const text = body.trim();
    await enqueue("notice.send", { id: uid(), scope, body: text, important }, "공지 보내기");
    setBody("");
    setLastSent(text);
    setImportant(false);
    setBusy(false);
    toast(online ? "공지를 보냈어요." : "인터넷이 연결되면 보낼게요.");
    setTimeout(() => void refreshNews().catch(() => undefined), 800);
  }

  const kakaoText = body.trim() || lastSent;
  async function kakao() {
    const text = `[CES 2027 공지] ${kakaoText}`;
    if (navigator.share) {
      await navigator.share({ text }).catch(() => undefined);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast("공지를 복사했어요. 카카오톡 단체방에 붙여 넣어 주세요.");
    } catch {
      toast("복사하지 못했어요. 공지 글을 길게 눌러 복사해 주세요.");
    }
  }

  const teamCount = (s: string) => seed?.members.filter((m) => s === "all" || m.team === s).length ?? 0;

  return (
    <Sheet title="공지" onClose={onClose}>
      {canAnnounce(me) && (
        <Section title="공지 쓰기">
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="예: B조 집결 15:40 West Hall 입구로 변경" className="w-full rounded-2xl border border-line p-3 text-base" />
          <div className="mt-3 flex flex-wrap gap-2">
            {(["all", "A", "B"] as const).map((s) => (
              <button key={s} onClick={() => setScope(s)} className={`min-h-[3rem] rounded-full px-4 font-bold ${scope === s ? "bg-navy text-white" : "border border-line"}`}>
                {s === "all" ? "전원" : `${s}조`}
              </button>
            ))}
            <label className="flex min-h-[3rem] items-center gap-2 px-2 font-bold">
              <input type="checkbox" checked={important} onChange={(e) => setImportant(e.target.checked)} className="h-6 w-6" /> 중요
            </label>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button onClick={send} disabled={busy || !body.trim()}>
              {scope === "all" ? "전원" : `${scope}조`} {teamCount(scope)}명에게 보내기
            </Button>
            <Button tone="secondary" onClick={kakao} disabled={!kakaoText}>
              {body.trim() || !lastSent ? "카카오톡으로도 보내기" : "방금 보낸 공지를 카카오톡으로"}
            </Button>
          </div>
        </Section>
      )}
      {list.length === 0 ? (
        <Empty text="아직 공지가 없어요." />
      ) : (
        list.map((n) => (
          <Section key={n.id}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {n.sos ? <Pill tone="alert">SOS</Pill> : n.important ? <Pill tone="alert">중요</Pill> : <Pill tone="navy">공지</Pill>}
              <Pill>{n.scope === "all" ? "전원" : `${n.scope}조`}</Pill>
              <span className="text-[0.9rem] text-muted">
                {memberName(n.from)} · {new Date(n.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
            <p className="m-0 text-[1.1rem] font-bold leading-relaxed">{n.body}</p>
            {n.sos && n.pos && (
              <a href={googleWalkUrl(n.pos.lat, n.pos.lng)} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-[3rem] items-center rounded-2xl bg-alert px-4 font-bold text-white no-underline">
                보낸 위치로 길찾기(Google 지도)
              </a>
            )}
            <div className="mt-3">
              {n.acked ? <Pill tone="ok">확인했어요</Pill> : <Button onClick={() => ack(n.id)}>확인했어요</Button>}
            </div>
            {n.readers && seed && (
              <p className="m-0 mt-3 text-[0.95rem] text-muted">
                확인하지 않은 사람:{" "}
                {seed.members
                  .filter((m) => (n.scope === "all" || m.team === n.scope) && !n.readers!.includes(m.id))
                  .map((m) => memberName(m.id))
                  .join(", ") || "없음"}
              </p>
            )}
          </Section>
        ))
      )}
    </Sheet>
  );
}
