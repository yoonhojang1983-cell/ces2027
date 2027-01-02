import { useEffect, useRef, useState } from "react";
import { sha256, thumbnail } from "../lib/files";
import { useApp } from "../lib/store";
import { nextCaptureId, saveCapture } from "../lib/sync";
import { Icon } from "../components/Icon";
import { Button, Section, Sheet, toast } from "../components/ui";
import { CARDS, CARD_GROUPS } from "../data/cards";
import { isIOS } from "../lib/files";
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
          <b className="text-[1.25rem]">대화 통역 (말로)</b>
          <span className="text-[0.95rem] text-white/80">{android ? "Google 번역 앱이 열리면 아래쪽 [대화]를 눌러요" : "웹 Google 번역이 새 창으로 열려요"}</span>
        </span>
      </a>
      <CameraTranslate />
      <button onClick={openCards} className="flex min-h-[5rem] items-center gap-4 rounded-3xl bg-amber px-5 text-left text-ink">
        <Icon name="card" size={34} />
        <span className="flex flex-col">
          <b className="text-[1.25rem]">질문 카드 {CARDS.length}장</b>
          <span className="text-[0.95rem]">찾기·즐겨찾기 · 인터넷 없이도 열려요</span>
        </span>
      </button>
      <Button tone="secondary" onClick={() => setHelp(!help)}>
        {isIOS() ? "아이폰 번역 앱 쓰는 법" : "갤럭시 통역 여는 법"}
      </Button>
      {help && (
        <Section>
          {isIOS() ? (
            <ol className="m-0 list-decimal flex flex-col gap-2 pl-5">
              <li>아이폰의 '번역' 앱을 열고 [대화]를 눌러요.</li>
              <li>한국어와 영어를 고르고 마이크를 눌러 번갈아 말해요.</li>
              <li>출국 전에 '번역' 앱에서 한국어·영어를 받아 두면 인터넷 없이 돼요.</li>
            </ol>
          ) : (
          <ol className="m-0 list-decimal flex flex-col gap-2 pl-5">
            <li>화면 맨 위에서 아래로 두 번 쓸어내려 빠른 설정 창을 열어요.</li>
            <li>[통역] 단추를 눌러요. 없으면 연필 단추로 추가해요.</li>
            <li>화면을 반으로 나눠 상대방과 마주 보고 말해요.</li>
            <li>출국 전에 한국어·영어 언어 팩을 받아 두면 인터넷 없이 돼요.</li>
          </ol>
          )}
        </Section>
      )}
    </Sheet>
  );
}

/**
 * Camera translation that starts in this app: the phone camera opens here, then the photo goes
 * to Google Translate or Google Lens through the share sheet (free, no API). The photo can also be kept as a record.
 */
function CameraTranslate() {
  const { me } = useApp();
  const pick = useRef<HTMLInputElement>(null);
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState(false);
  useEffect(() => () => void (shot && URL.revokeObjectURL(shot.url)), [shot]);
  const canShare = (f: File) => {
    try {
      return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [f] });
    } catch {
      return false;
    }
  };

  async function share() {
    if (!shot) return;
    if (!canShare(shot.file)) {
      toast("이 휴대폰은 사진 보내기를 지원하지 않아요. [대화 통역]으로 Google 번역을 연 뒤 [카메라]를 눌러 주세요.");
      return;
    }
    try {
      await navigator.share({ files: [shot.file], title: "번역할 사진" });
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast("보내지 못했어요. Google 번역 앱을 열고 [카메라]로 다시 찍어 주세요.");
    }
  }

  async function keep() {
    if (!shot || !me || kept) return;
    setBusy(true);
    try {
      const id = await nextCaptureId(me.id);
      await saveCapture({
        id,
        kind: "photo",
        createdAt: Date.now(),
        member: me.id,
        memo: "카메라 번역용 사진",
        fileName: shot.file.name || `${id}.jpg`,
        mime: shot.file.type,
        size: shot.file.size,
        sha256: await sha256(shot.file),
        blob: shot.file,
        thumb: await thumbnail(shot.file),
        state: "waiting",
      });
      setKept(true);
      toast("사진을 기록함에 남겼어요.");
    } catch {
      toast("남기지 못했어요. 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-3 rounded-3xl bg-navy p-3 text-white">
      <button onClick={() => pick.current?.click()} className="flex min-h-[4.4rem] items-center gap-4 rounded-2xl px-2 text-left">
        <Icon name="camera" size={34} />
        <span className="flex flex-col">
          <b className="text-[1.25rem]">카메라 번역 (사진으로)</b>
          <span className="text-[0.95rem] text-white/80">카메라가 바로 열려요. 안내판·메뉴·자료를 찍어요 (명함은 [기록 › 명함]으로)</span>
        </span>
      </button>
      <input
        ref={pick}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) {
            setShot({ file: f, url: URL.createObjectURL(f) });
            setKept(false);
          }
        }}
      />
      {shot && (
        <div className="flex flex-col gap-2 rounded-2xl bg-white p-3 text-ink">
          <img src={shot.url} alt="찍은 사진" className="max-h-[14rem] w-full rounded-xl object-contain" />
          <Button onClick={() => void share()}>번역 앱으로 보내기</Button>
          <p className="m-0 text-[0.88rem] text-muted">공유 창에서 [Google 렌즈] 또는 [번역]을 고르면 사진 위에 한국어가 겹쳐 보여요.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button tone="secondary" onClick={() => pick.current?.click()}>
              다시 찍기
            </Button>
            <Button tone="secondary" disabled={busy || kept} onClick={() => void keep()}>
              {kept ? "남겼어요" : "기록으로 남기기"}
            </Button>
          </div>
        </div>
      )}
    </div>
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

/** The card's own drawing (public/art/cards), shown on the card and as a thumbnail in the list. */
function CardArt({ no, className, lazy = false }: { no: number; className: string; lazy?: boolean }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return <img src={`${import.meta.env.BASE_URL}art/cards/c${String(no).padStart(2, "0")}.webp`} alt="" aria-hidden decoding="async" loading={lazy ? "lazy" : "eager"} onError={() => setGone(true)} className={`select-none object-contain ${className}`} />;
}

export function Cards({ onClose, start }: { onClose: () => void; start?: number }) {
  const [open, setOpen] = useState<number | undefined>(start);
  const [shown, setShown] = useState<number[]>(CARDS.map((c) => c.no)); // the list as filtered, for 이전/다음
  const card = CARDS.find((c) => c.no === open);
  const step = (d: number) => {
    const list = shown.length ? shown : CARDS.map((c) => c.no);
    const i = Math.max(0, list.indexOf(open ?? list[0]));
    setOpen(list[(i + d + list.length) % list.length]);
  };
  return (
    <>
      <CardList onClose={onClose} onOpen={setOpen} onShown={setShown} />
      {card && (
      <div className="fixed inset-0 z-50 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label={card.topic}>
        <div className="safe-top flex items-center justify-between border-b border-line px-4 py-2">
          <span className="text-[1.1rem] font-bold text-muted">
            {card.no}. {card.topic}
          </span>
          <button onClick={() => setOpen(undefined)} className="min-h-[3.1rem] px-4 font-bold text-navy">
            카드 목록
          </button>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center-safe gap-5 overflow-y-auto p-6 text-center">
          <CardArt key={card.no} no={card.no} className="h-[26dvh] max-h-[240px] min-h-[120px] w-auto max-w-full" />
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
            <Button tone="secondary" onClick={() => step(-1)}>
              이전 카드
            </Button>
            <Button onClick={() => step(1)}>다음 카드</Button>
          </div>
        </div>
      </div>
      )}
    </>
  );
}

function CardList({ onClose, onOpen, onShown }: { onClose: () => void; onOpen: (no: number) => void; onShown: (nos: number[]) => void }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string>("전체");
  const [favs, setFavs] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("cardFavs") ?? "[]");
    } catch {
      return [];
    }
  });
  const toggle = (no: number) => {
    const next = favs.includes(no) ? favs.filter((x) => x !== no) : [...favs, no];
    setFavs(next);
    if (!next.length && group === "즐겨찾기") setGroup("전체");
    try {
      localStorage.setItem("cardFavs", JSON.stringify(next));
    } catch {
      /* private mode: favourites last until the app closes */
    }
  };
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = CARDS.filter((c) => {
    if (group === "즐겨찾기" && !favs.includes(c.no)) return false;
    if (group !== "전체" && group !== "즐겨찾기" && c.group !== group) return false;
    const hay = `${c.topic} ${c.ko} ${c.en}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const chips = ["전체", ...(favs.length ? ["즐겨찾기"] : []), ...CARD_GROUPS];
  const key = list.map((c) => c.no).join(",");
  useEffect(() => onShown(key ? key.split(",").map(Number) : []), [key, onShown]);
  return (
    <Sheet title="질문 카드" onClose={onClose}>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="찾기: 가격, 셔틀, 화장실, price…"
        aria-label="질문 카드 찾기"
        className="min-h-[3.2rem] w-full rounded-2xl bg-white px-4 text-[1.05rem] ring-1 ring-ink/10"
      />
      <div className="scroll-x -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="분류">
        {chips.map((g) => (
          <button
            key={g}
            role="tab"
            aria-selected={group === g}
            onClick={() => setGroup(g)}
            className={`min-h-[2.75rem] shrink-0 rounded-full px-4 font-bold ${group === g ? "chip on" : "chip"}`}
          >
            {g === "즐겨찾기" ? `★ 즐겨찾기 ${favs.length}` : g}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="m-0 rounded-[20px] bg-white p-4 text-muted">맞는 카드가 없어요. 다른 낱말로 찾아보세요.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {list.map((c) => (
            <li key={c.no} className="flex items-stretch gap-1 rounded-2xl bg-white card-edge">
              <button onClick={() => onOpen(c.no)} className="flex min-h-[3.6rem] min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 pr-1 text-left">
                {/* Fixed box, so a missing picture never shifts the row. */}
                <span aria-hidden className="flex h-[52px] w-[52px] shrink-0 items-center justify-center sm:h-[64px] sm:w-[64px]">
                  <CardArt no={c.no} lazy className="max-h-full max-w-full" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-[0.82rem] font-semibold text-muted">
                    {c.group} · {c.topic}
                  </span>
                  <b lang="en">{c.en}</b>
                  <span className="text-[0.95rem] text-muted">{c.ko}</span>
                </span>
              </button>
              <button
                onClick={() => toggle(c.no)}
                aria-pressed={favs.includes(c.no)}
                aria-label={favs.includes(c.no) ? "즐겨찾기에서 빼기" : "즐겨찾기에 넣기"}
                className={`w-12 shrink-0 text-[1.45rem] ${favs.includes(c.no) ? "text-[#d9a441]" : "text-muted"}`}
              >
                {favs.includes(c.no) ? "★" : "☆"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
