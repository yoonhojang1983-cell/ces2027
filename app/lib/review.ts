// The evening briefing: the day's records of both teams, grouped by the company they belong to.
// The relay gives what members have sent; this phone adds its own records still waiting to be sent.
import { useCallback, useEffect, useRef, useState } from "react";
import { teamArrival, type Checks } from "./checkins";
import { db, getKv, setKv, type Capture } from "./db";
import { boothOf, companyForItem, daySchedule, tripDates } from "./plan";
import { dateKey, isRehearsal, lvNow, toMinutes } from "./time";
import { call } from "./relay";
import { useApp } from "./store";
import { onSyncChange } from "./sync";
import type { CheckinRow, Company, EvalRow, ScheduleEdit, ScheduleItem, Seed } from "./types";

export interface ReviewCapture {
  id: string;
  member: string;
  kind: Capture["kind"];
  createdAt: number;
  companyId?: string;
  companyName?: string;
  scheduleId?: string;
  memo?: string;
  url?: string;
  fileName?: string;
  mime?: string;
  size?: number;
  thumb?: string;
  /** A file is kept on Drive (a larger picture can be asked for). */
  file?: boolean;
  /** Still on this phone, not sent yet. */
  local?: boolean;
}

export interface Bundle {
  team: string;
  company: Company;
  booth?: string;
  /** Start of the planned visit (HH:MM), if it was on the plan. */
  start?: string;
  planned: boolean;
  /** Added on site to the team's schedule (일정 추가), not on the plan made before the trip. */
  added?: boolean;
  /** A stop of a tech tour: the tour's id (T1…). */
  tour?: string;
  /** Not in the company list (named on site): no pre-trip score and no field score. */
  adhoc?: boolean;
  arrive?: number;
  leave?: number;
  records: ReviewCapture[];
}

/** A tech tour of the day: its stops, and records made on the tour without naming a stop. */
export interface TourDay {
  id: string;
  title: string;
  scheduleId: string;
  start: string;
  minutes?: number;
  arrive?: number;
  leave?: number;
  stops: Bundle[];
  records: ReviewCapture[];
}

export interface ReviewDay {
  teams: { team: string; bundles: Bundle[]; planned: Bundle[]; tours: TourDay[] }[];
  /** Records that name no company of the day. */
  loose: ReviewCapture[];
}

/** The meeting agrees a field score only for companies of the visit list (not tour stops, not companies named on site). */
export const scorable = (seed: Seed, b: Bundle) => !b.tour && !b.adhoc && seed.companies.some((c) => c.id === b.company.id);

/** A company name typed on site, for matching: case, and spaces inside or around, do not matter. */
export const normName = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

const VISIT = new Set(["방문", "필수", "투어"]);
const SHOWN = new Set(["photo", "video", "doc", "memo", "audio", "tiro"]);

/** "1/7" -> "0107-", the date part of a record id. */
export const idPrefix = (date: string) => {
  const [m, d] = date.split("/");
  return `${m.padStart(2, "0")}${d.padStart(2, "0")}-`;
};

/**
 * Does a record belong to that day's briefing? It does on the day it was made, and on the day of the
 * visit it was made for (a photo added the next morning, or in a rehearsal weeks before the trip).
 * A record made outside the trip that names no visit goes to the day its company is planned, else to
 * the nearest trip day, so nothing is ever left out of every briefing.
 * The relay has the same rule (gas/core.js, recordOnDay): change both. `seed` carries the schedule with
 * the team's changes on site already applied.
 */
export function recordOnDay(c: Pick<ReviewCapture, "id" | "member" | "scheduleId" | "companyId">, date: string, seed: Seed): boolean {
  const m = /^(\d{2})(\d{2})-/.exec(c.id);
  const made = m ? `${Number(m[1])}/${Number(m[2])}` : "";
  if (made === date) return true;
  const item = c.scheduleId ? seed.schedule.find((s) => s.id === c.scheduleId) : undefined;
  if (item) return item.date === date;
  const dates = tripDates(seed);
  if (!dates.length || dates.includes(made)) return false;
  if (c.companyId) {
    const co = [...seed.companies, ...(seed.tourCompanies ?? [])].find((x) => x.id === c.companyId);
    const team = seed.members.find((x) => x.id === c.member)?.team;
    const tourDay = co?.tour ? seed.tours?.[co.tour]?.date : undefined;
    const days = !co ? [] : co.tour ? (tourDay ? [tourDay] : []) : seed.schedule.filter((s) => (s.team === team || s.team === "전체" || s.team === "전원") && s.title === co.name).map((s) => s.date);
    if (days.length) return days.includes(date);
  }
  const k = made ? dateKey(made) : 0;
  return date === (k > dateKey(dates[dates.length - 1]) && k < 700 ? dates[dates.length - 1] : dates[0]);
}

/** Groups the day's records by team and company, in the order the teams visited. Pure: tested on its own. */
export function buildDay(seed: Seed, date: string, captures: ReviewCapture[], checkins: CheckinRow[], mine: Checks, meId: string | undefined, meTeam: string | undefined, evals: EvalRow[], seedFor?: (team: string) => Seed): ReviewDay {
  const teamOf = new Map(seed.members.map((m) => [m.id, m.team]));
  const everyCompany = [...seed.companies, ...(seed.tourCompanies ?? [])];
  const tourEntries = Object.entries(seed.tours ?? {});
  // The tour of a schedule item: by its number in the title, else the only tour of that day (the title may have been edited).
  const tourOf = (s: ScheduleItem) => {
    const byNo = tourEntries.find(([, t]) => t.no && s.title.includes(t.no))?.[0];
    if (byNo) return byNo;
    const sameDay = tourEntries.filter(([, t]) => t.date === s.date);
    return sameDay.length === 1 ? sameDay[0][0] : undefined;
  };
  // An added item only counts as visited once its time has come (a visit added for later is still a plan).
  const today = lvNow();
  const due = (s: ScheduleItem) => dateKey(date) < dateKey(today.date) || (date === today.date && toMinutes(s.start) <= today.minutes) || today.year < 2027;
  const loose: ReviewCapture[] = [];
  const teams = ["A", "B"].map((team) => {
    const members = new Set(seed.members.filter((m) => m.team === team).map((m) => m.id));
    const isMine = team === meTeam;
    const byCompany = new Map<string, Bundle>();
    const bySchedule = new Map<string, Bundle>();
    const dueAdded = new Set<Bundle>();
    const tours: TourDay[] = [];
    const tourBySchedule = new Map<string, TourDay>();
    // Tour stops are kept apart: a company also visited on its own keeps its own slide.
    const stops = new Map<string, { b: Bundle; tour: TourDay }>();
    // The other team's schedule with its own on-site changes (this phone only applies its own team's).
    // A planned visit taken off the schedule on site ("일정 빼기") stays in, as not visited; an item
    // added on site and then taken off, or a tour taken off, leaves no trace. A check-in on it still
    // counts: the team was there (one member checked in while another, offline, took it off).
    for (const s of daySchedule(seedFor?.(team) ?? seed, team, date, true)) {
      if (!VISIT.has(s.kind)) continue;
      const added = !!s.edited && !s.edited.from;
      if (s.cancelled && (added || s.kind === "투어")) continue;
      const a = teamArrival(checkins, isMine ? mine : {}, members, isMine ? meId : undefined, s.id);
      if (s.kind === "투어") {
        const tid = tourOf(s);
        if (!tid) continue;
        const tour: TourDay = { id: tid, title: s.title, scheduleId: s.id, start: s.start, minutes: s.minutes, arrive: a?.at, leave: a?.left, stops: [], records: [] };
        for (const c of (seed.tourCompanies ?? []).filter((x) => x.tour === tid)) {
          const b: Bundle = { team, company: c, booth: c.booth, start: s.start, planned: true, tour: tid, arrive: a?.at, records: [] };
          stops.set(c.id, { b, tour });
          tour.stops.push(b);
        }
        tours.push(tour);
        tourBySchedule.set(s.id, tour);
        continue;
      }
      let c = companyForItem(seed, s);
      let adhoc = false;
      // A visit added on site to a company not in the list still gets its slide (one per name, however it was typed).
      if (!c && added && s.kind === "방문") {
        const booth = boothOf(s.place);
        c = { id: `N-${normName(s.title)}`, status: "현장 추가", name: s.title.trim(), booth, hall: (booth ? s.place.replace(booth, "") : s.place).trim() || undefined };
        adhoc = true;
      }
      if (!c) continue;
      let b = byCompany.get(c.id);
      if (!b) {
        b = { team, company: c, booth: c.booth, start: s.start, planned: !added, added, adhoc, records: [] };
        byCompany.set(c.id, b);
      } else if (added) b.added = true;
      else {
        // The planned time wins over a visit added on site to the same company.
        b.planned = true;
        b.start = s.start;
      }
      if (added && due(s)) dueAdded.add(b);
      if (a && (!b.arrive || a.at < b.arrive)) {
        b.arrive = a.at;
        b.leave = a.left;
      }
      bySchedule.set(s.id, b);
    }
    const add = (c: Company, adhoc = false) => {
      let b = byCompany.get(c.id);
      if (!b) {
        b = { team, company: c, booth: c.booth, planned: false, adhoc, records: [] };
        byCompany.set(c.id, b);
      }
      return b;
    };
    // A tour stop takes a record made during its tour (half an hour either side); outside it, the company is a visit of its own.
    const stopAt = (id: string, at: number) => {
      const st = stops.get(id);
      if (!st) return undefined;
      const m = lvNow(at).minutes;
      const from = toMinutes(st.tour.start) - 30;
      return m >= from && m <= from + 60 + (st.tour.minutes || 180) ? st.b : undefined;
    };
    // A record that names a company by name only (picked on the map, or typed): the list's company of that name, else its own slide.
    const byName = (name: string, at: number) => {
      const k = normName(name);
      const hit = everyCompany.find((c) => normName(c.name) === k);
      const stop = hit ? stopAt(hit.id, at) : undefined;
      if (stop) return stop;
      const visit = [...byCompany.values()].find((b) => normName(b.company.name) === k);
      if (visit) return visit;
      if (hit) return add(hit);
      return add({ id: `N-${k}`, status: "현장 추가", name: name.trim() }, true);
    };
    for (const r of captures) {
      if (teamOf.get(r.member) !== team || !SHOWN.has(r.kind)) continue;
      const known = r.companyId ? everyCompany.find((x) => x.id === r.companyId) : undefined;
      let b: Bundle | undefined;
      if (known) {
        // Its own visit item first, then the tour it was made on, then the company's visit.
        const item = r.scheduleId ? bySchedule.get(r.scheduleId) : undefined;
        const stop = r.scheduleId ? tourBySchedule.get(r.scheduleId)?.stops.find((x) => x.company.id === known.id) : undefined;
        b = (item?.company.id === known.id ? item : undefined) ?? stop ?? stopAt(known.id, r.createdAt) ?? add(known);
      }
      else if (r.scheduleId) b = bySchedule.get(r.scheduleId);
      if (!b && r.scheduleId && tourBySchedule.has(r.scheduleId)) {
        // Made on the tour: the stop it names, else the tour itself.
        const tour = tourBySchedule.get(r.scheduleId)!;
        const k = r.companyName ? normName(r.companyName) : "";
        const stop = k ? tour.stops.find((x) => normName(x.company.name) === k) : undefined;
        (stop ? stop.records : tour.records).push(r);
        continue;
      }
      // Only records made without a schedule item (the map, a typed name): one made on lunch or a walk carries that item's title.
      if (!b && !r.scheduleId && r.companyName?.trim()) b = byName(r.companyName, r.createdAt);
      if (b) b.records.push(r);
      else loose.push(r);
    }
    // A company the team scored that day though it was not on this phone's plan.
    for (const e of evals) {
      if (e.team !== team || e.date !== date) continue;
      const c = seed.companies.find((x) => x.id === e.company);
      if (c) add(c);
    }
    const all = [...byCompany.values()];
    for (const b of all) b.records.sort((x, y) => x.createdAt - y.createdAt);
    for (const t of tours) t.records.sort((x, y) => x.createdAt - y.createdAt);
    const scored = (b: Bundle) => evals.some((e) => e.team === team && e.date === date && e.company === b.company.id);
    const seen = (b: Bundle) => !!b.arrive || b.records.length > 0 || scored(b) || dueAdded.has(b);
    // Visited first, in the order of the day (arrival, else first record, else the time written in the schedule), then the plan.
    const when = (b: Bundle) => (b.arrive ? lvNow(b.arrive).minutes : b.records[0] ? lvNow(b.records[0].createdAt).minutes : b.start ? toMinutes(b.start) : 24 * 60);
    const order = (x: Bundle, y: Bundle) => when(x) - when(y) || (x.start ?? "").localeCompare(y.start ?? "");
    const bundles = all.filter((b) => !b.tour && seen(b)).sort(order);
    const planned = all.filter((b) => b.planned && !b.tour).sort((x, y) => (x.start ?? "").localeCompare(y.start ?? ""));
    // A tour stop counts once it has a record or a score; the tour's check-in alone does not open every stop.
    for (const t of tours) t.stops = t.stops.filter((b) => b.records.length > 0 || scored(b)).sort((x, y) => (x.records[0]?.createdAt ?? 0) - (y.records[0]?.createdAt ?? 0));
    for (const t of tours) {
      const listed = new Set(t.stops.map((b) => b.company.id));
      t.stops.push(...(seed.tourCompanies ?? []).filter((c) => c.tour === t.id && !listed.has(c.id)).map((c) => ({ team, company: c, booth: c.booth, start: t.start, planned: true, tour: t.id, records: [] as ReviewCapture[] })));
    }
    return { team, bundles, planned, tours };
  });
  loose.sort((x, y) => x.createdAt - y.createdAt);
  return { teams, loose };
}

const fromLocal = (c: Capture): ReviewCapture => ({
  id: c.id, member: c.member, kind: c.kind, createdAt: c.createdAt, companyId: c.companyId, companyName: c.companyName, scheduleId: c.scheduleId,
  memo: c.memo, url: c.url, fileName: c.fileName, mime: c.mime, size: c.size, thumb: c.thumb, local: true,
});

/** The day's records: the relay's copy (kept for offline viewing) plus this phone's own unsent ones; refreshed every 20 seconds while open. */
const REFRESH_MS = 20_000;
export function useReview(date: string) {
  const { seed } = useApp();
  const seedRef = useRef(seed);
  seedRef.current = seed;
  const [captures, setCaptures] = useState<ReviewCapture[]>([]);
  const [edits, setEdits] = useState<ScheduleEdit[]>([]);
  const [at, setAt] = useState<number | undefined>();
  const [state, setState] = useState<"loading" | "ok" | "offline" | "error">("loading");
  // Only the newest request may change the screen (a slow answer for another date must not land on this one).
  const seq = useRef(0);
  useEffect(() => {
    setCaptures([]);
    setAt(undefined);
    setState("loading");
  }, [date]);
  const load = useCallback(async () => {
    const n = ++seq.current;
    const live = () => n === seq.current;
    const plan = seedRef.current;
    const prefix = idPrefix(date);
    const mineAll = await db.captures.filter((c) => (plan ? recordOnDay(c, date, plan) : c.id.startsWith(prefix)) && !isRehearsal(c.createdAt)).toArray();
    const cached = await getKv<{ at: number; captures: ReviewCapture[] } | null>(`review:${date}`, null);
    if (cached) cached.captures = cached.captures.filter((c) => !isRehearsal(c.createdAt));
    // Both teams' schedule changes cover every day: kept once, not per day.
    const keptEdits = await getKv<ScheduleEdit[]>("review:edits", []);
    if (!live()) return;
    // Records deleted on this phone stay out, even though the relay still has them.
    const gone = new Set(mineAll.filter((c) => c.deletedAt).map((c) => c.id));
    const mine = new Map(mineAll.filter((c) => !c.deletedAt).map((c) => [c.id, c]));
    const merge = (remote: ReviewCapture[]) => {
      const ids = new Set(remote.map((r) => r.id));
      // My own records: the copy on this phone has the latest memo and company; unsent ones are only here.
      const out = remote
        .filter((r) => !gone.has(r.id))
        .map((r) => {
          const m = mine.get(r.id);
          return m ? { ...r, memo: m.memo, companyId: m.companyId, companyName: m.companyName, thumb: r.thumb ?? m.thumb } : r;
        });
      for (const c of mine.values()) if (!ids.has(c.id) && SHOWN.has(c.kind)) out.push(c.state === "sent" ? { ...fromLocal(c), local: false } : fromLocal(c));
      return out;
    };
    if (cached) {
      setCaptures(merge(cached.captures));
      setAt(cached.at);
    } else setCaptures(merge([]));
    setEdits(keptEdits);
    if (!navigator.onLine) {
      setState("offline");
      return;
    }
    try {
      // Previews already kept are not sent again; they are taken from the copy on this phone.
      const kept = new Map((cached?.captures ?? []).filter((c) => c.thumb).map((c) => [c.id, c.thumb!]));
      const r = await call<{ captures: (ReviewCapture & { hasThumb?: boolean })[]; edits?: ScheduleEdit[] }>("review", { date, have: [...kept.keys()] });
      if (!live()) return;
      const fresh = r.captures.map(({ hasThumb, ...c }) => (c.thumb || !hasThumb ? c : { ...c, thumb: kept.get(c.id) }));
      const now = Date.now();
      const ed = Array.isArray(r.edits) ? r.edits : [];
      await setKv(`review:${date}`, { at: now, captures: fresh }).catch(() => undefined);
      await setKv("review:edits", ed).catch(() => undefined);
      if (!live()) return;
      setCaptures(merge(fresh));
      setEdits(ed);
      setAt(now);
      setState("ok");
    } catch {
      if (live()) setState("error");
    }
  }, [date]);
  useEffect(() => {
    void load();
    const look = () => {
      if (document.visibilityState === "visible") void load();
    };
    const t = window.setInterval(look, REFRESH_MS);
    // A record this phone has just saved or sent shows at once, and so does everything new on coming back.
    let soon: number | undefined;
    const off = onSyncChange(() => {
      window.clearTimeout(soon);
      soon = window.setTimeout(look, 800);
    });
    document.addEventListener("visibilitychange", look);
    window.addEventListener("online", look);
    return () => {
      window.clearInterval(t);
      window.clearTimeout(soon);
      off();
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("online", look);
    };
  }, [load]);
  return { captures, edits, at, state, reload: load };
}

/** A larger picture of a record (Drive's 1600 px preview), and for the admin a link to the file. */
export async function reviewFile(id: string) {
  return call<{ data?: string; view?: string }>("review.file", { id });
}
