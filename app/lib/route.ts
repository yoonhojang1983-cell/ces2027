// The day's route at building level, for Google Maps (design: "오늘 동선 Google 지도").
// Google Maps knows the buildings (hotel, Venetian Expo, LVCC halls), not the booths: the booth
// level stays on the app's own hall map. Self-contained (type imports only) so the private
// My Maps export script can run it with Node as well.
import type { ScheduleItem, Seed } from "./types";

export type StopKey = "hotel" | "venetian" | "lvcc" | "lvcc_west" | "lvcc_north" | "lvcc_central" | "lvcc_south" | "fb";

export interface Stop {
  key: StopKey;
  name: string; // shown in the app
  query: string; // what Google Maps searches for
}

const VENUES: Record<Exclude<StopKey, "hotel">, { name: string; query: string }> = {
  venetian: { name: "Venetian Expo", query: "Venetian Expo" },
  lvcc: { name: "LVCC", query: "Las Vegas Convention Center" },
  lvcc_west: { name: "LVCC West Hall", query: "Las Vegas Convention Center West Hall" },
  lvcc_north: { name: "LVCC North Hall", query: "Las Vegas Convention Center North Hall" },
  lvcc_central: { name: "LVCC Central Hall", query: "Las Vegas Convention Center Central Hall" },
  lvcc_south: { name: "LVCC South Hall", query: "Las Vegas Convention Center South Hall" },
  fb: { name: "Fontainebleau", query: "Fontainebleau" },
};
const CITY = ", Las Vegas, NV";

export function stopInfo(seed: Seed, key: StopKey): Stop {
  if (key === "hotel") {
    const h = seed.places.find((p) => p.id === "hotel");
    return { key, name: `호텔(${h?.name ?? "숙소"})`, query: (h?.osm ?? h?.name ?? "hotel") + CITY };
  }
  return { key, name: VENUES[key].name, query: VENUES[key].query + CITY };
}

const isLvcc = (k: StopKey | null | undefined) => !!k && k.startsWith("lvcc");

/** Which building a place text points at; null when it names no building (a bus, "도보", "부스 미확인"). */
export function stopOfText(t: string, prev: StopKey | null): StopKey | "same" | null {
  if (/숙소|호텔|벨데스크|발레 입구/.test(t)) return "hotel";
  if (/Fontainebleau/i.test(t)) return "fb";
  if (/Venetian|Hall G|Halls A|Eureka|Sands/i.test(t)) return "venetian";
  if (/West/i.test(t)) return "lvcc_west";
  if (/North/i.test(t)) return "lvcc_north";
  if (/Central/i.test(t)) return "lvcc_central";
  if (/South/i.test(t)) return "lvcc_south";
  if (/LVCC/i.test(t)) return isLvcc(prev) ? "same" : "lvcc";
  return null;
}

/** A move ("숙소 → LVCC") goes where its arrow points; everything else is where its place says. */
export function textOf(s: ScheduleItem) {
  const arrow = s.title.split("→");
  return s.kind === "이동" && arrow.length > 1 ? arrow[arrow.length - 1] : s.place;
}

/** The day's buildings in order, from the hotel back to the hotel, without repeats in a row. */
export function dayStops(seed: Seed, items: ScheduleItem[]): Stop[] {
  const keys: StopKey[] = ["hotel"];
  for (const s of items) {
    const prev = keys[keys.length - 1];
    const k = stopOfText(textOf(s), prev);
    if (!k || k === "same" || k === prev) continue;
    // "LVCC" first and a hall next: the hall is the real place.
    if (prev === "lvcc" && isLvcc(k)) keys[keys.length - 1] = k;
    else keys.push(k);
  }
  if (keys[keys.length - 1] !== "hotel") keys.push("hotel");
  return keys.map((k) => stopInfo(seed, k));
}

/** Within the LVCC campus and to the Fontainebleau next door people walk; elsewhere they ride a shuttle. */
export function walking(a: StopKey, b: StopKey) {
  const near = (k: StopKey) => isLvcc(k) || k === "fb";
  return near(a) && near(b);
}

/** Directions from where the phone is now to one building. */
export function googleGoUrl(to: Stop, walk: boolean) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to.query)}&travelmode=${walk ? "walking" : "driving"}`;
}

/** The whole day in one route: hotel, the buildings in order, hotel. */
export function googleDayUrl(stops: Stop[]) {
  const first = stops[0];
  const last = stops[stops.length - 1];
  const mid = stops.slice(1, -1).map((s) => s.query);
  const w = mid.length ? `&waypoints=${encodeURIComponent(mid.join("|"))}` : "";
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(first.query)}&destination=${encodeURIComponent(last.query)}${w}&travelmode=driving`;
}
