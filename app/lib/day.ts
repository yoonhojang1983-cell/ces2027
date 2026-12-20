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
  const from = toMinutes(items[0].start) - 60;
  const to = Math.max(...items.map((s) => toMinutes(s.start) + (s.minutes || 0)));
  return minutes >= from && minutes < to ? "field" : "review";
}

const MODE_KEY = "modeChoice";

/** Today's view, shared by Home and the header's mode switch. A manual choice holds for the day. */
export function useDay() {
  const { seed, me } = useApp();
  const clock = useClock();
  const [choice, setChoice] = useState<{ date: string; mode: Mode } | null>(() => {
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
  const mode: Mode = choice && view && choice.date === view.date ? choice.mode : auto;
  const setMode = (m: Mode) => {
    if (!view) return;
    const c = { date: view.date, mode: m };
    localStorage.setItem(MODE_KEY, JSON.stringify(c));
    setChoice(c);
  };
  return { view, clock, mode, auto, setMode };
}

/** Which stop of the day a place text belongs to; LVCC and its halls count as one place. */
export function stopIndexFor(stops: { key: StopKey }[], place: string | undefined, fallback = 0) {
  const k = place ? stopOfText(place, null) : null;
  if (!k || k === "same") return fallback;
  const lv = (x: string) => x.startsWith("lvcc");
  const hit = stops.findIndex((s, i) => i > 0 && (s.key === k || (lv(s.key) && lv(k))));
  return hit >= 0 ? hit : fallback;
}

export const VENUE_ART: Partial<Record<StopKey, string>> = {
  venetian: "art/venue-venetian.webp",
  lvcc: "art/venue-lvcc.webp",
  lvcc_west: "art/venue-lvcc.webp",
  lvcc_north: "art/venue-lvcc.webp",
  lvcc_central: "art/venue-lvcc.webp",
  lvcc_south: "art/venue-lvcc.webp",
  fb: "art/venue-fontainebleau.webp",
};
export const art = (path: string) => `${import.meta.env.BASE_URL}${path}`;
export { endOf };
