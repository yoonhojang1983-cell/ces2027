import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getKv, setKv, wipeDevice } from "./db";
import { call, RelayError } from "./relay";
import { flush, onSyncChange, startSync, syncState, type SyncState } from "./sync";
import type { MapBase, Member, News, Seed } from "./types";

export interface Settings {
  scale: 1 | 1.15 | 1.3;
  contrast: boolean;
  share: boolean; // location sharing consent
  shareMode: "day" | "24h";
  sharePaused: boolean;
  shareSince: number; // when sharing was last switched on; positions sent before a switch-off are refused
  shareAsked: boolean; // the first-run consent question was answered (yes or no)
  haptics: boolean; // short vibration on each touch
}
const defaultSettings: Settings = { scale: 1, contrast: false, share: false, shareMode: "24h", sharePaused: false, shareSince: 0, shareAsked: false, haptics: true };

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
  memberName: (id: string) => string;
  /** The relay no longer accepts this device's session (expired or revoked): sign in again, records stay. */
  relogin: boolean;
  /** Show a notice as confirmed at once; the confirmation itself goes through the send queue. */
  ackLocal: (id: string) => void;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Member | null>(null);
  const [seed, setSeed] = useState<Seed | null>(null);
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
      setNews(await getKv<News | null>("news", null));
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
    const r = await call<News>("news").catch((e: unknown) => {
      if (e instanceof RelayError && e.code === "auth") setRelogin(true);
      throw e;
    });
    const n: News = { now: r.now, notices: r.notices, locations: r.locations, checkins: r.checkins };
    // Colleagues' positions and SOS positions stay in memory only, never in the device database.
    await setKv("news", { ...n, locations: [], notices: n.notices.map(({ pos: _pos, ...rest }) => rest) });
    setNews(n);
  }, []);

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
    () => ({ ready, me, seed, base, news, sync, online, settings, setSettings, signedIn, signOut, refreshSeed, refreshNews, memberName, relogin, ackLocal }),
    [ready, me, seed, base, news, sync, online, settings, setSettings, signedIn, signOut, refreshSeed, refreshNews, memberName, relogin, ackLocal],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
