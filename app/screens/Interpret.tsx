import { useState } from "react";
import { Icon } from "../components/Icon";
import { Button, Section, Sheet, toast } from "../components/ui";
import { CARDS, CARD_GROUPS } from "../data/cards";
import { isAndroid } from "../lib/install";

// Opens the Google Translate app (no paid API, design 7.2). There may be no official link straight
// into the conversation or camera screen, so the app opens on English → Korean and the guide says which tab to press.
function translateHref() {
  const web = "https://translate.google.com/?sl=en&tl=ko&op=translate";
  if (!isAndroid()) return web;
  return `intent://translate.google.com/?sl=en&tl=ko#Intent;scheme=https;package=com.google.android.apps.translate;S.browser_fallback_url=${encodeURIComponent(web)};end`;
}

export function Interpret({ onClose, openCards }: { onClose: () => void; openCards: () => void }) {
  const [help, setHelp] = useState(false);
  const href = translateHref();
  const android = isAndroid();
  return (
    <Sheet title="통역" onClose={onClose}>
      <a href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-[5rem] items-center gap-4 rounded-3xl bg-navy px-5 text-white no-underline">
        <Icon name="translate" size={34} />
        <span className="flex flex-col">
          <b className="text-[1.25rem]">대화 통역</b>
          <span className="text-[0.95rem] text-white/80">{android ? "Google 번역 앱이 열리면 아래쪽 [대화]" : "웹 Google 번역이 새 창으로 열려요"}</span>
        </span>
      </a>
      <a href={href} target="_blank" rel="noopener noreferrer" className="flex min-h-[5rem] items-center gap-4 rounded-3xl bg-navy px-5 text-white no-underline">
        <Icon name="camera" size={34} />
        <span className="flex flex-col">
          <b className="text-[1.25rem]">카메라 번역</b>
          <span className="text-[0.95rem] text-white/80">{android ? "Google 번역 앱이 열리면 아래쪽 [카메라]" : "PC에서는 [이미지] 탭에 사진을 올려요"}</span>
        </span>
      </a>
      <button onClick={openCards} className="flex min-h-[5rem] items-center gap-4 rounded-3xl bg-amber px-5 text-left text-ink">
        <Icon name="card" size={34} />
        <span className="flex flex-col">
          <b className="text-[1.25rem]">질문 카드</b>
          <span className="text-[0.95rem]">인터넷 없이도 열려요</span>
        </span>
      </button>
      <Button tone="secondary" onClick={() => setHelp(!help)}>
        갤럭시 통역 여는 법
      </Button>
      {help && (
        <Section>
          <ol className="m-0 flex flex-col gap-2 pl-5">
            <li>화면 맨 위에서 아래로 두 번 쓸어내려 빠른 설정 창을 열어요.</li>
            <li>[통역] 단추를 눌러요. 없으면 연필 단추로 추가해요.</li>
            <li>화면을 반으로 나눠 상대방과 마주 보고 말해요.</li>
            <li>출국 전에 한국어·영어 언어 팩을 받아 두면 인터넷 없이 돼요.</li>
          </ol>
        </Section>
      )}
    </Sheet>
  );
}

function speak(text: string) {
  if (!("speechSynthesis" in window)) {
    toast("이 기기에서는 소리 내 읽기를 할 수 없어요. 화면을 보여 주세요.");
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = 0.9;
  speechSynthesis.speak(u);
}

export function Cards({ onClose, start }: { onClose: () => void; start?: number }) {
  const [open, setOpen] = useState<number | undefined>(start);
  const card = CARDS.find((c) => c.no === open);
  if (card) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label={card.topic}>
        <div className="safe-top flex items-center justify-between border-b border-line px-4 py-2">
          <span className="text-[1.1rem] font-bold text-muted">
            {card.no}. {card.topic}
          </span>
          <button onClick={() => setOpen(undefined)} className="min-h-[3.1rem] px-4 font-bold text-navy">
            카드 목록
          </button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto p-6 text-center">
          <p className="m-0 text-[2.4rem] font-bold leading-tight text-ink" lang="en">
            {card.en}
          </p>
          <p className="m-0 text-[1.2rem] text-muted">{card.say}</p>
          <p className="m-0 text-[1.2rem]">{card.ko}</p>
        </div>
        <div className="safe-bottom flex flex-col gap-3 p-4">
          <Button big tone="secondary" onClick={() => speak(card.en)}>
            <Icon name="speaker" /> 소리 내 읽기
          </Button>
          <div className="grid grid-cols-2 gap-3">
            <Button tone="secondary" onClick={() => setOpen(card.no > 1 ? card.no - 1 : CARDS.length)}>
              이전 카드
            </Button>
            <Button onClick={() => setOpen(card.no < CARDS.length ? card.no + 1 : 1)}>다음 카드</Button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <Sheet title="질문 카드" onClose={onClose}>
      <p className="m-0 text-muted">카드를 누르면 크게 보여요. 화면을 상대에게 그대로 보여 주세요.</p>
      {CARD_GROUPS.map((g) => (
        <Section key={g} title={g}>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {CARDS.filter((c) => c.group === g).map((c) => (
              <li key={c.no}>
                <button onClick={() => setOpen(c.no)} className="flex min-h-[3.4rem] w-full flex-col rounded-2xl border border-line px-4 py-2 text-left">
                  <b lang="en">{c.en}</b>
                  <span className="text-[0.95rem] text-muted">{c.ko}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </Sheet>
  );
}
