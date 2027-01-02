import { Amenities } from "./screens/Amenities";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { CaptureHost } from "./components/CaptureHost";
import { Icon } from "./components/Icon";
import { BackKey, toast, ToastHost } from "./components/ui";
import { backTo, startBack, step, steps, whenStill } from "./lib/back";
import { openedAsApp } from "./lib/install";
import { haptic, installTapHaptics, setHaptics } from "./lib/haptic";
import { installAutoFullscreen } from "./lib/wake";
import { useLocationShare } from "./lib/location";
import { keptBy, NavCtx, type Nav, type Overlay, type PlanView, type Tab } from "./lib/nav";
import { AppProvider, useApp } from "./lib/store";
import { Companies, CompanySheet } from "./screens/Companies";
import { Consent } from "./screens/Consent";
import { Install } from "./screens/Install";
import { Cards, Interpret } from "./screens/Interpret";
import { Login } from "./screens/Login";
import { Guide } from "./screens/Guide";
import { Home, MatesSheet } from "./screens/Home";
import { Notices } from "./screens/Notices";
import { Record } from "./screens/Record";
import { Settings } from "./screens/Settings";
import { Sos } from "./screens/Sos";
import { sendSentence, Summary } from "./screens/Summary";
import { Plan, RouteMapFull } from "./screens/Plan";
import { DocPageView, Docs, DocView } from "./screens/Docs";
import { Reference } from "./screens/Reference";
import { OfficialMapView } from "./components/OfficialMap";
import { EditItem } from "./screens/EditItem";
import { Brief } from "./screens/Brief";
import { BoothRecord, openRecords } from "./screens/BoothRecord";
import { useVisitNow } from "./lib/visit";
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
      {/* Camera inputs and the memo sheet of the record buttons: outside every screen, so they survive one closing. */}
      <CaptureHost />
      <ToastHost />
    </AppProvider>
  );
}

function Gate() {
  const { ready, me, relogin, settings } = useApp();
  useEffect(() => setHaptics(settings.haptics !== false), [settings.haptics]);
  useEffect(() => installTapHaptics(), []);
  // Phones and tablets: full screen by default (Settings can turn it off).
  const fullOn = useRef(settings.fullscreen !== false);
  fullOn.current = settings.fullscreen !== false;
  useEffect(() => installAutoFullscreen(() => fullOn.current), []);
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

interface Place {
  tab: Tab;
  overlay: Overlay;
  planView: PlanView;
  mapFocus: Nav["mapFocus"];
  recordTarget: Nav["recordTarget"];
  y: number; // how far down the tab was scrolled when it was left
  base: number; // how many steps lie under the first open sheet
  mem: Nav["mem"];
}
const HOME: Place = { tab: "home", overlay: null, planView: "route", mapFocus: null, recordTarget: null, y: 0, base: 0, mem: {} };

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

/** A header control: a plain icon with a short label, no tile. On a wide screen the label sits beside it. */
function HeadButton({ icon, label, onClick, badge = 0, aria }: { icon: string; label: string; onClick: () => void; badge?: number; aria?: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={aria ?? label}
      className="relative flex h-[48px] min-w-[44px] shrink-0 flex-col items-center justify-center gap-[3px] rounded-full px-1.5 text-white/85 hover:bg-white/[0.06] active:bg-white/[0.12] md:h-[40px] md:flex-row md:gap-1.5 md:px-3.5"
    >
      <Icon name={icon} size={20} />
      <span className="text-[11px] font-semibold leading-none text-white/70 md:text-[14px] md:text-white/85">{label}</span>
      {badge > 0 && (
        <span className="num absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-ember px-1 text-[11px] font-bold text-white ring-2 ring-night md:right-1 md:top-0">{badge}</span>
      )}
    </button>
  );
}

function Shell() {
  const { news, sync, online } = useApp();
  // Where the user is. Every move is one step that "back" undoes, so a place is kept whole.
  const [place, setPlace] = useState<Place>(HOME);
  const now = useRef(place); // the same, readable at once
  const { tab, overlay, planView, mapFocus, recordTarget } = place;
  const show = useCallback((p: Place) => setPlace((now.current = p)), []);
  /** Go on to another place. `replace` (asked at the moment of moving): the screen left behind is done with, back skips it. */
  const go = useCallback(
    (to: Partial<Place>, replace?: (from: Place) => boolean) =>
      whenStill(() => {
        const from = { ...now.current, y: window.scrollY };
        const next = { ...from, y: 0, ...to };
        if (next.overlay && !from.overlay) next.base = steps();
        if (next.tab !== from.tab) next.mem = {}; // a tab opened anew starts fresh; back finds it as it was
        if (!steps() || !replace?.(from)) step(() => show(from));
        show(next);
      }),
    [show],
  );
  /** Home is the first screen: going there forgets the way so far. */
  const goHome = useCallback(
    () =>
      whenStill(() => {
        const keep = now.current.planView;
        backTo(0, () => show({ ...HOME, mem: {}, planView: keep }));
      }),
    [show],
  );
  /** Closes the sheet, and any sheet it was opened from, back to the tab underneath. */
  const close = useCallback(
    () =>
      whenStill(() => {
        const p = now.current;
        if (!p.overlay) return;
        if (steps() > p.base) backTo(p.base);
        else show({ ...p, overlay: null });
      }),
    [show],
  );
  // A new tab starts at its top; going back returns to where the tab was left.
  // (A screen that scrolls itself does so later, in its own effect.)
  useLayoutEffect(() => {
    const y = now.current.y;
    window.scrollTo(0, y);
    if (!y || window.scrollY > y - 2) return;
    const id = setTimeout(() => window.scrollTo(0, y), 120); // lists read from the device come a moment later
    return () => clearTimeout(id);
  }, [tab]);
  const shareStatus = useLocationShare();
  const up = useContext(UpdateCtx)!;

  // Back on the first screen leaves the app only when pressed twice within two seconds.
  useEffect(() => {
    history.scrollRestoration = "manual";
    return startBack(now, () => toast("뒤로 가기를 한 번 더 누르면 앱이 닫혀요."));
  }, []);
  // The menu position of the tab shown before this one (for the slide direction).
  // Worked out once per tab change, so a re-render mid-slide never changes its direction.
  const pos = (x: Tab) => TABS.findIndex((t) => t.id === x);
  const [slide, setSlide] = useState({ tab, first: true, dx: 0 });
  if (slide.tab !== tab) setSlide({ tab, first: false, dx: Math.sign(pos(tab) - pos(slide.tab)) });
  // Links shared from other apps (Tiro "공유") arrive as ?share=1&url=…
  const shared = useMemo(() => {
    const p = new URLSearchParams(location.search);
    if (!p.has("share")) return null;
    const text = p.get("text") ?? "";
    const url = p.get("url") || text.match(/https?:\/\/\S+/)?.[0] || "";
    return { url, text: text.replace(url, "").trim(), title: p.get("title") ?? "" };
  }, []);
  useEffect(() => {
    if (!shared || !new URLSearchParams(location.search).has("share")) return;
    history.replaceState(history.state, "", `${import.meta.env.BASE_URL}?app=1`);
    go({ tab: "record" });
  }, [shared, go]);

  const nav: Nav = useMemo(
    () => ({
      tab,
      setTab: (t) => {
        if (t === "home") goHome();
        else if (t !== now.current.tab || now.current.overlay) go({ tab: t, overlay: null });
      },
      open: (overlay, instead) => go({ overlay }, (from) => !!instead && from.overlay?.kind === instead),
      showOnMap: (booth, date) => go({ tab: "plan", overlay: null, planView: "booth", mapFocus: { booth, date } }),
      record: (companyId, scheduleId) => {
        const to = { tab: "record" as const, overlay: null, recordTarget: { companyId, scheduleId } };
        go(to, (from) => from.tab === "record" && !from.overlay); // choosing again on the same screen is no step
      },
      mapFocus,
      planView,
      setPlanView: (planView) => whenStill(() => show({ ...now.current, planView })),
      recordTarget,
      shareStatus,
      mem: place.mem,
    }),
    [tab, mapFocus, planView, recordTarget, shareStatus, place.mem, go, goHome, show],
  );

  const visit = useVisitNow(); // "+기록" while the team is at a booth goes straight to that booth's records

  const unread = (news?.notices ?? []).filter((n) => !n.acked).length;
  const fixedMap = tab === "plan" || tab === "home"; // tabs whose wide layout holds the map still

  return (
    <NavCtx.Provider value={nav}>
      <div className="flex min-h-dvh flex-col">
        <header className="safe-top sticky top-0 z-30 bg-night/[0.97] text-white backdrop-blur-md">
          {/* Fixed pixel sizes: the bar must fit a 360px phone at every text size. */}
          <div className="gut flex h-[60px] items-center gap-0.5">
            {/* Home is the first screen; everywhere else the way back stands first (on a narrow phone, in the logo's place). */}
            {tab !== "home" && <BackKey className="-ml-1.5" />}
            <button onClick={goHome} className={`flex h-[48px] min-w-0 flex-col items-start justify-center gap-[6px] px-1 leading-none md:flex-row md:items-center md:gap-3 ${tab === "home" ? "" : "max-[439px]:hidden"}`} aria-label="홈으로">
              {/* Official CES logo, unmodified; the year and place sit apart from it, not locked up with it. */}
              <img src={`${import.meta.env.BASE_URL}brand/ces-white.webp`} alt="CES" width={62} height={20} className="h-[18px] w-auto md:h-[20px]" />
              <span className="hidden h-6 w-px bg-white/15 md:block" aria-hidden />
              <span className={`num whitespace-nowrap text-[12px] font-semibold tracking-wide text-sky md:text-[13px] ${tab === "home" ? "" : "max-md:hidden"}`}>
                <span className="max-[379px]:hidden">2027 · </span>1.6–1.9<span className="hidden font-medium text-white/55 md:inline"> · Las Vegas</span>
              </span>
            </button>
            <span className="mr-auto" />
            <HeadButton icon="play" label="사용법" aria="사용 방법 영상" onClick={() => nav.open({ kind: "guide" })} />
            <HeadButton icon="translate" label="통역" onClick={() => nav.open({ kind: "interpret" })} />
            <HeadButton icon="message" label="공지" badge={unread} onClick={() => nav.open({ kind: "notices" })} aria={unread ? `공지, 확인 안 한 공지 ${unread}개` : "공지"} />
            <HeadButton icon="gear" label="설정" onClick={() => nav.open({ kind: "settings" })} />
            <button
              onClick={() => {
                haptic("warn");
                nav.open({ kind: "sos" });
              }}
              className="ml-1 flex h-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-gradient-to-b from-[#ef4a4f] to-[#c42a1e] px-2.5 text-white md:px-3.5 shadow-[0_6px_16px_-6px_rgba(239,74,79,0.9)] ring-1 ring-white/25"
              aria-label="SOS 긴급 연락"
            >
              <Icon name="sos" size={17} />
              <span className="num text-[13px] font-bold tracking-wider">SOS</span>
            </button>
          </div>
          {(sync.captures > 0 || sync.waiting > 0 || !online) && (
            <p className={`m-0 bg-white px-4 py-1.5 text-center text-[0.88rem] ${sync.waiting && !online ? "text-alert" : "text-muted"}`}>
              {sendSentence(sync.waiting, sync.sent, online, sync.originals)}
            </p>
          )}
          {/* A screen can hang a floating button just under the header (it follows the header's real height). */}
          <div id="head-hang" className="pointer-events-none absolute inset-x-0 top-full" />
        </header>

        {/* On a wide screen the map on Home and the schedule stays put: its column must reach this far down (96px). */}
        <main className={`gut w-full flex-1 pb-32 pt-4 ${fixedMap ? "lg:pb-[96px]" : ""}`}>
          {/* A new tab slides in from the side it lies on in the menu. */}
          <div key={tab} className={slide.first ? "" : "page-in"} style={{ ["--dx" as string]: String(slide.dx) }}>
            {tab === "home" && <Home />}
            {tab === "plan" && <Plan />}
            {tab === "record" && <Record shared={shared} />}
            {tab === "companies" && <Companies />}
            {tab === "summary" && <Summary />}
          </div>
          <button onClick={up.check} className={`mx-auto mt-6 block min-h-[3rem] px-4 text-[0.85rem] text-muted ${fixedMap ? "lg:hidden" : ""}`}>
            v{APP_VERSION} · 새 버전 확인
            {up.checking === "latest" && " — 지금이 최신 버전이에요"}
            {up.checking === "busy" && " — 확인하는 중"}
            {up.need && " — 새 버전으로 바꾸는 중"}
            {up.checking === "fail" && " — 확인하지 못했어요(인터넷 확인)"}
            {up.checking === "none" && " — 아이콘으로 연 앱에서 확인해 주세요"}
          </button>
        </main>

        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 bg-white/90 shadow-[0_-1px_0_rgba(11,27,51,0.08),0_-12px_30px_-18px_rgba(10,30,60,0.35)] backdrop-blur-xl" aria-label="주 메뉴">
          <ul className="mx-auto m-0 grid max-w-3xl list-none grid-cols-5 p-0">
            {TABS.map((t) =>
              t.id === "record" ? (
                <li key={t.id} className="flex items-center justify-center">
                  {/* The main action, kept inside the bar: a raised orange tile, never over the page. */}
                  <button
                    onClick={() => (visit && tab !== "record" ? openRecords(nav, visit.item) : nav.record())}
                    className={`flex h-[52px] w-[64px] flex-col items-center justify-center gap-[3px] rounded-[18px] font-bold shadow-[0_8px_18px_-10px_rgba(255,122,47,0.95),inset_0_1px_0_rgba(255,255,255,0.35)] ${tab === t.id ? "bg-night text-ember" : "bg-gradient-to-b from-[#ff8a45] to-ember text-white"}`}
                    aria-current={tab === t.id ? "page" : undefined}
                  >
                    <Icon name="plus" size={22} />
                    <span className="text-[13px] leading-none">기록</span>
                  </button>
                </li>
              ) : (
                <li key={t.id}>
                  <button
                    onClick={() => nav.setTab(t.id)}
                    className={`press-flat flex min-h-[64px] w-full flex-col items-center justify-center gap-1 font-bold ${tab === t.id ? "text-night" : "text-muted/65"}`}
                    aria-current={tab === t.id ? "page" : undefined}
                  >
                    <span className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-200 ${tab === t.id ? "bg-night/[0.08]" : ""}`}>
                      <Icon name={t.icon} size={23} />
                    </span>
                    <span className="text-[14px] leading-none">{t.label}</span>
                  </button>
                </li>
              ),
            )}
          </ul>
        </nav>
      </div>

      {overlay?.kind === "interpret" && <Interpret onClose={close} openCards={() => nav.open({ kind: "cards" })} />}
      {overlay?.kind === "cards" && <Cards onClose={close} start={overlay.card} />}
      {overlay?.kind === "notices" && <Notices onClose={close} />}
      {overlay?.kind === "sos" && <Sos onClose={close} />}
      {overlay?.kind === "settings" && <Settings onClose={close} update={up} />}
      {overlay?.kind === "guide" && <Guide onClose={close} />}
      {overlay?.kind === "company" && <CompanySheet id={overlay.id} onClose={close} />}
      {overlay?.kind === "mates" && <MatesSheet onClose={close} focus={overlay.focus} />}
      {overlay?.kind === "amenities" && <Amenities onClose={close} at={overlay.at} />}
      {overlay?.kind === "routeMap" && <RouteMapFull date={overlay.date} team={overlay.team} onClose={close} />}
      {overlay?.kind === "officialMap" && <OfficialMapView key={overlay.id} id={overlay.id} onClose={close} />}
      {overlay?.kind === "reference" && <Reference booth={overlay.booth} keep={keptBy(overlay)} onClose={close} />}
      {overlay?.kind === "docs" && <Docs onClose={close} />}
      {overlay?.kind === "doc" && <DocView key={overlay.id} id={overlay.id} keep={keptBy(overlay)} onClose={close} />}
      {overlay?.kind === "docPage" && <DocPageView id={overlay.id} page={overlay.page} onClose={close} />}
      {overlay?.kind === "editItem" && <EditItem id={overlay.id} date={overlay.date} visit={overlay.visit} arrive={overlay.arrive} onClose={close} />}
      {overlay?.kind === "booth" && <BoothRecord key={overlay.id} id={overlay.id} onClose={close} />}
      {overlay?.kind === "brief" && <Brief date={overlay.date} onClose={close} />}
    </NavCtx.Provider>
  );
}
