// "출장 문서": the trip documents kept on the device. The list, one document to read page by page, and one page to zoom into.
import { useEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "../components/Icon";
import { PageZoom } from "../components/OfficialMap";
import { BackKey, Button, Sheet } from "../components/ui";
import { docDate, mb, readDoc, type DocPage, type KeptDoc } from "../lib/docs";
import { useNav } from "../lib/nav";
import { saveFile } from "../lib/papers";
import { call } from "../lib/relay";
import { useApp } from "../lib/store";
import type { TripDoc } from "../lib/types";

/** The way in from other screens; nothing when the delegation has no documents. */
export function DocsEntry() {
  const { seed, docs } = useApp();
  const nav = useNav();
  const list = seed?.docs ?? [];
  if (!list.length) return null;
  const all = list.every((d) => docs[d.id]);
  return (
    <button onClick={() => nav.open({ kind: "docs" })} className="press-flat flex min-h-[3.6rem] w-full items-center gap-3 rounded-[20px] bg-white px-4 py-2 text-left card-edge">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-paper text-navy">
        <Icon name="doc" size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <b>출장 문서</b>
          {all && <span className="text-[0.85rem] font-bold text-ok">오프라인 가능</span>}
        </span>
        <span className="block text-[0.88rem] text-muted">{list.map((d) => d.title).join(", ")}</span>
      </span>
    </button>
  );
}

export function Docs({ onClose }: { onClose: () => void }) {
  const { seed, docs, docsState, online, retryMaps } = useApp();
  const nav = useNav();
  return (
    <Sheet title="출장 문서" onClose={onClose}>
      <p className="m-0 px-1 text-[0.95rem] text-muted">한 번 받아 두면 인터넷 없이도 열려요. 현장에서 바꾼 일정은 문서에 나오지 않으니 일정 화면에서 확인해 주세요.</p>
      {(seed?.docs ?? []).map((d) => {
        const kept = docs[d.id];
        const fresh = kept?.v === d.v;
        const st = docsState[d.id];
        const shown = kept ?? d;
        return (
          <section key={d.id} aria-label={d.title} className="card p-5">
            <h2 className="m-0 text-[1.15rem] font-bold">{shown.title}</h2>
            <p className="num m-0 mt-1 text-[0.95rem] text-muted">
              {docDate(shown.date)} 갱신본 · {shown.pages}쪽
            </p>
            <p role="status" className={`m-0 mt-1 text-[0.95rem] font-bold ${fresh ? "text-ok" : "text-muted"}`}>
              {fresh
                ? "이 기기에 저장됨 · 인터넷 없이 열려요"
                : !online
                  ? kept
                    ? `새 갱신본(${docDate(d.date)})이 있어요. 인터넷에 연결되면 받아요.`
                    : "아직 받지 못했어요. 인터넷에 연결되면 받아요."
                  : st === "failed"
                    ? `${kept ? "새 갱신본을" : "문서를"} 받지 못했어요.`
                    : `${kept ? "새 갱신본을" : "문서를"} 받는 중이에요(${mb(d.size)})…`}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {kept && <Button onClick={() => nav.open({ kind: "doc", id: d.id })}>문서 보기</Button>}
              {!fresh && online && st === "failed" && (
                <Button tone="secondary" onClick={retryMaps}>
                  다시 받기
                </Button>
              )}
              <Original doc={d} />
            </div>
          </section>
        );
      })}
    </Sheet>
  );
}

/** The original file, saved with the phone's own downloads to open in another app. */
function Original({ doc }: { doc: TripDoc }) {
  const { online } = useApp();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const name = doc.file.type === "hwpx" ? "한글 원본" : "원본 PDF";
  return (
    <>
      <Button
        tone="secondary"
        disabled={!online || busy}
        onClick={async () => {
          setBusy(true);
          setMsg("받는 중이에요. 조금 걸려요…");
          try {
            // Named as the relay has it now: this phone's list may be an hour behind.
            const r = await call<{ data: string; file: TripDoc["file"] }>("doc.file", { id: doc.id });
            saveFile(r.file, r.data);
            setMsg(`파일을 저장했어요. 휴대전화의 '다운로드'나 '파일'에서 열 수 있어요.${doc.file.type === "hwpx" ? " 한글 파일을 여는 앱이 있어야 해요." : ""}`);
          } catch {
            setMsg("받지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {name} 저장 · {online ? mb(doc.file.size) : "인터넷 필요"}
      </Button>
      {msg && (
        <p role="status" className="m-0 text-[0.92rem] text-muted">
          {msg}
        </p>
      )}
    </>
  );
}

/** The pages from the device: undefined while reading, null when there are none. Read again when a new version arrives. */
function usePages(id: string) {
  const { docs } = useApp();
  const v = docs[id]?.v;
  const [kept, setKept] = useState<KeptDoc | null | undefined>();
  useEffect(() => {
    let gone = false;
    readDoc(id).then(
      (x) => !gone && setKept(x),
      () => !gone && setKept(null),
    );
    return () => {
      gone = true;
    };
  }, [id, v]);
  return kept;
}

const NONE = "문서를 아직 받지 못했어요. 인터넷에 연결된 상태로 앱을 열면 저장돼요.";

export function DocView({ id, keep, onClose }: { id: string; keep: Record<string, unknown>; onClose: () => void }) {
  const nav = useNav();
  const kept = usePages(id);
  const box = useRef<HTMLDivElement>(null);
  const title = kept?.doc.title ?? "출장 문서";
  const [at, setAt] = useState(1);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const page = (n: number) => box.current?.querySelector<HTMLElement>(`[data-page="${n}"]`);
  // Back from a page looked at closely: where the reading was left.
  useEffect(() => {
    if (kept && box.current && typeof keep.y === "number") box.current.scrollTop = keep.y;
  }, [kept, keep]);
  const scrolled = () => {
    const b = box.current;
    if (!b) return;
    keep.y = b.scrollTop;
    const line = b.getBoundingClientRect().top + b.clientHeight / 3;
    let n = 1;
    b.querySelectorAll<HTMLElement>("[data-page]").forEach((e) => {
      if (e.getBoundingClientRect().top <= line) n = Number(e.dataset.page);
    });
    setAt(n);
  };
  const sections = kept?.doc.sections ?? [];
  const now = sections.filter(([, p]) => p <= at).at(-1)?.[1];
  // The chip of the part being read stays in sight (only the row of chips moves).
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const c = row.current?.querySelector<HTMLElement>("[aria-current]");
    if (c) row.current!.scrollLeft = c.offsetLeft - (row.current!.clientWidth - c.offsetWidth) / 2;
  }, [now]);
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#e6eaf0]" role="dialog" aria-modal="true" aria-label={title}>
      <header className="safe-top bg-night text-white">
        <div className="flex items-center gap-1 px-2 py-2">
          <BackKey />
          <h1 className="m-0 min-w-0 flex-1 truncate text-[1.15rem] font-bold">{title}</h1>
          {kept && (
            <span className="num shrink-0 text-[0.9rem] font-semibold text-white/75">
              {at}/{kept.pages.length}
            </span>
          )}
          <button onClick={onClose} className="min-h-[3.1rem] shrink-0 rounded-2xl px-3 text-base font-bold text-sky" aria-label="닫기">
            닫기
          </button>
        </div>
        {sections.length > 0 && (
          <nav ref={row} aria-label="문서 목차" className="scroll-x relative flex gap-2 overflow-x-auto px-3 pb-2.5">
            {sections.map(([label, p]) => (
              <button
                key={label}
                aria-current={p === now || undefined}
                onClick={() => page(p)?.scrollIntoView({ block: "start" })}
                className={`min-h-[2.75rem] shrink-0 whitespace-nowrap rounded-full px-3.5 text-[0.92rem] font-bold ${p === now ? "bg-white text-night" : "text-white/85 ring-1 ring-inset ring-white/25"}`}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
      </header>
      <div ref={box} onScroll={scrolled} className="safe-bottom min-h-0 flex-1 overflow-y-auto">
        {kept ? (
          <div className="mx-auto flex max-w-4xl flex-col gap-2 p-2">
            <p className="m-0 py-1 text-center text-[0.9rem] text-muted">{docDate(kept.doc.date)} 갱신본 · 쪽을 누르면 크게 볼 수 있어요</p>
            {kept.pages.map((p, i) => (
              <Page key={i} n={i + 1} page={p} root={box} onOpen={() => nav.open({ kind: "docPage", id, page: i })} />
            ))}
          </div>
        ) : (
          <p role="status" className="m-0 p-8 text-center text-[1.05rem]">
            {kept === undefined ? "문서를 여는 중이에요…" : NONE}
          </p>
        )}
      </div>
    </div>
  );
}

/** One page. Only pages near the screen hold their picture: a phone cannot keep 18 opened at this size. */
function Page({ n, page, root, onOpen }: { n: number; page: DocPage; root: RefObject<HTMLDivElement | null>; onOpen: () => void }) {
  const el = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver((e) => setNear(e.at(-1)!.isIntersecting), { root: root.current, rootMargin: "900px 0px" });
    o.observe(el.current!);
    return () => o.disconnect();
  }, [root]);
  return (
    <button ref={el} data-page={n} onClick={onOpen} aria-label={`${n}쪽 크게 보기`} className="block w-full scroll-mt-1 bg-white shadow-[0_2px_10px_rgba(10,30,60,0.14)]" style={{ aspectRatio: `${page.w} / ${page.h}` }}>
      {near && <img src={page.src} alt="" decoding="async" className="block h-full w-full" />}
    </button>
  );
}

export function DocPageView({ id, page, onClose }: { id: string; page: number; onClose: () => void }) {
  const kept = usePages(id);
  return <PageZoom title={kept?.doc.title ?? "출장 문서"} pages={kept?.pages} start={page} onClose={onClose} empty={<p className="m-0 text-[1.05rem]">{kept === undefined ? "문서를 여는 중이에요…" : NONE}</p>} />;
}
