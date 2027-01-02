import { useEffect, useState } from "react";
import { Button } from "../components/ui";
import { isIOS } from "../lib/files";
import { browserKind, canPrompt, chromeIntentUrl, isAndroid, onInstallChange, promptInstall, wasInstalledHere } from "../lib/install";

// The install link and the app share one address (design 16.2). A browser visit shows this page;
// the home-screen icon opens /ces2027/?app=1 and goes straight to the app.
export function Install({ onOpen }: { onOpen: () => void }) {
  const [, force] = useState(0);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => onInstallChange(() => force((n) => n + 1)), []);

  const kind = browserKind();
  const android = isAndroid();
  const ios = isIOS();
  const phone = android || ios;
  const wrongBrowser = android && (kind === "kakao" || kind === "samsung");
  const ready = canPrompt();
  const already = wasInstalledHere() && !ready;

  async function install() {
    const r = await promptInstall();
    if (r === "accepted") setDone(true);
  }

  const address = location.origin + location.pathname;
  const [copyFailed, setCopyFailed] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      setCopyFailed(true); // in-app browsers may block the clipboard: show the address to copy by hand
    }
  }

  return (
    <main className="safe-top safe-bottom relative flex min-h-dvh flex-col items-center justify-end overflow-hidden bg-night px-5 pb-10 pt-[34dvh] text-white sm:justify-center">
      <img src={`${import.meta.env.BASE_URL}art/hero-night.webp`} alt="" className="absolute inset-x-0 top-0 h-[50dvh] w-full object-cover object-[50%_35%]" />
      <div className="absolute inset-x-0 top-0 h-[50dvh] bg-gradient-to-b from-night/20 via-night/10 to-night" />
      <div className="relative flex w-full max-w-md flex-col items-center gap-6 text-center">
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} width={112} height={112} alt="" className="rounded-[26px] shadow-[0_12px_32px_rgba(0,0,0,0.35)]" />
        <img src={`${import.meta.env.BASE_URL}brand/ces-white.webp`} alt="CES" className="h-7 w-auto" />
        <div className="flex flex-col gap-2">
          <h1 className="m-0 text-[1.8rem] font-bold">CES 2027 어시스턴트</h1>
          <p className="m-0 text-[1.05rem] leading-relaxed text-white/85">
            {ios ? "아래 순서대로 하면 홈 화면에 아이콘이 생겨요." : `단추를 한 번 누르면 ${phone ? "홈 화면" : "바탕화면"}에 아이콘이 생겨요.`}
          </p>
        </div>

        {wrongBrowser && !done && (
          <div className="flex w-full flex-col gap-3 rounded-3xl bg-white p-5 text-left text-ink">
            <p className="m-0 font-bold">
              {kind === "kakao" ? "카카오톡 안에서는 설치할 수 없어요." : "삼성 인터넷에서는 Chrome으로 설치해 주세요."}
            </p>
            <a href={chromeIntentUrl()} className="inline-flex min-h-[4rem] items-center justify-center rounded-2xl bg-navy text-[1.2rem] font-bold text-white no-underline">
              Chrome으로 열기
            </a>
            <button onClick={copy} className="min-h-[3.1rem] rounded-2xl border-2 border-navy font-bold text-navy">
              {copied ? "주소를 복사했어요" : "주소 복사"}
            </button>
            {copyFailed && <p className="m-0 select-all break-all rounded-xl bg-paper p-3 font-bold">{address}</p>}
            <p className="m-0 text-[0.95rem] text-muted">Chrome이 열리지 않으면: 주소 복사 → Chrome 열기 → 주소창에 붙여 넣기</p>
          </div>
        )}

        {ios && (
          <div className="flex w-full flex-col gap-3 rounded-3xl bg-white p-5 text-left text-ink">
            <p className="m-0 font-bold">아이폰은 이렇게 설치해 주세요</p>
            <ol className="m-0 list-decimal flex flex-col gap-2 pl-5">
              {kind === "kakao" && <li>카카오톡 안에서는 설치할 수 없어요. 아래 [주소 복사]를 누르고 Safari 주소창에 붙여 넣어 열어 주세요.</li>}
              <li>Safari의 [공유](네모에서 화살표가 나오는 모양)를 눌러요.</li>
              <li>목록을 내려 [홈 화면에 추가] → [추가]를 눌러요.</li>
              <li>홈 화면의 CES 2027 아이콘으로 열어 로그인해요.</li>
            </ol>
            <button onClick={copy} className="min-h-[3.1rem] rounded-2xl border-2 border-navy font-bold text-navy">
              {copied ? "주소를 복사했어요" : "주소 복사"}
            </button>
            {copyFailed && <p className="m-0 select-all break-all rounded-xl bg-paper p-3 font-bold">{address}</p>}
          </div>
        )}

        {done ? (
          <div className="flex w-full flex-col gap-3 rounded-3xl bg-white p-5 text-ink">
            <p className="m-0 text-[1.1rem] font-bold">설치했어요.</p>
            <p className="m-0 text-muted">아이콘이 생기기까지 10~20초 걸릴 수 있어요. 이제부터는 아이콘으로 열어 주세요.</p>
          </div>
        ) : (
          !wrongBrowser && !ios && (
            <div className="flex w-full flex-col gap-3">
              {already && <p className="m-0 rounded-2xl bg-white/10 p-4">이미 설치했어요. 아이콘으로 열거나 아래 [바로 열기]를 눌러 주세요.</p>}
              {ready ? (
                <Button big tone="ember" onClick={install} className="w-full">
                  아이콘 설치하기
                </Button>
              ) : (
                !already && (
                  <div className="rounded-3xl bg-white p-5 text-left text-ink">
                    <p className="m-0 mb-2 font-bold">이렇게 설치해 주세요</p>
                    <p className="m-0">
                      {android ? "Chrome 오른쪽 위 ⋮ 메뉴 → '앱 설치'(또는 '홈 화면에 추가')를 눌러요." : "주소창 오른쪽의 설치 아이콘(모니터 모양)을 눌러요."}
                    </p>
                  </div>
                )
              )}
            </div>
          )
        )}
        {!done && (
          <Button tone="ghost" onClick={onOpen} className="w-full">
            {already ? "바로 열기" : "설치 없이 바로 열기"}
          </Button>
        )}
      </div>
    </main>
  );
}
