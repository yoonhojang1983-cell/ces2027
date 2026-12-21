import { useEffect } from "react";

/** Keep the screen on while this view is open (map and check-in screens only, design 10.8). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const get = async () => {
      try {
        if (document.visibilityState === "visible") lock = await navigator.wakeLock.request("screen");
      } catch {
        /* not allowed: ignore */
      }
    };
    void get();
    document.addEventListener("visibilitychange", get);
    return () => {
      document.removeEventListener("visibilitychange", get);
      void lock?.release();
    };
  }, [active]);
}

import { toast } from "../components/ui";

/** Opened full screen by the installed app itself (read once at start, before any page full screen). */
export const LAUNCHED_FULL = typeof matchMedia === "function" && matchMedia("(display-mode: fullscreen)").matches;

// Turned off by hand (the briefing's button or Settings): no automatic way back until turned on by hand.
let heldOff = false;

/** The briefing's and Settings' full-screen button. */
export function toggleFullscreen() {
  if (document.fullscreenElement) exitFullscreen(true);
  else {
    heldOff = false;
    enterFullscreen();
  }
}

export function enterFullscreen() {
  if (document.fullscreenElement || !document.fullscreenEnabled) return;
  void document.documentElement
    .requestFullscreen?.({ navigationUI: "hide" })
    .then(() => {
      // Once per phone: where the clock and the back gesture went.
      if (localStorage.getItem("fullHint")) return;
      localStorage.setItem("fullHint", "1");
      toast("전체화면이에요. 시계·배터리와 뒤로 가기는 화면 위·아래 끝을 쓸어 보세요.");
    })
    .catch(() => undefined);
}

export function exitFullscreen(byHand = false) {
  if (byHand) heldOff = true;
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
}

/** A phone or tablet that can go full screen and was not already opened full screen by the installed app. */
export function wantsAutoFullscreen() {
  return !LAUNCHED_FULL && !!document.fullscreenEnabled && matchMedia("(pointer: coarse)").matches;
}

/** Phones and tablets run full screen by default. A browser allows it only from a tap, so a tap while not full
 *  screen (the first one, and the first after coming back from the camera or another app) asks for it.
 *  It listens after the tapped button has done its job (bubble phase), so a camera or sign-in opened by that
 *  tap gets the tap first; controls marked data-no-autofull (full-screen buttons, the setting) are left alone. */
export function installAutoFullscreen(enabled: () => boolean) {
  if (!wantsAutoFullscreen()) return () => undefined;
  const tap = (e: MouseEvent) => {
    if (!enabled() || heldOff || document.fullscreenElement) return;
    const t = e.target as Element | null;
    if (t?.closest?.("[data-no-autofull], input[type=file], label[for]")) return;
    enterFullscreen();
  };
  document.addEventListener("click", tap);
  return () => document.removeEventListener("click", tap);
}
