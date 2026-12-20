import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Icon } from "./components/Icon";
import { toast, ToastHost } from "./components/ui";
import { openedAsApp } from "./lib/install";
import { useLocationShare } from "./lib/location";
import { NavCtx, type Nav, type Overlay, type Tab } from "./lib/nav";
import { AppProvider, useApp } from "./lib/store";
import { Companies, CompanySheet } from "./screens/Companies";
import { Consent } from "./screens/Consent";
import { Install } from "./screens/Install";
import { Cards, Interpret } from "./screens/Interpret";
import { Login } from "./screens/Login";
import { MapView } from "./screens/MapView";
import { Notices } from "./screens/Notices";
import { Record } from "./screens/Record";
import { Settings } from "./screens/Settings";
import { Sos } from "./screens/Sos";
import { sendSentence, Summary } from "./screens/Summary";
import { Today } from "./screens/Today";
import { APP_NEWS, APP_VERSION } from "./version";

export type Updates = ReturnType<typeof useUpdates>;
const UpdateCtx = createContext<Updates | null>(null);

export default function App() {
  // The service worker is registered on every screen, the install page included.
  const updates = useUpdates();
  return (
    <AppProvider>
      <UpdateCtx.Provider value={updates}>
        <Gate />
      </UpdateCtx.Provider>
      <ToastHost />
    </AppProvider>
  );
}

function Gate() {
  const { ready, me, relogin, settings } = useApp();
  const [browse, setBrowse] = useState(() => openedAsApp() || sessionStorage.getItem("browse") === "1");
  if (!browse) {
    return (
      <Install
        onOpen={() => {
          sessionStorage.setItem("browse", "1");
          setBrowse(true);
        }}
      />
    );
  }
  if (!ready) return null;
  if (!me) return <Login />;
  if (relogin) return <Login again />;
  if (!settings.shareAsked) return <Consent />;
  return <Shell />;
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "today", label: "오늘", icon: "today" },
  { id: "map", label: "지도", icon: "map" },
  { id: "record", label: "기록", icon: "plus" },
  { id: "companies", label: "기업", icon: "company" },
  { id: "summary", label: "정리", icon: "notes" },
];

// Updates apply by themselves: no prompt, no reinstall. A new version found while the app is
// starting is applied at once; one found later waits until the app goes to the background, so a
// half-typed memo is never lost. "새 버전 확인" in Settings applies it at once.
const BOOT = Date.now();
function useUpdates() {
  const [news, setNews] = useState("");
  const [checking, setChecking] = useState<"" | "latest" | "busy" | "fail" | "none">("");
  const reg = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const now = useRef(false); // the member pressed "새 버전 확인"
  const {
    needRefresh: [need, setNeed],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, r) {
      reg.current = r;
      if (!r) return;
      const look = () => {
        if (navigator.onLine) void r.update().catch(() => undefined);
      };
      setInterval(look, 30 * 60_000);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") look();
      });
    },
  });
  useEffect(() => {
    if (!need) return;
    const go = () => {
      sessionStorage.setItem("updated", "1");
      void updateServiceWorker(true);
    };
    if (now.current || document.hidden || Date.now() - BOOT < 20_000) return go();
    const onHide = () => {
      if (document.hidden) go();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [need, updateServiceWorker]);
  useEffect(() => {
    // Say once, after the switch, what changed.
    if (sessionStorage.getItem("updated") !== "1") return;
    sessionStorage.removeItem("updated");
    setNews(`v${APP_VERSION} · ${APP_NEWS}`);
    setTimeout(() => toast(`새 버전으로 바뀌었어요 (v${APP_VERSION} · ${APP_NEWS})`), 800);
  }, []);
  const check = useCallback(async () => {
    const r = reg.current;
    if (!r) return setChecking("none"); // no service worker (development screen, or the browser blocks it)
    if (!navigator.onLine) return setChecking("fail");
    setChecking("busy");
    now.current = true;
    try {
      await r.update();
      if (r.waiting) {
        setNeed(true);
        if (need) void updateServiceWorker(true);
        return setChecking("");
      }
      const w = r.installing;
      if (!w) {
        now.current = false;
        return setChecking("latest");
      }
      w.addEventListener("statechange", () => {
        if (w.state === "redundant") setChecking("fail");
      });
    } catch {
      now.current = false;
      setChecking("fail");
    }
  }, [need, setNeed, updateServiceWorker]);
  return { need, news, check, checking };
}

function Shell() {
  const { news, sync, online } = useApp();
  const [tab, setTab] = useState<Tab>("today");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [mapFocus, setMapFocus] = useState<Nav["mapFocus"]>(null);
  const [recordTarget, setRecordTarget] = useState<Nav["recordTarget"]>(null);
  const shareStatus = useLocationShare();
  const up = useContext(UpdateCtx)!;

  // The phone's back button closes an open sheet instead of leaving the app.
  const pushed = useRef(false);
  useEffect(() => {
    if (overlay && !pushed.current) {
      history.pushState({ overlay: true }, "");
      pushed.current = true;
    } else if (!overlay && pushed.current) {
      pushed.current = false;
      if (history.state?.overlay) history.back();
    }
  }, [overlay]);
  useEffect(() => {
    const pop = () => {
      if (!pushed.current) return;
      pushed.current = false;
      setOverlay(null);
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  // Links shared from other apps (Tiro "공유") arrive as ?share=1&url=…
  const shared = useMemo(() => {
    const p = new URLSearchParams(location.search);
    if (!p.has("share")) return null;
    const text = p.get("text") ?? "";
    const url = p.get("url") || text.match(/https?:\/\/\S+/)?.[0] || "";
    return { url, text: text.replace(url, "").trim(), title: p.get("title") ?? "" };
  }, []);
  useEffect(() => {
    if (shared) {
      setTab("record");
      history.replaceState(null, "", `${import.meta.env.BASE_URL}?app=1`);
    }
  }, [shared]);

  const nav: Nav = useMemo(
    () => ({
      tab,
      setTab,
      open: setOverlay,
      showOnMap: (booth, hall) => {
        setOverlay(null);
        setMapFocus({ booth, hall });
        setTab("map");
      },
      record: (companyId, scheduleId) => {
        setOverlay(null);
        setRecordTarget({ companyId, scheduleId });
        setTab("record");
      },
      mapFocus,
      recordTarget,
      shareStatus,
    }),
    [tab, mapFocus, recordTarget, shareStatus],
  );

  const unread = (news?.notices ?? []).filter((n) => !n.acked).length;
  const close = () => setOverlay(null);

  return (
    <NavCtx.Provider value={nav}>
      <div className="flex min-h-dvh flex-col">
        <header className="safe-top sticky top-0 z-30 border-b border-line bg-white">
          {/* Fixed pixel sizes: the bar must fit a 360px phone at every text size. */}
          <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2 text-[17px]">
            <button onClick={() => setOverlay({ kind: "interpret" })} className="flex h-[52px] items-center gap-1 whitespace-nowrap rounded-2xl bg-paper px-[10px] font-bold text-navy">
              <Icon name="translate" size={22} /> 통역
            </button>
            <button onClick={() => setOverlay({ kind: "notices" })} className="relative flex h-[52px] items-center gap-1 whitespace-nowrap rounded-2xl bg-paper px-[10px] font-bold text-navy" aria-label={unread ? `공지, 확인 안 한 공지 ${unread}개` : "공지"}>
              <Icon name="message" size={22} /> 공지
              {unread > 0 && <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-alert px-1 text-[14px] text-white">{unread}</span>}
            </button>
            <span className="flex-1" />
            <button onClick={() => setOverlay({ kind: "settings" })} className="flex h-[52px] w-[48px] items-center justify-center rounded-2xl text-muted" aria-label="설정">
              <Icon name="gear" size={24} />
            </button>
            <button onClick={() => setOverlay({ kind: "sos" })} className="flex h-[52px] items-center whitespace-nowrap rounded-2xl bg-alert px-[14px] font-bold text-white" aria-label="SOS 긴급 연락">
              SOS
            </button>
          </div>
          {(sync.captures > 0 || sync.waiting > 0 || !online) && (
            <p className={`m-0 px-4 pb-2 text-center text-[0.9rem] ${sync.waiting && !online ? "text-alert" : "text-muted"}`}>
              {sendSentence(sync.waiting, sync.sent, online, sync.originals)}
            </p>
          )}
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-3 pb-36 pt-4">
          {tab === "today" && <Today />}
          {tab === "map" && <MapView />}
          {tab === "record" && <Record shared={shared} />}
          {tab === "companies" && <Companies />}
          {tab === "summary" && <Summary />}
          <button onClick={up.check} className="mx-auto mt-6 block min-h-[3rem] px-4 text-[0.85rem] text-muted">
            v{APP_VERSION} · 새 버전 확인
            {up.checking === "latest" && " — 지금이 최신 버전이에요"}
            {up.checking === "busy" && " — 확인하는 중"}
            {up.need && " — 새 버전으로 바꾸는 중"}
            {up.checking === "fail" && " — 확인하지 못했어요(인터넷 확인)"}
            {up.checking === "none" && " — 아이콘으로 연 앱에서 확인해 주세요"}
          </button>
        </main>

        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white" aria-label="주 메뉴">
          <ul className="mx-auto m-0 grid max-w-5xl list-none grid-cols-5 p-0">
            {TABS.map((t) =>
              t.id === "record" ? (
                <li key={t.id} className="flex justify-center">
                  <button
                    onClick={() => nav.record()}
                    className={`-mt-6 flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full font-bold shadow-lg ${tab === t.id ? "bg-deep text-amber" : "bg-navy text-white"}`}
                    aria-current={tab === t.id ? "page" : undefined}
                  >
                    <Icon name="plus" size={28} />
                    <span className="text-[14px]">기록</span>
                  </button>
                </li>
              ) : (
                <li key={t.id}>
                  <button
                    onClick={() => setTab(t.id)}
                    className={`flex min-h-[64px] w-full flex-col items-center justify-center gap-0.5 font-bold ${tab === t.id ? "text-navy" : "text-muted"}`}
                    aria-current={tab === t.id ? "page" : undefined}
                  >
                    <Icon name={t.icon} size={24} />
                    <span className="text-[15px]">{t.label}</span>
                  </button>
                </li>
              ),
            )}
          </ul>
        </nav>
      </div>

      {overlay?.kind === "interpret" && <Interpret onClose={close} openCards={() => setOverlay({ kind: "cards" })} />}
      {overlay?.kind === "cards" && <Cards onClose={close} start={overlay.card} />}
      {overlay?.kind === "notices" && <Notices onClose={close} />}
      {overlay?.kind === "sos" && <Sos onClose={close} />}
      {overlay?.kind === "settings" && <Settings onClose={close} update={up} />}
      {overlay?.kind === "company" && <CompanySheet id={overlay.id} onClose={close} />}
    </NavCtx.Provider>
  );
}
