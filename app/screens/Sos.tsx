import { useState } from "react";
import { Icon } from "../components/Icon";
import { Button, Section, Sheet } from "../components/ui";
import { EMERGENCY, SITUATIONS } from "../data/emergency";
import { call } from "../lib/relay";
import { uid } from "../lib/sync";

type SendState = "idle" | "confirm" | "locating" | "sent" | "sent_nopos" | "failed" | "offline";

// SOS sends the current position to everyone once, after a confirmation, whatever the sharing setting.
// It is never queued or resent automatically (design 5.6).
export function Sos({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<SendState>("idle");
  const [open, setOpen] = useState<number | null>(null);
  // One SOS keeps one id: if the user presses "다시 보내기" after a lost answer, it is not counted twice.
  const [sosId] = useState(uid);

  async function send() {
    if (!navigator.onLine) return setState("offline");
    setState("locating");
    const pos = await new Promise<GeolocationPosition | null>((res) =>
      navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, () => res(null), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }) : res(null),
    );
    try {
      await call("sos", { id: sosId, key: sosId, lat: pos?.coords.latitude, lng: pos?.coords.longitude, acc: pos?.coords.accuracy });
      setState(pos ? "sent" : "sent_nopos");
    } catch {
      setState(navigator.onLine ? "failed" : "offline");
    }
  }

  return (
    <Sheet title="SOS" onClose={onClose}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {EMERGENCY.map((e) => (
          <a key={e.tel} href={`tel:${e.tel}`} className="flex min-h-[5rem] items-center gap-4 rounded-3xl bg-alert px-5 text-white no-underline">
            <Icon name="phone" size={30} />
            <span className="flex flex-col">
              <b className="text-[1.25rem]">{e.show ?? e.tel}</b>
              <span className="text-[0.95rem] text-white/90">{e.label}</span>
            </span>
          </a>
        ))}
      </div>

      <Section title="내 위치 알리기">
        {state === "idle" && (
          <Button big tone="danger" className="w-full" onClick={() => setState("confirm")}>
            참관단 전원에게 내 위치 보내기
          </Button>
        )}
        {state === "confirm" && (
          <div className="flex flex-col gap-3">
            <p className="m-0 font-bold">지금 위치를 참관단 전원에게 한 번 보낼까요?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button tone="danger" onClick={send}>
                보내기
              </Button>
              <Button tone="secondary" onClick={() => setState("idle")}>
                그만두기
              </Button>
            </div>
          </div>
        )}
        {state === "locating" && <p className="m-0 font-bold">위치를 찾아 보내는 중이에요…</p>}
        {state === "sent" && <p className="m-0 font-bold text-ok">위치와 함께 전원에게 알렸어요. 가능하면 전화로도 알려 주세요.</p>}
        {state === "sent_nopos" && (
          <p className="m-0 font-bold text-alert">위치를 찾지 못해 SOS 알림만 보냈어요. 지금 있는 홀·부스를 전화로 알려 주세요.</p>
        )}
        {state === "offline" && (
          <div className="flex flex-col gap-2">
            <p className="m-0 font-bold text-alert">인터넷이 없어 보낼 수 없어요. 위 번호로 전화하거나 조원에게 직접 연락해 주세요.</p>
            <Button tone="secondary" onClick={() => setState("confirm")}>
              인터넷이 되면 다시 보내기
            </Button>
          </div>
        )}
        {state === "failed" && (
          <div className="flex flex-col gap-2">
            <p className="m-0 font-bold text-alert">보내지 못했어요. 위 번호로 전화하거나 조원에게 직접 연락해 주세요.</p>
            <Button tone="secondary" onClick={() => setState("confirm")}>
              다시 보내기
            </Button>
          </div>
        )}
      </Section>

      <Section title="상황별 행동 요령">
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {SITUATIONS.map((s, i) => (
            <li key={s.title}>
              <button onClick={() => setOpen(open === i ? null : i)} className="flex min-h-[3.4rem] w-full items-center justify-between rounded-2xl border border-line px-4 text-left font-bold">
                {s.title}
                <span className="text-navy">{open === i ? "닫기" : "보기"}</span>
              </button>
              {open === i && (
                <ol className="m-0 mt-2 flex flex-col gap-1 pl-8">
                  {s.steps.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </Sheet>
  );
}
