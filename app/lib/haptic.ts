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

/**
 * One listener for the whole app: a tap on a button, link, tab, switch or card answers with a short
 * vibration. It listens to "click", which the browser fires only for a real tap, so a finger that
 * lands on a card to scroll the list does not buzz.
 */
export function installTapHaptics() {
  const onClick = (e: MouseEvent) => {
    if (e.detail === 0) return; // keyboard "click"
    const el = (e.target as Element | null)?.closest?.('button, a[href], [role="tab"], [role="radio"], [role="button"], select, label');
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return;
    if (el.closest("[data-no-haptic]")) return;
    haptic("tap");
  };
  document.addEventListener("click", onClick, { capture: true, passive: true });
  return () => document.removeEventListener("click", onClick, { capture: true });
}
