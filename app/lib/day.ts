// The day as the screens see it: which date, what is now and next, field or review mode.
import { useEffect, useMemo, useState } from "react";
import { daySchedule, endOf, focusDate, nowAndNext } from "./plan";
import { dayStops, stopOfText, type StopKey } from "./route";
import { useApp } from "./store";
import { lvNow, toMinutes, type LvNow } from "./time";

export function useClock(every = 30_000) {
  const [n, setN] = useState<LvNow>(lvNow());
  useEffect(() => {
    const t = setInterval(() => setN(lvNow()), every);
    return () => clearInterval(t);
  }, [every]);
  return n;
}

export type Mode = "field" | "review";

/** Field mode from an hour before the first item to the end of the last one; review before and after. */
export function autoMode(items: { start: string; minutes: number }[], minutes: number, preview: boolean): Mode {
  if (preview || !items.length) return "field";
  // The morning belongs to the field too (getting ready); review opens once the last item ends.
  const to = Math.max(...items.map((s) => toMinutes(s.start) + (s.minutes || 0)));
  return minutes < to ? "field" : "review";
}

const MODE_KEY = "modeChoice";

/** Today's view, shared by Home and the header's mode switch. A manual choice holds for the day. */
export function useDay() {
  const { seed, me } = useApp();
  const clock = useClock();
  const [choice, setChoice] = useState<{ date: string; real?: string; mode: Mode } | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(MODE_KEY) ?? "null");
    } catch {
      return null;
    }
  });
  const view = useMemo(() => {
    if (!seed || !me) return null;
    const f = focusDate(seed, clock.date, clock.year);
    const items = daySchedule(seed, me.team, f.date);
    return { ...f, items, stops: dayStops(seed, items), ...nowAndNext(items, clock.minutes, f.preview) };
  }, [seed, me, clock]);
  const auto = view ? autoMode(view.items, clock.minutes, view.preview) : "field";
  // A choice made while previewing before the trip must not carry over to the real day.
  const real = `${clock.year}-${clock.date}`;
  const mode: Mode = choice && view && choice.date === view.date && choice.real === real ? choice.mode : auto;
  const setMode = (m: Mode) => {
    if (!view) return;
    const c = { date: view.date, real, mode: m };
    localStorage.setItem(MODE_KEY, JSON.stringify(c));
    setChoice(c);
  };
  const autoAgain = () => {
    localStorage.removeItem(MODE_KEY);
    setChoice(null);
  };
  return { view, clock, mode, auto, setMode, autoAgain, chosen: mode !== auto || !!(choice && view && choice.date === view.date && choice.real === real) };
}

/** Which stop of the day a place text belongs to; LVCC and its halls count as one place. */
export function stopIndexFor(stops: { key: StopKey }[], place: string | undefined, fallback = 0) {
  const k = place ? stopOfText(place, null) : null;
  if (!k || k === "same") return fallback;
  const lv = (x: string) => x.startsWith("lvcc");
  const hit = stops.findIndex((s, i) => i > 0 && (s.key === k || (lv(s.key) && lv(k))));
  return hit >= 0 ? hit : fallback;
}

// Sketches of the real buildings on a transparent background, so they sit on any card colour.
export const VENUE_ART: Partial<Record<StopKey, string>> = {
  hotel: "art/b-hotel.webp",
  venetian: "art/b-venetian.webp",
  lvcc: "art/b-lvcc-central.webp",
  lvcc_west: "art/b-lvcc-west.webp",
  lvcc_north: "art/b-lvcc-central.webp",
  lvcc_central: "art/b-lvcc-central.webp",
  lvcc_south: "art/b-lvcc-central.webp",
  fb: "art/b-fontainebleau.webp",
};
// Official venue logos, one colour (navy), shown small under the venue name. The hotel's comes from the private seed.
export const VENUE_LOGO: Partial<Record<StopKey, { src: string; alt: string }>> = {
  venetian: { src: "brand/venetian.svg", alt: "The Venetian Resort 로고" },
  lvcc: { src: "brand/lvcva.svg", alt: "LVCVA(LVCC 운영) 로고" },
  lvcc_west: { src: "brand/lvcva.svg", alt: "LVCVA(LVCC 운영) 로고" },
  lvcc_north: { src: "brand/lvcva.svg", alt: "LVCVA(LVCC 운영) 로고" },
  lvcc_central: { src: "brand/lvcva.svg", alt: "LVCVA(LVCC 운영) 로고" },
  lvcc_south: { src: "brand/lvcva.svg", alt: "LVCVA(LVCC 운영) 로고" },
};
export function venueLogo(key: StopKey, seed: { brand?: { hotel?: string } } | null) {
  if (key === "hotel") {
    // Only an embedded image (no outside request, works offline), and not an oversized one.
    const h = seed?.brand?.hotel;
    return h && /^data:image\/(svg\+xml|png|webp|jpeg);base64,/.test(h) && h.length < 200_000 ? { src: h, alt: "숙소 로고" } : null;
  }
  const l = VENUE_LOGO[key];
  return l ? { src: art(l.src), alt: l.alt } : null;
}
export const art = (path: string) => `${import.meta.env.BASE_URL}${path}`;
export { endOf };
