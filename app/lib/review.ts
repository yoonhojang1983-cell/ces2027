// The evening briefing: the day's records of both teams, grouped by the company they belong to.
// The relay gives what members have sent; this phone adds its own records still waiting to be sent.
import { useCallback, useEffect, useRef, useState } from "react";
import { teamArrival, type Checks } from "./checkins";
import { db, getKv, setKv, type Capture } from "./db";
import { companyForItem, daySchedule } from "./plan";
import { call } from "./relay";
import type { CheckinRow, Company, EvalRow, Seed } from "./types";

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
  arrive?: number;
  leave?: number;
  records: ReviewCapture[];
}

export interface ReviewDay {
  teams: { team: string; bundles: Bundle[]; planned: Bundle[] }[];
  /** Records that name no company of the day. */
  loose: ReviewCapture[];
}

const VISIT = new Set(["방문", "필수", "투어"]);
const SHOWN = new Set(["photo", "video", "doc", "memo", "tiro"]);

/** "1/7" -> "0107-", the date part of a record id. */
export const idPrefix = (date: string) => {
  const [m, d] = date.split("/");
  return `${m.padStart(2, "0")}${d.padStart(2, "0")}-`;
};

/** Groups the day's records by team and company, in the order the teams visited. Pure: tested on its own. */
export function buildDay(seed: Seed, date: string, captures: ReviewCapture[], checkins: CheckinRow[], mine: Checks, meId: string | undefined, meTeam: string | undefined, evals: EvalRow[]): ReviewDay {
  const teamOf = new Map(seed.members.map((m) => [m.id, m.team]));
  const loose: ReviewCapture[] = [];
  const teams = ["A", "B"].map((team) => {
    const members = new Set(seed.members.filter((m) => m.team === team).map((m) => m.id));
    const isMine = team === meTeam;
    const byCompany = new Map<string, Bundle>();
    const bySchedule = new Map<string, Bundle>();
    for (const s of daySchedule(seed, team, date)) {
      if (!VISIT.has(s.kind)) continue;
      const c = companyForItem(seed, s);
      if (!c) continue;
      const a = teamArrival(checkins, isMine ? mine : {}, members, isMine ? meId : undefined, s.id);
      let b = byCompany.get(c.id);
      if (!b) {
        b = { team, company: c, booth: c.booth, start: s.start, planned: true, records: [] };
        byCompany.set(c.id, b);
      }
      if (a && (!b.arrive || a.at < b.arrive)) {
        b.arrive = a.at;
        b.leave = a.left;
      }
      bySchedule.set(s.id, b);
    }
    const add = (c: Company) => {
      let b = byCompany.get(c.id);
      if (!b) {
        b = { team, company: c, booth: c.booth, planned: false, records: [] };
        byCompany.set(c.id, b);
      }
      return b;
    };
    for (const r of captures) {
      if (teamOf.get(r.member) !== team || !SHOWN.has(r.kind)) continue;
      const known = r.companyId ? seed.companies.find((x) => x.id === r.companyId) : undefined;
      const b = known ? add(known) : r.scheduleId ? bySchedule.get(r.scheduleId) : undefined;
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
    const seen = (b: Bundle) => !!b.arrive || b.records.length > 0 || evals.some((e) => e.team === team && e.date === date && e.company === b.company.id);
    // Visited first, in the order of arrival (or of the first record), then the plan.
    const when = (b: Bundle) => b.arrive ?? b.records[0]?.createdAt ?? Number.MAX_SAFE_INTEGER;
    const bundles = all.filter(seen).sort((x, y) => when(x) - when(y) || (x.start ?? "").localeCompare(y.start ?? ""));
    const planned = all.filter((b) => b.planned).sort((x, y) => (x.start ?? "").localeCompare(y.start ?? ""));
    return { team, bundles, planned };
  });
  loose.sort((x, y) => x.createdAt - y.createdAt);
  return { teams, loose };
}

const fromLocal = (c: Capture): ReviewCapture => ({
  id: c.id, member: c.member, kind: c.kind, createdAt: c.createdAt, companyId: c.companyId, companyName: c.companyName, scheduleId: c.scheduleId,
  memo: c.memo, url: c.url, fileName: c.fileName, mime: c.mime, size: c.size, thumb: c.thumb, local: true,
});

/** The day's records: the relay's copy (kept for offline viewing) plus this phone's own unsent ones; refreshed every minute while open. */
export function useReview(date: string) {
  const [captures, setCaptures] = useState<ReviewCapture[]>([]);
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
    const prefix = idPrefix(date);
    const mineAll = await db.captures.filter((c) => c.id.startsWith(prefix)).toArray();
    const cached = await getKv<{ at: number; captures: ReviewCapture[] } | null>(`review:${date}`, null);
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
    if (!navigator.onLine) {
      setState("offline");
      return;
    }
    try {
      // Previews already kept are not sent again; they are taken from the copy on this phone.
      const kept = new Map((cached?.captures ?? []).filter((c) => c.thumb).map((c) => [c.id, c.thumb!]));
      const r = await call<{ captures: (ReviewCapture & { hasThumb?: boolean })[] }>("review", { date, have: [...kept.keys()] });
      if (!live()) return;
      const fresh = r.captures.map(({ hasThumb, ...c }) => (c.thumb || !hasThumb ? c : { ...c, thumb: kept.get(c.id) }));
      const now = Date.now();
      await setKv(`review:${date}`, { at: now, captures: fresh }).catch(() => undefined);
      if (!live()) return;
      setCaptures(merge(fresh));
      setAt(now);
      setState("ok");
    } catch {
      if (live()) setState("error");
    }
  }, [date]);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [load]);
  return { captures, at, state, reload: load };
}

/** A larger picture of a record (Drive's 1600 px preview), and for the admin a link to the file. */
export async function reviewFile(id: string) {
  return call<{ data?: string; view?: string }>("review.file", { id });
}
