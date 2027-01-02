// Install support (design 16.2). Imported first in main.tsx so the browser's
// install signal (beforeinstallprompt) is caught even if it fires before React starts.

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e as InstallEvent;
  notify();
});

window.addEventListener("appinstalled", () => {
  deferred = null;
  localStorage.setItem("installed", "1");
  notify();
});

export function onInstallChange(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

export const canPrompt = () => deferred !== null;

export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferred) return "unavailable";
  const e = deferred;
  await e.prompt();
  const { outcome } = await e.userChoice;
  deferred = null;
  if (outcome === "accepted") localStorage.setItem("installed", "1");
  notify();
  return outcome;
}

export function isStandalone() {
  return (
    matchMedia("(display-mode: standalone)").matches ||
    matchMedia("(display-mode: fullscreen)").matches ||
    matchMedia("(display-mode: window-controls-overlay)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true // iPhone home screen
  );
}

/** Opened from the home-screen icon (start_url has ?app=1) or as an installed window. */
export function openedAsApp() {
  return isStandalone() || new URLSearchParams(location.search).has("app");
}

export const wasInstalledHere = () => localStorage.getItem("installed") === "1";

export type Browser = "kakao" | "samsung" | "chrome" | "edge" | "other";
export function browserKind(ua = navigator.userAgent): Browser {
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/SamsungBrowser/i.test(ua)) return "samsung";
  if (/Edg\//.test(ua)) return "edge";
  if (/Chrome\//.test(ua)) return "chrome";
  return "other";
}

export const isAndroid = (ua = navigator.userAgent) => /Android/i.test(ua);

/** Android link that opens this page in Chrome (used from KakaoTalk / Samsung Internet). */
export function chromeIntentUrl(href = location.href) {
  const u = new URL(href);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;end`;
}
