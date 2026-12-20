// First-run consent for location sharing (design 5.6), asked once right after the first sign-in.
// Saying yes also asks the phone for location permission now, so the Android dialog does not
// first appear in the middle of the show floor.
import { useState } from "react";
import { Button } from "../components/ui";
import { DAY_FROM, DAY_TO } from "../lib/location";
import { useApp } from "../lib/store";
import { hhmm } from "../lib/time";

function askPermission(): Promise<"granted" | "denied" | "unknown"> {
  if (!("geolocation" in navigator)) return Promise.resolve("denied");
  return new Promise((done) => {
    navigator.geolocation.getCurrentPosition(
      () => done("granted"), // the position itself is not kept or sent here
      (e) => done(e.code === e.PERMISSION_DENIED ? "denied" : "unknown"),
      { enableHighAccuracy: false, maximumAge: 600_000, timeout: 15_000 },
    );
  });
}

export function Consent() {
  const { me, setSettings } = useApp();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState<null | "24h" | "day">(null);

  async function agree(mode: "24h" | "day") {
    setBusy(true);
    const p = await askPermission();
    setBusy(false);
    if (p === "denied") return setDenied(mode);
    await setSettings({ share: true, shareMode: mode, sharePaused: false, shareSince: Date.now(), shareAsked: true });
  }

  return (
    <main className="safe-top safe-bottom flex min-h-dvh flex-col items-center justify-center px-5 py-10">
      <div className="flex w-full max-w-md flex-col gap-5 rounded-3xl border border-line bg-white p-6">
        <div>
          <p className="m-0 text-muted">{me ? `${me.name} ${me.title}님, 반가워요` : "반가워요"}</p>
          <h1 className="m-0 text-[1.4rem] font-bold">위치 공유에 동의해 주실래요?</h1>
        </div>
        <ul className="m-0 flex flex-col gap-2 pl-5">
          <li>동의한 참관단(A·B조)끼리만 서로의 위치가 지도에 보여요.</li>
          <li>출장 기간(1/5~1/9)에 미국 안에서만 보내요. 한국에서는 보내지 않아요.</li>
          <li>위치는 30분이 지나면 지워지고, 기록으로 남기지 않아요.</li>
          <li>
            '24시간'은 호텔에서도, '일과 중만'은 {hhmm(DAY_FROM)}~{hhmm(DAY_TO)}에만 보여요.
          </li>
          <li>나중에 지도 화면에서 언제든 멈추거나 끌 수 있어요.</li>
        </ul>

        {denied ? (
          <div className="flex flex-col gap-3" role="alert">
            <p className="m-0 font-bold text-alert">휴대폰의 위치 권한이 꺼져 있어요.</p>
            <p className="m-0">휴대폰 설정 → 애플리케이션 → Chrome → 권한 → 위치에서 '허용'으로 바꾼 뒤 다시 눌러 주세요.</p>
            <Button disabled={busy} onClick={() => agree(denied)}>
              다시 시도하기
            </Button>
            <Button tone="secondary" disabled={busy} onClick={() => setSettings({ share: true, shareMode: denied, sharePaused: false, shareSince: Date.now(), shareAsked: true })}>
              동의만 하고 나중에 허용하기
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <Button disabled={busy} onClick={() => agree("24h")}>
              동의해요 (24시간)
            </Button>
            <Button tone="secondary" disabled={busy} onClick={() => agree("day")}>
              동의해요 (일과 중만)
            </Button>
            <Button tone="secondary" disabled={busy} onClick={() => setSettings({ share: false, shareAsked: true })}>
              지금은 동의하지 않을래요
            </Button>
            {busy && <p className="m-0 text-muted">휴대폰이 위치 허용을 물으면 '허용'을 눌러 주세요.</p>}
          </div>
        )}
      </div>
    </main>
  );
}
