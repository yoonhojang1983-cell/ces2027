import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { db, getKv, setKv, wipeDevice } from "./db";
import { toast } from "../components/ui";
import { call, RelayError } from "./relay";
import { flush, onSyncChange, startSync, syncState, type SyncState } from "./sync";
import { applyEdits, otherSchedule } from "./edits";
import { mapsComplete } from "./ces";
import { forgetExhibitors, type ExPack } from "./exhibitors";
import { keptDocs, syncDocs, type DocState } from "./docs";
import { settledEvals } from "./evals";
import { enqueue, uid } from "./sync";
import type { EvalRow, PickRow, MapBase, Member, News, OfficialMap, ScheduleEdit, Seed, TripDoc } from "./types";

export interface Settings {
  scale: 1 | 1.15 | 1.3;
  contrast: boolean;
  share: boolean; // location sharing consent
  shareMode: "day" | "24h";
  sharePaused: boolean;
  shareSince: number; // when sharing was last switched on; positions sent before a switch-off are refused
  shareAsked: boolean; // the first-run consent question was answered (yes or no)
  haptics: boolean; // short vibration on each touch
  fullscreen: boolean; // phones and tablets: full screen by default
}
const defaultSettings: Settings = { scale: 1, contrast: false, share: false, shareMode: "24h", sharePaused: false, shareSince: 0, shareAsked: false, haptics: true, fullscreen: true };

interface Ctx {
  ready: boolean;
  me: Member | null;
  seed: Seed | null;
  base: MapBase | null;
  news: News | null;
  sync: SyncState;
  online: boolean;
  settings: Settings;
  setSettings: (s: Partial<Settings>) => Promise<void>;
  signedIn: (token: string, member: Member) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSeed: () => Promise<void>;
  refreshNews: () => Promise<void>;
  /** Company photos kept on this device (company id → small WebP data URL). */
  photos: Record<string, string>;
  /** The official CES campus maps kept on this device (empty until downloaded). */
  maps: OfficialMap[];
  /** "busy" while the maps are downloading, "failed" after a failed try (retryMaps tries again). */
  mapsState: "idle" | "busy" | "failed";
  /** Tries every package again that is not here yet (maps, trip documents). */
  retryMaps: () => void;
  /** The trip documents kept on this device, as they are here (id → description), and how the download of each stands. */
  docs: Record<string, TripDoc>;
  docsState: Record<string, DocState>;
  memberName: (id: string) => string;
  /** The relay no longer accepts this device's session (expired or revoked): sign in again, records stay. */
  relogin: boolean;
  /** Show a notice as confirmed at once; the confirmation itself goes through the send queue. */
  ackLocal: (id: string) => void;
  /** The schedule as planned, before changes made on site. */
  planSeed: Seed | null;
  /** The other team and its schedule with the changes made on site, to look at only. */
  otherTeam: { team: string; seed: Seed } | null;
  /** Change, add, cancel or reset a schedule item for my team (shown at once, sent through the queue). */
  editPlan: (e: Omit<ScheduleEdit, "id" | "scope" | "by" | "at">) => Promise<void>;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Member | null>(null);
  const [seed, setSeed] = useState<Seed | null>(null); // as planned
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const [maps, setMaps] = useState<OfficialMap[]>([]);
  const [mapsState, setMapsState] = useState<"idle" | "busy" | "failed">("idle");
  const [docs, setDocs] = useState<Record<string, TripDoc>>({});
  const [docsState, setDocsState] = useState<Record<string, DocState>>({});
  // Bumped when the app comes back to the front (or on "다시 받기"), so a package that failed
  // or had not reached the relay yet is tried again; a stored current package is not fetched again.
  const [packTick, setPackTick] = useState(0);
  const retryMaps = useCallback(() => setPackTick((t) => t + 1), []);
  useEffect(() => {
    const f = () => document.visibilityState === "visible" && setPackTick((t) => t + 1);
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  const [mine, setMine] = useState<ScheduleEdit[]>([]); // my changes not yet seen back from the relay
  const [base, setBase] = useState<MapBase | null>(null);
  const [news, setNews] = useState<News | null>(null);
  const [sync, setSync] = useState<SyncState>({ waiting: 0, captures: 0, sent: 0, originals: 0 });
  const [online, setOnline] = useState(navigator.onLine);
  const [settings, setSettingsState] = useState<Settings>(defaultSettings);
  const [relogin, setRelogin] = useState(false);

  useEffect(() => {
    (async () => {
      setMe(await getKv<Member | null>("me", null));
      setSeed(await getKv<Seed | null>("seed", null));
      setPhotos((await getKv<{ v: string; map: Record<string, string> } | null>("photos", null))?.map ?? {});
      setMaps((await getKv<{ v: string; list: OfficialMap[] } | null>("maps", null))?.list ?? []);
      setDocs(await keptDocs());
      setNews(await getKv<News | null>("news", null));
      setMine(await getKv<ScheduleEdit[]>("myEdits", []));
      const saved = await getKv<Partial<Settings>>("settings", {});
      // Devices that switched sharing on before the consent step existed have already answered.
      setSettingsState({ ...defaultSettings, ...saved, shareAsked: saved.shareAsked ?? saved.share === true });
      setSync(await syncState());
      setReady(true);
    })();
    fetch(`${import.meta.env.BASE_URL}map/base.json`)
      .then((r) => r.json())
      .then(setBase)
      .catch(() => undefined);
    const on = () => setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    const off = onSyncChange(async () => setSync(await syncState()));
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
      off();
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--scale", String(settings.scale));
    document.documentElement.classList.toggle("contrast", settings.contrast);
  }, [settings]);

  const setSettings = useCallback(async (s: Partial<Settings>) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...s };
      void setKv("settings", next);
      return next;
    });
  }, []);

  const refreshSeed = useCallback(async () => {
    const r = await call<{ seed: Seed }>("seed");
    await setKv("seed", r.seed);
    await setKv("seedAt", Date.now());
    setSeed(r.seed);
  }, []);

  // Company photos come as one package, downloaded once and again only when the admin changes them
  // (the seed carries its version), so the hourly seed check stays small on roaming data.
  useEffect(() => {
    const v = seed?.photosV;
    if (!ready || !me || !v || !navigator.onLine) return;
    let gone = false;
    void (async () => {
      if ((await getKv<{ v: string } | null>("photos", null))?.v === v) return;
      const r = await call<{ photos: Record<string, string>; v?: string }>("photos").catch(() => null);
      // An empty answer, or one from another version than the seed names, means the package has
      // not reached the relay yet: try again next time.
      if (!r || gone || !Object.keys(r.photos ?? {}).length || (r.v && r.v !== v)) return;
      await setKv("photos", { v, map: r.photos });
      setPhotos(r.photos);
    })();
    return () => {
      gone = true;
    };
  }, [ready, me, seed?.photosV, online, packTick]);

  // The full CES exhibitor directory (about 300 KB), same rule: once per version, searched in the
  // add-a-booth sheet. Kept only in the device store, never in React state.
  useEffect(() => {
    const v = seed?.exhibitorsV;
    if (!ready || !me || !v || !navigator.onLine) return;
    let gone = false;
    void (async () => {
      if ((await getKv<{ v: string } | null>("exhibitors", null))?.v === v) return;
      const r = await call<{ exhibitors: ExPack; v?: string }>("exhibitors").catch(() => null);
      const ok = r && r.v === v && r.exhibitors && Array.isArray(r.exhibitors.rows) && r.exhibitors.rows.length > 0 && r.exhibitors.rows.every((x) => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "string");
      if (!ok || gone) return;
      await setKv("exhibitors", { v, data: r.exhibitors });
      forgetExhibitors();
    })();
    return () => {
      gone = true;
    };
  }, [ready, me, seed?.exhibitorsV, online, packTick]);

  // The official campus maps follow the same rule (about 1.5 MB, once per version).
  useEffect(() => {
    const v = seed?.mapsV;
    if (!ready || !me || !v || !navigator.onLine) return;
    let gone = false;
    void (async () => {
      if ((await getKv<{ v: string } | null>("maps", null))?.v === v) return;
      setMapsState("busy");
      const r = await call<{ maps: OfficialMap[]; v?: string }>("maps").catch(() => null);
      if (gone) return;
      // Kept only whole and of the version the seed names; otherwise the stored copy stays in use.
      if (!r || !mapsComplete(r.maps) || (r.v && r.v !== v)) {
        setMapsState("failed");
        return;
      }
      try {
        await setKv("maps", { v, list: r.maps });
      } catch {
        setMapsState("failed"); // no room on the device
        return;
      }
      setMaps(r.maps);
      setMapsState("idle");
    })();
    return () => {
      gone = true;
    };
  }, [ready, me, seed?.mapsV, online, packTick]);

  // The trip documents (about 4 MB each), same rule.
  const docsKey = (seed?.docs ?? []).map((d) => d.id + d.v).join();
  useEffect(() => {
    if (!ready || !me || !seed || !navigator.onLine) return;
    let gone = false;
    void syncDocs(
      seed.docs ?? [],
      (id, s) => {
        setDocsState(({ [id]: _old, ...rest }) => (s ? { ...rest, [id]: s } : rest));
        if (!s) void keptDocs().then(setDocs); // also when the connection dropped right after it was stored
      },
      () => gone,
    ).catch(() => !gone && setDocsState(Object.fromEntries((seed.docs ?? []).map((d) => [d.id, "failed" as const])))); // the device's own store failed
    return () => {
      gone = true;
    };
  }, [ready, me, docsKey, !!seed, online, packTick]);

  // The admin's schedule and company changes reach phones by themselves: when the app opens or
  // comes back to the front, the seed is fetched again if the copy here is over an hour old.
  useEffect(() => {
    if (!ready || !me) return;
    const look = async () => {
      if (!navigator.onLine || document.visibilityState !== "visible") return;
      if (Date.now() - (await getKv<number>("seedAt", 0)) < 60 * 60_000) return;
      await refreshSeed().catch(() => undefined);
    };
    void look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("online", look);
    const t = window.setInterval(look, 15 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("online", look);
      window.clearInterval(t);
    };
  }, [ready, me, refreshSeed]);

  const refreshNews = useCallback(async () => {
    const asked = Date.now();
    const r = await call<News>("news").catch((e: unknown) => {
      if (e instanceof RelayError && e.code === "auth") setRelogin(true);
      throw e;
    });
    const n: News = { now: r.now, notices: r.notices, locations: r.locations, checkins: r.checkins, edits: r.edits ?? [], otherEdits: r.otherEdits ?? [], evals: r.evals ?? [], picks: r.picks ?? [] };
    // Colleagues' positions and SOS positions stay in memory only, never in the device database.
    await setKv("news", { ...n, locations: [], notices: n.notices.map(({ pos: _pos, ...rest }) => rest) });
    setNews(n);
    // Changes the relay now has are no longer "mine": drop them from the local list.
    const seen = new Set((n.edits ?? []).map((e) => e.id));
    // A change no longer in the send queue that the relay does not have was refused: drop it too.
    const queued = new Set((await db.outbox.toArray()).filter((o) => o.action === "plan.edit").map((o) => String(o.payload.id)));
    const stored = await getKv<ScheduleEdit[]>("myEdits", []);
    const refused = new Set(stored.filter((e) => !seen.has(e.id) && !queued.has(e.id) && Date.now() - e.at > 60_000).map((e) => e.id));
    if (refused.size) toast("일정 변경을 우리 조에 보내지 못해 이 폰에서 뺐어요. 다시 고쳐 주세요.");
    setMine((m) => {
      const left = m.filter((e) => !seen.has(e.id) && !refused.has(e.id));
      if (left.length !== m.length) void setKv("myEdits", left);
      return left;
    });
    // Re-scores saved here that the relay has settled (matched by save id), read and written in one go
    // so a save made meanwhile is not lost.
    await db.transaction("rw", db.kv, async () => {
      const local = await getKv<Record<string, EvalRow>>("evalsLocal", {});
      const keep = settledEvals(local, n.evals ?? [], asked);
      if (Object.keys(keep).length !== Object.keys(local).length) await setKv("evalsLocal", keep);
      const pl = await getKv<Record<string, PickRow>>("picksLocal", {});
      const pk = settledEvals(pl, n.picks ?? [], asked);
      if (Object.keys(pk).length !== Object.keys(pl).length) await setKv("picksLocal", pk);
    });
  }, []);

  const editPlan = useCallback(
    async (e: Omit<ScheduleEdit, "id" | "scope" | "by" | "at">) => {
      if (!me) return;
      const row: ScheduleEdit = { ...e, id: uid(), scope: me.team, by: me.id, at: Date.now() };
      setMine((m) => {
        const next = [...m, row];
        void setKv("myEdits", next);
        return next;
      });
      const { scope: _s, by: _b, at: _a, ...payload } = row;
      await enqueue("plan.edit", payload, "일정 변경");
    },
    [me],
  );

  // Every screen sees the schedule with the team's changes applied.
  const merged = useMemo(() => {
    if (!seed || !me) return seed;
    // My own changes not yet back from the relay come last, whatever this phone's clock says.
    const relay = news?.edits ?? [];
    const top = relay.reduce((t, e) => Math.max(t, e.at), 0);
    const all = [...relay, ...mine.map((e, i) => ({ ...e, at: Math.max(e.at, top + 1 + i) }))];
    return all.length ? { ...seed, schedule: applyEdits(seed.schedule, all, me.team, new Set(mine.map((e) => e.id))) } : seed;
  }, [seed, me, news?.edits, mine]);

  const otherTeam = useMemo(() => {
    const team = seed?.members.find((m) => m.team && m.team !== me?.team)?.team;
    return seed && me && team ? { team, seed: { ...seed, schedule: otherSchedule(seed.schedule, news?.otherEdits ?? [], team) } } : null;
  }, [seed, me, news?.otherEdits]);

  const ackLocal = useCallback((id: string) => {
    setNews((n) => {
      if (!n) return n;
      const next = { ...n, notices: n.notices.map((x) => (x.id === id ? { ...x, acked: true } : x)) };
      void setKv("news", { ...next, locations: [], notices: next.notices.map(({ pos: _pos, ...rest }) => rest) });
      return next;
    });
  }, []);

  const signedIn = useCallback(
    async (token: string, member: Member) => {
      const prev = await getKv<Member | null>("me", null);
      // Records on this device belong to its member; another person must not take them over.
      if (prev && prev.id !== member.id) throw new RelayError("other_member");
      await setKv("token", token);
      await setKv("me", member);
      setMe(member);
      setRelogin(false);
      void flush();
      await refreshSeed().catch(() => undefined);
      await refreshNews().catch(() => undefined);
    },
    [refreshSeed, refreshNews],
  );

  const signOut = useCallback(async () => {
    // End the session on the relay too; offline, it simply expires (or the admin revokes it).
    await call("logout").catch(() => undefined);
    await wipeDevice();
    location.reload();
  }, []);

  // Start sending once someone is signed in; check news every 60 s while the screen is visible.
  useEffect(() => {
    if (!me) return;
    startSync();
    const tick = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void refreshNews().catch(() => undefined);
    };
    tick();
    const t = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [me, refreshNews]);

  const memberName = useCallback(
    (id: string) => {
      const m = seed?.members.find((x) => x.id === id);
      return m ? `${m.name} ${m.title}` : id;
    },
    [seed],
  );

  const value = useMemo(
    () => ({ ready, me, seed: merged, planSeed: seed, otherTeam, base, news, sync, online, settings, setSettings, signedIn, signOut, refreshSeed, refreshNews, memberName, relogin, ackLocal, editPlan, photos, maps, mapsState, retryMaps, docs, docsState }),
    [ready, me, merged, seed, otherTeam, base, news, sync, online, settings, setSettings, signedIn, signOut, refreshSeed, refreshNews, memberName, relogin, ackLocal, editPlan, photos, maps, mapsState, retryMaps, docs, docsState],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
