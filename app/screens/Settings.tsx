import { useState } from "react";
import { Icon } from "../components/Icon";
import { Button, Section, Sheet } from "../components/ui";
import { useNav } from "../lib/nav";
import { roleLabel } from "../lib/plan";
import { useApp } from "../lib/store";
import { setClockOffset } from "../lib/time";
import { LAUNCHED_FULL, toggleFullscreen, wantsAutoFullscreen } from "../lib/wake";
import { APP_VERSION } from "../version";
import type { Updates } from "../App";

export function Settings({ onClose, update }: { onClose: () => void; update: Updates }) {
  const { me, settings, setSettings, signOut, sync, refreshSeed, online } = useApp();
  const nav = useNav();
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState("");

  return (
    <Sheet title="설정" onClose={onClose}>
      {me && (
        <Section title="내 정보">
          <p className="m-0 text-[1.1rem] font-bold">
            {me.name} {me.title}
          </p>
          <p className="m-0 text-muted">
            {me.team}조 · {roleLabel[me.role]}
          </p>
        </Section>
      )}
      <Section title="사용 방법">
        <Button tone="secondary" onClick={() => nav.open({ kind: "guide" })}>
          <Icon name="play" size={20} /> 사용 방법 영상 보기(1분 30초)
        </Button>
      </Section>
      <Section title="글씨 크기">
        <div className="grid grid-cols-3 gap-2">
          {([1, 1.15, 1.3] as const).map((s, i) => (
            <button key={s} onClick={() => setSettings({ scale: s })} className={`min-h-[3.4rem] rounded-2xl font-bold ${settings.scale === s ? "bg-navy text-white" : "border border-line"}`}>
              {["보통", "크게", "더 크게"][i]}
            </button>
          ))}
        </div>
        <label className="mt-3 flex min-h-[3rem] items-center gap-3 font-bold">
          <input type="checkbox" checked={settings.contrast} onChange={(e) => setSettings({ contrast: e.target.checked })} className="h-6 w-6" />
          글씨를 더 진하게(햇빛 아래)
        </label>
        <label className="mt-1 flex min-h-[3rem] items-center gap-3 font-bold">
          <input type="checkbox" checked={settings.haptics} onChange={(e) => setSettings({ haptics: e.target.checked })} className="h-6 w-6" />
          누를 때 짧게 진동
        </label>
      </Section>
      <Section title="화면">
        {LAUNCHED_FULL ? (
          <p className="m-0">설치한 앱은 늘 전체화면으로 열려요. 시계·배터리는 화면 위쪽 끝을 아래로 쓸어내리면 보여요.</p>
        ) : wantsAutoFullscreen() ? (
          <label data-no-autofull className="flex min-h-[3rem] items-center gap-3 font-bold">
            <input
              type="checkbox"
              checked={settings.fullscreen !== false}
              onChange={(e) => {
                setSettings({ fullscreen: e.target.checked });
                if (e.target.checked !== !!document.fullscreenElement) toggleFullscreen();
              }}
              className="h-6 w-6"
            />
            늘 전체화면으로 보기
          </label>
        ) : (
          <Button tone="secondary" data-no-autofull onClick={toggleFullscreen}>
            전체화면 켜기·끄기
          </Button>
        )}
      </Section>
      <Section title="자료">
        <div className="flex flex-col gap-2">
          <Button
            tone="secondary"
            disabled={!online}
            onClick={async () => {
              setMsg("받는 중이에요…");
              try {
                await refreshSeed();
                setMsg("일정·기업 자료를 새로 받았어요.");
              } catch {
                setMsg("받지 못했어요. 인터넷을 확인해 주세요.");
              }
            }}
          >
            일정·기업 자료 새로 받기
          </Button>
          {msg && <p className="m-0 text-muted">{msg}</p>}
        </div>
      </Section>
      <Section title="버전">
        <p className="m-0 mb-3">지금 버전 v{APP_VERSION}</p>
        <div className="flex flex-col gap-2">
          <p className="m-0 text-muted">관리자가 고친 새 버전은 따로 설치하지 않아도 저절로 바뀌어요. 앱을 열 때나 잠시 다른 앱으로 나갔을 때 바뀌고, 기록은 그대로예요.</p>
          <Button tone="secondary" disabled={update.checking === "busy" || update.need} onClick={update.check}>
            {update.need ? "새 버전으로 바꾸는 중…" : update.checking === "busy" ? "확인하는 중…" : "지금 새 버전 확인"}
          </Button>
          {update.checking === "latest" && <p className="m-0 font-bold text-ok">지금이 최신 버전이에요.</p>}
          {update.checking === "none" && <p className="m-0 font-bold text-muted">이 화면에서는 새 버전을 확인할 수 없어요. 홈 화면 아이콘으로 연 앱에서 확인해 주세요.</p>}
          {update.checking === "fail" && <p className="m-0 font-bold text-alert">확인하지 못했어요. 인터넷을 확인해 주세요.</p>}
        </div>
        <p className="m-0 mt-4 border-t border-line pt-3 text-[0.85rem] leading-relaxed text-muted">
          CES®와 그 로고는 CTA(Consumer Technology Association)의 등록상표예요. 장소 로고는 각 운영사의 상표예요. 이 앱은 K-water 참관단 내부 안내용이며 CTA·CES와 제휴 관계가 없어요. 지도 © OpenStreetMap contributors (ODbL).
        </p>
      </Section>
      {import.meta.env.DEV && (
        <Section title="개발용 시계(이 컴퓨터에서만 보임)">
          <div className="flex flex-wrap gap-2">
            <Button
              tone="secondary"
              onClick={() => {
                setClockOffset(Date.UTC(2027, 0, 7, 17, 5) - Date.now());
                location.reload();
              }}
            >
              1/7 09:05로
            </Button>
            <Button
              tone="secondary"
              onClick={() => {
                setClockOffset(0);
                location.reload();
              }}
            >
              실제 시각
            </Button>
          </div>
        </Section>
      )}
      <Section title="로그아웃">
        {!confirm ? (
          <Button tone="secondary" onClick={() => setConfirm(true)}>
            로그아웃
          </Button>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="m-0 font-bold">
              {sync.waiting > 0 || sync.originals > 0
                ? `아직 보내지 않은 기록 ${sync.waiting}건${sync.originals ? `, 원본 사진 ${sync.originals}장` : ""}이 있어요. 로그아웃하면 이 기기에서 지워져요.`
                : "이 기기의 기록·공지 사본을 지우고 로그아웃해요."}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button tone="secondary" onClick={() => setConfirm(false)}>
                그만두기
              </Button>
              <Button tone="danger" onClick={signOut}>
                로그아웃
              </Button>
            </div>
          </div>
        )}
      </Section>
    </Sheet>
  );
}
