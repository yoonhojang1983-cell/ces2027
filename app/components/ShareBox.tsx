import { sendShareOff, shareStatusText } from "../lib/location";
import { useNav } from "../lib/nav";
import { useApp } from "../lib/store";
import { Button, Section } from "./ui";

/** Turn sharing my position on, pause it or turn it off. */
export function ShareBox() {
  const { settings, setSettings } = useApp();
  const nav = useNav();
  const start = () => setSettings({ share: true, shareMode: "24h", sharePaused: false, shareSince: Date.now() });
  return (
    <Section title="위치 공유">
      <p className="m-0 mb-3">{shareStatusText[nav.shareStatus]}</p>
      {settings.share ? (
        <div className="grid grid-cols-2 gap-2">
          <Button
            tone="secondary"
            onClick={async () => {
              if (settings.sharePaused) return start();
              await setSettings({ sharePaused: true });
              await sendShareOff();
            }}
          >
            {settings.sharePaused ? "다시 공유" : "잠시 멈춤"}
          </Button>
          <Button
            tone="danger"
            onClick={async () => {
              await setSettings({ share: false, sharePaused: false });
              await sendShareOff();
            }}
          >
            공유 끄기
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-muted">위치 공유를 켜면 원(실시간)으로 보여요. 켜지 않아도 조원 한 명이 일정에서 [도착 체크인]을 누르면 그 조 모두가 그 건물에 네모로 보여요. 위치는 30분이 지나면 지워지고, 출장 기간(1/5~1/9)에 미국 안에서만 보내요.</p>
          <Button onClick={() => void start()}>24시간 공유 켜기(호텔 포함)</Button>
        </div>
      )}
    </Section>
  );
}
