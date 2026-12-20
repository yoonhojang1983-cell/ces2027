// Location sharing between consenting members (design 5.6).
// Sends only while the app is on screen, only on trip days, only inside the US.
// Nothing is queued: a position that cannot be sent is dropped.
import { useEffect, useRef, useState } from "react";
import { call, RelayError } from "./relay";
import { enqueue } from "./sync";
import { useApp } from "./store";
import { inUS } from "./plan";
import { isTripDay, lvNow } from "./time";

export const DAY_FROM = 7 * 60;
export const DAY_TO = 21 * 60;

export type ShareStatus = "off" | "paused" | "waiting" | "on" | "outside_dates" | "outside_us" | "outside_hours" | "denied";

export const shareStatusText: Record<ShareStatus, string> = {
  off: "위치 공유가 꺼져 있어요",
  paused: "잠시 멈춤 중이에요",
  waiting: "위치를 찾는 중이에요",
  on: "공유 중이에요. 공유를 켠 참관단(A·B조)끼리 서로 보여요",
  outside_dates: "출장 기간(1/5~1/9)이 아니라 공유를 멈췄어요",
  outside_us: "미국 밖이라 공유를 멈췄어요",
  outside_hours: "'일과 중만'으로 설정해 지금은 멈췄어요(07~21시)",
  denied: "위치 권한이 꺼져 있어요. 휴대폰 설정에서 Chrome 위치를 허용해 주세요",
};

function metres(a: GeolocationCoordinates, b: GeolocationCoordinates) {
  const dy = (a.latitude - b.latitude) * 111_000;
  const dx = (a.longitude - b.longitude) * 111_000 * Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

export function useLocationShare() {
  const { me, settings, online } = useApp();
  const [status, setStatus] = useState<ShareStatus>("off");
  const last = useRef<{ at: number; c: GeolocationCoordinates } | null>(null);

  useEffect(() => {
    if (!me || !settings.share) return setStatus("off");
    if (settings.sharePaused) return setStatus("paused");
    const n = lvNow();
    if (!isTripDay(n)) return setStatus("outside_dates");
    const offHours = () => {
      const m = lvNow().minutes;
      return settings.shareMode === "day" && (m < DAY_FROM || m >= DAY_TO);
    };
    if (offHours()) return setStatus("outside_hours");
    if (!("geolocation" in navigator)) return setStatus("denied");
    setStatus("waiting");
    const id = navigator.geolocation.watchPosition(
      (p) => {
        // Re-check every time: an app left open must stop at the end of the day or of the trip.
        if (!isTripDay(lvNow())) return setStatus("outside_dates");
        if (offHours()) return setStatus("outside_hours");
        if (!inUS(p.coords.latitude, p.coords.longitude)) return setStatus("outside_us");
        setStatus("on");
        const prev = last.current;
        const due = !prev || Date.now() - prev.at > 120_000 || metres(prev.c, p.coords) > 50;
        if (!due || document.visibilityState !== "visible" || !online) return;
        last.current = { at: Date.now(), c: p.coords };
        void call("location.set", { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), since: settings.shareSince }).catch(() => undefined);
      },
      (e) => setStatus(e.code === e.PERMISSION_DENIED ? "denied" : "waiting"),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 60_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [me, settings.share, settings.shareMode, settings.sharePaused, settings.shareSince, online]);

  return status;
}

/** Turning sharing off goes out at once; only if that fails is it queued (it must arrive eventually). */
export async function sendShareOff() {
  const at = Date.now();
  try {
    await call("location.off", { at });
  } catch (e) {
    if (e instanceof RelayError && e.code === "auth") return;
    await enqueue("location.off", { at }, "위치 공유 끄기");
  }
}

export function ago(ms: number) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  return m < 1 ? "방금" : m < 60 ? `${m}분 전` : `${Math.floor(m / 60)}시간 전`;
}
