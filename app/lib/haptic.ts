// Short vibrations that confirm a touch (Android Chrome; other browsers ignore them).
let enabled = true;
export function setHaptics(on: boolean) {
  enabled = on;
}

const PATTERN = { tap: 8, success: [14, 50, 22], warn: [40, 60, 40] } as const;

export function haptic(kind: keyof typeof PATTERN = "tap") {
  if (!enabled || typeof navigator === "undefined" || !("vibrate" in navigator)) return;
  try {
    navigator.vibrate(PATTERN[kind] as number | number[]);
  } catch {
    /* not allowed before the first touch: ignore */
  }
}

/** One listener for the whole app: every button, link, tab and switch answers a touch. */
export function installTapHaptics() {
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse") return;
    const el = (e.target as Element | null)?.closest?.('button, a[href], [role="tab"], [role="radio"], select, label');
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return;
    haptic("tap");
  };
  document.addEventListener("pointerdown", onDown, { passive: true });
  return () => document.removeEventListener("pointerdown", onDown);
}
