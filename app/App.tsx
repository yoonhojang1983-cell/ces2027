import { Amenities } from "./screens/Amenities";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { Icon } from "./components/Icon";
import { toast, ToastHost } from "./components/ui";
import { openedAsApp } from "./lib/install";
import { haptic, installTapHaptics, setHaptics } from "./lib/haptic";
import { useLocationShare } from "./lib/location";
import { NavCtx, type Nav, type Overlay, type PlanView, type Tab } from "./lib/nav";
import { AppProvider, useApp } from "./lib/store";
import { Companies, CompanySheet } from "./screens/Companies";
import { Consent } from "./screens/Consent";
import { Install } from "./screens/Install";
import { Cards, Interpret } from "./screens/Interpret";
import { Login } from "./screens/Login";
import { Home, MatesSheet } from "./screens/Home";
import { Notices } from "./screens/Notices";
import { Record } from "./screens/Record";
import { Settings } from "./screens/Settings";
import { Sos } from "./screens/Sos";
import { sendSentence, Summary } from "./screens/Summary";
import { Plan, RouteMapFull } from "./screens/Plan";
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
  useEffect(() => setHaptics(settings.haptics !== false), [settings.haptics]);
  useEffect(() => installTapHaptics(), []);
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
  { id: "home", label: "홈", icon: "home" },
  { id: "plan", label: "일정", icon: "route" },
  { id: "record", label: "기록", icon: "plus" },
  { id: "companies", label: "기업", icon: "company" },
  { id: "summary", label: "기록함", icon: "notes" },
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

/** A header control: icon over a short label, on a glass tile that lights up when pressed. */
function HeadButton({ icon, label, onClick, badge = 0, aria }: { icon: string; label: string; onClick: () => void; badge?: number; aria?: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={aria ?? label}
      className="relative flex h-[52px] w-[52px] flex-col items-center justify-center rounded-[16px] bg-white/[0.07] text-white/90 ring-1 ring-white/[0.12] active:bg-white/[0.16]"
    >
      <Icon name={icon} size={21} />
      <span className="mt-[2px] text-[11px] font-semibold leading-none text-white/75">{label}</span>
      {badge > 0 && (
        <span className="num absolute -right-[5px] -top-[5px] flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-ember px-1 text-[12px] font-bold text-white ring-2 ring-night">{badge}</span>
      )}
    </button>
  );
}

function Shell() {
  const { news, sync, online } = useApp();
  const [tab, setTab] = useState<Tab>("home");
  const [planView, setPlanView] = useState<PlanView>("route");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [mapFocus, setMapFocus] = useState<Nav["mapFocus"]>(null);
  const [recordTarget, setRecordTarget] = useState<Nav["recordTarget"]>(null);
  const shareStatus = useLocationShare();
  const up = useContext(UpdateCtx)!;

  // The phone's back button: closes an open sheet, then returns to Home, and leaves the app only when
  // pressed twice within two seconds on Home. A "guard" history entry sits on top of the page for this.
  const pushed = useRef(false);
  const skip = useRef(false);
  const lastBack = useRef(0);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => {
    if (overlay && !pushed.current) {
      history.pushState({ overlay: true }, "");
      pushed.current = true;
    } else if (!overlay && pushed.current) {
      pushed.current = false;
      if (history.state?.overlay) {
        skip.current = true; // this back() only removes the sheet's entry
        history.back();
      }
    }
  }, [overlay]);
  useEffect(() => {
    if (!history.state?.guard && !history.state?.overlay) history.pushState({ guard: true }, "");
    const pop = () => {
      if (skip.current) {
        skip.current = false;
        return;
      }
      if (pushed.current) {
        pushed.current = false;
        setOverlay(null);
        return;
      }
      if (tabRef.current !== "home") {
        setTab("home");
        history.pushState({ guard: true }, "");
        return;
      }
      const now = Date.now();
      if (now - lastBack.current < 2000) {
        history.back();
        return;
      }
      lastBack.current = now;
      toast("뒤로 가기를 한 번 더 누르면 앱이 닫혀요.");
      history.pushState({ guard: true }, "");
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
      history.replaceState(history.state, "", `${import.meta.env.BASE_URL}?app=1`);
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
        setPlanView("booth");
        setTab("plan");
      },
      record: (companyId, scheduleId) => {
        setOverlay(null);
        setRecordTarget({ companyId, scheduleId });
        setTab("record");
      },
      mapFocus,
      planView,
      setPlanView,
      recordTarget,
      shareStatus,
    }),
    [tab, mapFocus, planView, recordTarget, shareStatus],
  );

  const unread = (news?.notices ?? []).filter((n) => !n.acked).length;
  const close = () => setOverlay(null);

  return (
    <NavCtx.Provider value={nav}>
      <div className="flex min-h-dvh flex-col">
        <header className="safe-top sticky top-0 z-30 bg-night text-white">
          {/* Fixed pixel sizes: the bar must fit a 360px phone at every text size. */}
          <div className="mx-auto flex max-w-5xl items-center gap-[6px] px-3 py-2">
            <button onClick={() => setTab("home")} className="mr-auto flex h-[48px] flex-col items-start justify-center px-1 leading-none" aria-label="홈으로">
              {/* Official CES logo, unmodified; the year and place sit on their own line, not locked up with it. */}
              <img src={`${import.meta.env.BASE_URL}brand/ces-white.webp`} alt="CES" width={56} height={18} className="h-[18px] w-auto" />
              <span className="num mt-[7px] whitespace-nowrap text-[12px] font-semibold tracking-wide text-sky">2027 · 1.6–1.9</span>
            </button>
            <HeadButton icon="translate" label="통역" onClick={() => setOverlay({ kind: "interpret" })} />
            <HeadButton icon="message" label="공지" badge={unread} onClick={() => setOverlay({ kind: "notices" })} aria={unread ? `공지, 확인 안 한 공지 ${unread}개` : "공지"} />
            <HeadButton icon="gear" label="설정" onClick={() => setOverlay({ kind: "settings" })} />
            <button
              onClick={() => {
                haptic("warn");
                setOverlay({ kind: "sos" });
              }}
              className="ml-[2px] flex h-[52px] w-[56px] flex-col items-center justify-center rounded-[16px] bg-gradient-to-b from-[#ef4a4f] to-[#b42318] text-white shadow-[0_8px_20px_-8px_rgba(239,74,79,0.9)] ring-1 ring-white/25"
              aria-label="SOS 긴급 연락"
            >
              <Icon name="sos" size={18} />
              <span className="num mt-[2px] text-[12px] font-bold tracking-wider">SOS</span>
            </button>
          </div>
          {(sync.captures > 0 || sync.waiting > 0 || !online) && (
            <p className={`m-0 bg-white px-4 py-1.5 text-center text-[0.88rem] ${sync.waiting && !online ? "text-alert" : "text-muted"}`}>
              {sendSentence(sync.waiting, sync.sent, online, sync.originals)}
            </p>
          )}
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-3 pb-36 pt-4">
          {tab === "home" && <Home />}
          {tab === "plan" && <Plan />}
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

        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-ink/10 bg-white/95 backdrop-blur" aria-label="주 메뉴">
          <ul className="mx-auto m-0 grid max-w-5xl list-none grid-cols-5 p-0">
            {TABS.map((t) =>
              t.id === "record" ? (
                <li key={t.id} className="flex justify-center">
                  <button
                    onClick={() => nav.record()}
                    className={`-mt-6 flex h-[66px] w-[66px] flex-col items-center justify-center rounded-full font-bold shadow-[0_10px_24px_-10px_rgba(255,122,47,0.8)] ring-4 ring-white ${tab === t.id ? "bg-night text-ember" : "bg-ember text-white"}`}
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
                    className={`flex min-h-[64px] w-full flex-col items-center justify-center gap-0.5 font-bold ${tab === t.id ? "text-night" : "text-muted/70"}`}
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
      {overlay?.kind === "mates" && <MatesSheet onClose={close} focus={overlay.focus} />}
      {overlay?.kind === "amenities" && <Amenities onClose={close} at={overlay.at} />}
      {overlay?.kind === "routeMap" && <RouteMapFull date={overlay.date} onClose={close} />}
    </NavCtx.Provider>
  );
}
