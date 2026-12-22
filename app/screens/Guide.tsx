import { useEffect, useState } from "react";
import { Button, Sheet } from "../components/ui";

// The how-to film (90 s, invented sample data only). It is not part of the app's own download: it
// streams the first time and is kept on the device then, so it also plays without a network.
const FILM = `${import.meta.env.BASE_URL}guide/guide-1.mp4`;
const POSTER = `${import.meta.env.BASE_URL}guide/guide.webp`;
const KEEP = "guide";
const SEEN = "guideSeen";

export const guideSeen = () => localStorage.getItem(SEEN) === "1";

let saving: Promise<void> | undefined;
/** Keep one film: the current one. An older one is dropped. Pressing play again joins the same download. */
function keepFilm(): Promise<void> {
  saving ??= (async () => {
    const box = await caches.open(KEEP);
    if (!(await box.match(FILM))) await box.add(FILM);
    for (const r of await box.keys()) if (!r.url.endsWith(FILM)) await box.delete(r);
  })().finally(() => (saving = undefined));
  return saving;
}

/** The kept film as a blob address, or undefined when there is none (or it cannot be read). */
async function keptFilm(): Promise<string | undefined> {
  try {
    const hit = await (await caches.open(KEEP)).match(FILM);
    return hit && URL.createObjectURL(await hit.blob());
  } catch {
    return undefined;
  }
}

const NOTE = {
  no: "한 번 재생하면 이 기기에 받아 두어요.",
  busy: "이 기기에 받아 두는 중이에요…",
  yes: "이 기기에 받아 두어서 인터넷 없이도 볼 수 있어요.",
  fail: "이 기기에 받아 두지 못했어요. 인터넷이 될 때 다시 재생하면 받아 두어요.",
};

export function Guide({ onClose }: { onClose: () => void }) {
  const [src, setSrc] = useState<string>();
  const [kept, setKept] = useState<keyof typeof NOTE>("no");
  const [bad, setBad] = useState(false);
  const [tries, setTries] = useState(0);

  // Also after "다시 열기": the film may have been kept meanwhile.
  useEffect(() => {
    let url: string | undefined;
    let gone = false;
    void keptFilm().then((u) => {
      if (gone) return u && URL.revokeObjectURL(u);
      url = u;
      if (u) setKept("yes");
      setSrc(u ?? FILM);
      setBad(false);
    });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [tries]);

  return (
    <Sheet title="사용 방법 영상" onClose={onClose}>
      {!bad ? (
        <video
          key={src}
          src={src}
          poster={POSTER}
          controls
          playsInline
          preload="metadata"
          onPlay={() => {
            localStorage.setItem(SEEN, "1");
            if (kept === "yes" || kept === "busy") return;
            setKept("busy");
            keepFilm().then(
              () => setKept("yes"),
              () => setKept("fail"),
            );
          }}
          onError={() => src && setBad(true)}
          className="aspect-video max-h-[calc(100dvh-13rem)] w-full rounded-[20px] bg-night"
        />
      ) : (
        <div className="rounded-[20px] bg-white p-5">
          <p className="m-0 font-bold">영상을 불러오지 못했어요.</p>
          <p className="m-0 mt-1 text-muted">인터넷에 연결한 뒤 다시 눌러 주세요.</p>
          <Button className="mt-3" onClick={() => setTries((n) => n + 1)}>
            다시 열기
          </Button>
        </div>
      )}
      <p className="m-0 text-muted">
        1분 30초 영상이에요. {NOTE[kept]} 화면 속 기업과 이름은 예시예요.
      </p>
    </Sheet>
  );
}
