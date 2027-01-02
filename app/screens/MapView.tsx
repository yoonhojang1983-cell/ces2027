import { useEffect, useMemo, useReducer, useRef, useState, type PointerEvent as RPE } from "react";
import { Button, LinkButton, Pill, Section } from "../components/ui";
import { boothPlanUrl, CesLinks } from "../components/CesLinks";
import { CaptureRow } from "../components/CaptureRow";
import { useChecks, useTeamArrival } from "../lib/checkins";
import { ago, sendShareOff, shareStatusText } from "../lib/location";
import { useNav } from "../lib/nav";
import { allCompanies, boothOrder, buildingCenter, daySchedule, endOf, focusDate, googleWalkUrl, toLatLng, toXY } from "../lib/plan";
import { useLiveQuery } from "../lib/live";
import { getKv, setKv } from "../lib/db";
import { nextCaptureId, saveCapture, trashCaptures } from "../lib/sync";
import { haptic } from "../lib/haptic";
import { toast } from "../components/ui";
import type { Company } from "../lib/types";
import { useApp } from "../lib/store";
import { hhmm, lvNow } from "../lib/time";
import { useWakeLock } from "../lib/wake";
import { endVisit } from "../components/VisitEnd";
import { oneBooth, openRecords, targetOf } from "./BoothRecord";

type View = { x: number; y: number; w: number; h: number };

const ROAD_W: Record<number, number> = { 1: 14, 2: 9, 3: 6, 4: 4 };

// The hall itself (not its padded frame) stays under the middle of the screen, so a drag or a zoom can
// never push the plan out of view. Zoomed out past the hall on an axis, the hall is centred on that axis.
function keepIn(v: View, a: View): View {
  const mid = (lo: number, size: number, vlo: number, vsize: number) =>
    vsize >= size ? lo + size / 2 : Math.min(lo + size, Math.max(lo, vlo + vsize / 2));
  const cx = mid(a.x, a.w, v.x, v.w);
  const cy = mid(a.y, a.h, v.y, v.h);
  return { ...v, x: cx - v.w / 2, y: cy - v.h / 2 };
}
// Tablet landscape and PC: the plan is pinned on the left and only the right column scrolls.
const wide = () => matchMedia("(min-width: 64rem)").matches;

export function MapView({ date, team: shown }: { date?: string; team?: string } = {}) {
  const { seed: own, base, me, news, settings, setSettings, memberName, otherTeam } = useApp();
  const other = !!otherTeam && shown === otherTeam.team; // the other team's day, to look at only
  const team = other ? otherTeam.team : (me?.team ?? "");
  const seed = other ? otherTeam.seed : own;
  const nav = useNav();
  useWakeLock(true);
  const [layer, setLayer] = useState<string>("city");
  const [focus, setFocus] = useState<string | undefined>();
  const [query, setQuery] = useState("");
  const [msg, setMsg] = useState("");
  const [view, setView] = useState<View | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ v: View; x: number; y: number; dist: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const chips = useRef(new Map<string, HTMLButtonElement>());
  const panelRef = useRef<HTMLElement>(null);
  // Counts every booth the person picks (also the same one again), so the panel comes back into view each time.
  const [pickSeq, bumpPick] = useReducer((n: number) => n + 1, 0);
  // A booth picked on the plan: any exhibitor from the official floor plan.
  // item: the day's visit chosen from the list, when several visits share one booth.
  const [pick, setPick] = useState<{ num: string; name: string; x: number; y: number; layer: string; item?: string } | null>(null);
  const tap = useRef<{ x: number; y: number; t: number } | null>(null);
  // Booths marked "visited" on this phone: booth -> when, name, layer, and the memo record it made.
  const marked = useLiveQuery(() => getKv<Record<string, { at: number; name: string; layer: string; captureId?: string }>>("boothVisits", {}), []) ?? {};
  const visits: typeof marked = other ? {} : marked; // my own marks are not the other team's
  // A planned booth counts as visited once anyone on my team checked in there (the same check-in as the schedule).
  const { checks, check } = useChecks();
  const arrival = useTeamArrival(checks, team);

  useEffect(() => {
    chips.current.get(layer)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [layer]);
  // On a wide screen the booth panel sits in the scrolling column: bring it into view when a booth is picked.
  useEffect(() => {
    if (pickSeq && wide()) panelRef.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [pickSeq]);

  const today = useMemo(() => {
    if (!seed || !me) return null;
    const n = lvNow();
    const f = date ? { date } : focusDate(seed, n.date, n.year);
    const items = daySchedule(seed, team, f.date);
    const order = boothOrder(seed, items);
    // live: the plan shown is today's, so its booths take the team check-in.
    return { date: f.date, live: !other && f.date === n.date, order, booths: order.map((o) => o.booth), routes: seed.routes[`${f.date}${team}조`] ?? [] };
  }, [seed, me, team, other, date]);
  // A visit of the day is done when the team checked in there; any other booth keeps its local mark.
  const done = (o: { item: { id: string } }) => !!arrival(o.item.id);
  // The day's visit a booth stands for (several visits can share one booth): the one picked from the
  // list, else the one in progress, else the first not finished, else the last.
  const visitAt = (num: string) => {
    const ords = today?.order.filter((o) => o.booth === num.toUpperCase()) ?? [];
    return (
      ords.find((o) => o.item.id === pick?.item) ??
      ords.find((o) => arrival(o.item.id) && !arrival(o.item.id)!.left) ??
      ords.find((o) => !arrival(o.item.id)?.left) ??
      ords[ords.length - 1]
    );
  };

  // Open on the hall of the day's first booth, not the city, unless another screen asked for a place.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !today || nav.mapFocus) return;
    opened.current = true;
    const first = today.booths[0];
    if (first && seed?.booths[first]) setLayer(seed.booths[first][2]);
  }, [today, nav.mapFocus, seed]);
  const [saving, setSaving] = useState(false);

  // Every booth the delegation plans to visit, any day: my team's, the other team's, the tech tours.
  const planned = useMemo(() => {
    const m = new Map<string, { c: Company; mine: boolean }>();
    if (!seed) return m;
    // Several companies can share one booth: my team's planned visit beats an optional ("선택") one.
    const rank = (c: Company, mine: boolean) => (mine ? 2 : 0) + (c.status === "선택" ? 0 : 1);
    for (const c of allCompanies(seed)) {
      const b = String(c.booth ?? "").toUpperCase();
      if (!b || !seed.booths[b]) continue;
      const mine = c.team === team || c.status === "테크투어";
      const had = m.get(b);
      if (!had || rank(c, mine) > rank(had.c, had.mine)) m.set(b, { c, mine });
    }
    return m;
  }, [seed, team]);

  // Jump to a booth requested from another screen.
  useEffect(() => {
    const b = nav.mapFocus?.booth;
    if (b && seed?.booths[b]) {
      setLayer(seed.booths[b][2]);
      setFocus(b);
      setPick(null); // the plan and the panel show the same booth
    } else if (nav.mapFocus?.hall) setLayer(nav.mapFocus.hall);
  }, [nav.mapFocus, seed]);

  // The hall (or city) box, and the frame that shows it whole with a margin.
  const area = useMemo<View | null>(() => {
    if (!base) return null;
    const bb = layer === "city" ? [-900, -900, 3300, 3600] : base.halls[layer]?.bbox;
    return bb ? { x: bb[0], y: bb[1], w: bb[2] - bb[0], h: bb[3] - bb[1] } : null;
  }, [base, layer]);
  const frame = useMemo<View | null>(() => {
    if (!area) return null;
    const pad = Math.max(area.w, area.h) * 0.06;
    return { x: area.x - pad, y: area.y - pad, w: area.w + pad * 2, h: area.h + pad * 2 };
  }, [area]);

  // A new hall opens whole, or on the booth asked for; clearing a booth later keeps the view where it is.
  const shownFrame = useRef<View | null>(null);
  useEffect(() => {
    if (!frame || !area) return;
    const fresh = shownFrame.current !== frame;
    shownFrame.current = frame;
    const at = focus && seed?.booths[focus] && seed.booths[focus][2] === layer ? seed.booths[focus] : fresh && pick && pick.layer === layer ? [pick.x, pick.y] : null;
    if (at) {
      const w = frame.w / 2.2;
      const h = frame.h / 2.2;
      setView(keepIn({ x: at[0] - w / 2, y: at[1] - h / 2, w, h }, area));
    } else if (fresh) setView(frame);
    // pick is read only when the hall changes (a search or a list jump into another hall).
  }, [frame, area, focus, layer, seed]);

  // The wheel zooms around the pointer and never scrolls the page (a non-passive native listener).
  const wheelFrame = useRef(frame);
  wheelFrame.current = frame;
  const wheelArea = useRef(area);
  wheelArea.current = area;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const f = wheelFrame.current;
      const a = wheelArea.current;
      const r = el.getBoundingClientRect();
      if (!f || !a || !e.deltaY || !r.width || !r.height) return;
      e.preventDefault();
      // Lines or pages (some mice and browsers) count as pixels too.
      const dy = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 300 : 1);
      const k = Math.exp(Math.max(-0.5, Math.min(0.5, dy * 0.0025)));
      // The plan point under the pointer stays under it (the plan may be letterboxed in its box).
      const m = el.getScreenCTM();
      if (!m) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      setView((v) => {
        if (!v) return v;
        const w = Math.min(f.w * 1.5, Math.max(f.w * 0.08, v.w * k));
        const q = w / v.w;
        return keepIn({ x: p.x - (p.x - v.x) * q, y: p.y - (p.y - v.y) * q, w, h: v.h * q }, a);
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // The listener goes on when the plan's svg is drawn (it is not drawn while anything is missing).
  }, [!!(base && view && frame)]);

  if (!base || !view || !frame || !area) return <Section title="지도">지도를 여는 중이에요…</Section>;

  // Zoom keeps the centre; between 8 % and 150 % of the whole layer.
  const scaled = (v: View, k: number, fx = 0.5, fy = 0.5): View => {
    const w = Math.min(frame.w * 1.5, Math.max(frame.w * 0.08, v.w * k));
    const r = w / v.w;
    return keepIn({ x: v.x + v.w * (1 - r) * fx, y: v.y + v.h * (1 - r) * fy, w, h: v.h * r }, area);
  };
  const zoom = (k: number) => setView((v) => v && scaled(v, k));
  const startGesture = (v: View) => {
    const ps = [...pointers.current.values()];
    const cx = ps.reduce((a, p) => a + p.x, 0) / ps.length;
    const cy = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    const dist = ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0;
    gesture.current = { v, x: cx, y: cy, dist };
  };
  const down = (e: RPE<SVGSVGElement>) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    startGesture(view);
  };
  const move = (e: RPE<SVGSVGElement>) => {
    const g = gesture.current;
    const el = svgRef.current;
    if (!g || !el || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ps = [...pointers.current.values()];
    const t = tap.current;
    if (t && (ps.length > 1 || Math.hypot(e.clientX - t.x, e.clientY - t.y) >= 10)) tap.current = null; // a drag, not a tap
    const k = Math.max(g.v.w / el.clientWidth, g.v.h / el.clientHeight);
    if (ps.length > 1 && g.dist > 0) {
      // Two fingers: pinch to zoom.
      const dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (dist > 0) setView(scaled(g.v, g.dist / dist));
      return;
    }
    const want = { ...g.v, x: g.v.x - (e.clientX - g.x) * k, y: g.v.y - (e.clientY - g.y) * k };
    const got = keepIn(want, area);
    // At the edge, start the drag again from here, so moving back answers at once.
    if (got.x !== want.x || got.y !== want.y) gesture.current = { ...g, v: got, x: e.clientX, y: e.clientY };
    setView(got);
  };
  const up = (e: RPE<SVGSVGElement>, cancelled = false) => {
    const t = tap.current;
    if (!cancelled && t && pointers.current.size === 1 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10 && Date.now() - t.t < 600) pickAt(e.clientX, e.clientY);
    tap.current = null;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size) startGesture(view);
    else gesture.current = null;
  };

  // A tap on the hall plan: the booth under the finger (or the nearest one close by).
  function pickAt(cx: number, cy: number) {
    const el = svgRef.current;
    const list = layer !== "city" ? base?.dir?.[layer] : undefined;
    const m = el?.getScreenCTM();
    if (!el || !list || !view || !m) return;
    // Screen to plan coordinates, whatever the box's aspect ratio.
    const pt = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    const { x, y } = pt;
    const k = Math.max(view.w / el.clientWidth, view.h / el.clientHeight);
    let best: (typeof list)[number] | undefined;
    let bd = Infinity;
    for (const b of list) {
      const d = Math.hypot(b[2] - x, b[3] - y) - b[4];
      if (d < bd) [best, bd] = [b, d];
    }
    if (!best || bd > Math.max(4, k * 18)) return setPick(null);
    haptic("tap");
    setPick({ num: best[0], name: best[1], x: best[2], y: best[3], layer });
    bumpPick();
  }

  async function markVisited(p: { num: string; name: string; layer: string }, visit: boolean) {
    if (!me || saving) return;
    setSaving(true);
    try {
      await saveVisit(p, visit);
    } finally {
      setSaving(false);
    }
  }
  async function saveVisit(p: { num: string; name: string; layer: string }, visit: boolean) {
    if (!me) return;
    const cur = await getKv<typeof visits>("boothVisits", {});
    if (!visit === !cur[p.num]) return; // already as asked (a double tap)
    if (cur[p.num]) {
      const { [p.num]: old, ...rest } = cur;
      await setKv("boothVisits", rest);
      if (old.captureId) await trashCaptures([old.captureId]);
      toast(`부스 ${p.num} 방문 표시를 지웠어요.`);
      return;
    }
    const c = planned.get(p.num)?.c;
    const id = await nextCaptureId(me.id);
    await saveCapture({
      id,
      kind: "memo",
      createdAt: Date.now(),
      member: me.id,
      companyId: c?.id,
      companyName: c?.name ?? p.name,
      memo: `현장 방문 부스 ${p.num} · ${p.name}${c ? "" : " (계획 외)"}`,
      state: "waiting",
    });
    await setKv("boothVisits", { ...cur, [p.num]: { at: Date.now(), name: p.name, layer: p.layer, captureId: id } });
    haptic("success");
    toast(`부스 ${p.num}을(를) 방문한 곳으로 표시했어요. 기록함에도 남겼어요.`);
  }

  function search() {
    const b = query.trim().toUpperCase();
    if (seed?.booths[b]) {
      setLayer(seed.booths[b][2]);
      setFocus(b);
      setPick(null);
      setMsg("");
      bumpPick();
      return;
    }
    const hit = seed && Object.entries(seed.booths).find(([, v]) => v[5]?.toLowerCase().includes(b.toLowerCase()));
    if (b && hit) {
      setLayer(hit[1][2]);
      setFocus(hit[0]);
      setPick(null);
      setMsg("");
      bumpPick();
      return;
    }
    // Any exhibitor on the official floor plan, by booth number or name.
    const q = b.toLowerCase();
    for (const [lk, list] of Object.entries(base?.dir ?? {})) {
      const d = q && list.find((x) => x[0].toLowerCase() === q || x[1].toLowerCase().includes(q));
      if (d) {
        setLayer(lk);
        setFocus(undefined);
        setPick({ num: d[0], name: d[1], x: d[2], y: d[3], layer: lk });
        // Same hall: zoom here. Another hall: the frame effect zooms to this pick when the hall opens.
        if (lk === layer && area) {
          const w = area.w / 4;
          setView(keepIn({ x: d[2] - w / 2, y: d[3] - w / 2, w, h: w }, area));
        }
        setMsg("");
        bumpPick();
        return;
      }
    }
    setMsg("찾지 못했어요. 부스 번호나 기업 이름을 확인해 주세요.");
  }

  const hall = layer !== "city" ? base.halls[layer] : null;
  const amen = layer !== "city" ? base.amen[layer] : null;
  const unit = view.w / 100; // marker size follows zoom
  const focusBooth = focus && seed?.booths[focus];
  const focusLL = focusBooth ? toLatLng(base, focusBooth[0], focusBooth[1]) : null;
  const shareOn = settings.share;
  // Positions older than 30 minutes are not shown, also when the screen was left open offline.
  const mates = (news?.locations ?? []).filter((l) => l.id !== me?.id && Date.now() - l.at < 30 * 60_000);
  const startShare = (mode: "24h" | "day") => setSettings({ share: true, shareMode: mode, sharePaused: false, shareSince: Date.now() });

  return (
    <div className="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1.35fr)_minmax(22rem,1fr)] lg:items-start lg:gap-6">
      {/* Held under the header and day bar (60 + 76 + 16): only the right column scrolls. */}
      <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-[calc(152px+env(safe-area-inset-top))]">
      <div className="scroll-x flex gap-2 overflow-x-auto pb-1">
        {[["city", "도시"], ...Object.entries(base.halls).map(([k, h]) => [k, h.name])].map(([k, label]) => (
          <button
            key={k}
            ref={(el) => {
              if (el) chips.current.set(k, el);
            }}
            onClick={() => {
              setLayer(k);
              setFocus(undefined);
              setPick(null);
            }}
            className={`min-h-[3rem] shrink-0 rounded-full px-4 font-bold chip ${layer === k ? "on" : ""}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="relative overflow-hidden rounded-3xl border border-line bg-[#eef2f6]">
        <svg
          ref={svgRef}
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          className="block h-[46dvh] min-h-[280px] w-full touch-none select-none lg:h-[calc(100dvh-312px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] lg:min-h-[260px]"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={(e) => up(e, true)}
          role="group"
          aria-label={layer === "city" ? "라스베이거스 도시 지도" : `${hall?.name} 평면도`}
        >
          {layer === "city" ? (
            <g>
              {base.osm.bld.map(([name, d], i) => (
                <path key={i} aria-label={name} d={d} fill="#d5dde8" stroke="#b9c4d3" strokeWidth={2} />
              ))}
              {base.osm.roads.map(([name, cls, d], i) => (
                <path key={i} d={d} fill="none" stroke="#ffffff" strokeWidth={ROAD_W[cls] ?? 4} strokeLinecap="round" aria-label={name} />
              ))}
              {Object.entries(base.halls).map(([k, h]) => (
                <path key={k} d={h.hull} fill="#0e3566" fillOpacity={0.18} stroke="#0e3566" strokeWidth={4} onClick={() => setLayer(k)} />
              ))}
              {seed?.places.map((p) => {
                const c = buildingCenter(base, p.osm);
                if (!c) return null;
                return (
                  <g key={p.id}>
                    <circle cx={c[0]} cy={c[1]} r={unit * 1.4} fill={p.kind === "호텔" ? "#ffb547" : "#0e3566"} stroke="#fff" strokeWidth={unit * 0.4} />
                    <text x={c[0] + unit * 2} y={c[1] + unit * 0.8} fontSize={unit * 2.6} fontWeight={700} fill="#0b1b33" paintOrder="stroke" stroke="#fff" strokeWidth={unit * 0.6}>
                      {p.name}
                    </text>
                  </g>
                );
              })}
            </g>
          ) : (
            hall && (
              <g>
                <path d={hall.hull} fill="#ffffff" stroke="#0e3566" strokeWidth={unit * 0.35} />
                <path d={hall.booths} fill="#dfe6ef" stroke="#c3cedb" strokeWidth={unit * 0.08} />
                {today?.routes
                  .filter((r) => r[2] === layer)
                  .map((r, i) => (
                    <path key={i} d={r[3]} fill="none" stroke="#1f6fd1" strokeWidth={unit * 0.5} strokeDasharray={`${unit * 1.2} ${unit * 0.8}`} strokeLinecap="round" />
                  ))}
                {amen?.wc.map(([x, y], i) => (
                  <g key={"wc" + i}>
                    <rect x={x - unit} y={y - unit} width={unit * 2} height={unit * 2} rx={unit * 0.4} fill="#146c43" />
                    <text x={x} y={y + unit * 0.55} fontSize={unit * 1.4} textAnchor="middle" fill="#fff" fontWeight={700}>
                      WC
                    </text>
                  </g>
                ))}
                {amen?.exit.map(([x, y], i) => (
                  <circle key={"ex" + i} cx={x} cy={y} r={unit * 0.55} fill="#b42318" />
                ))}
                {/* Planned booths, any day, drawn in their own outline: my team's solid navy, the other team's dashed. */}
                {[...planned.entries()].map(([b, p]) => {
                  const v = seed!.booths[b];
                  if (v[2] !== layer || today?.booths.includes(b) || visits[b]) return null;
                  return p.mine ? (
                    <path key={"pl" + b} d={v[4]} fill="#d7e4f5" stroke="#0e2f5a" strokeWidth={unit * 0.38} strokeLinejoin="round" />
                  ) : (
                    <path key={"pl" + b} d={v[4]} fill="#ffffff" stroke="#6f86a6" strokeWidth={unit * 0.3} strokeDasharray={`${unit * 0.7} ${unit * 0.45}`} strokeLinejoin="round" />
                  );
                })}
                {today?.booths.map((b, i) => {
                  const v = seed!.booths[b];
                  if (v[2] !== layer) return null;
                  return <path key={`tb${b}:${i}`} d={v[4]} fill="#ffd9bf" stroke="#ff7a2f" strokeWidth={unit * 0.42} strokeLinejoin="round" />;
                })}
                {/* Booths marked visited on site: green outline in the booth's real shape. */}
                {Object.entries(visits).map(([b, x]) => {
                  if (x.layer !== layer) return null;
                  const d = base.dir?.[layer]?.find((y) => y[0] === b);
                  const sb = seed?.booths[b];
                  const shape = d?.[5] ?? sb?.[4];
                  const cx = d?.[2] ?? sb?.[0];
                  const cy = d?.[3] ?? sb?.[1];
                  if (!shape || cx === undefined || cy === undefined) return null;
                  return (
                    <g key={"vi" + b}>
                      <path d={shape} fill="#cdeedd" stroke="#12805c" strokeWidth={unit * 0.5} strokeLinejoin="round" />
                      <circle cx={cx} cy={cy} r={unit * 1.15} fill="#12805c" stroke="#fff" strokeWidth={unit * 0.25} />
                      <path d={`M${cx - unit * 0.55} ${cy}l${unit * 0.4} ${unit * 0.4} ${unit * 0.75} -${unit * 0.8}`} fill="none" stroke="#fff" strokeWidth={unit * 0.3} strokeLinecap="round" strokeLinejoin="round" />
                    </g>
                  );
                })}
                {/* The day's visits: order number inside the booth, company name beside it. */}
                {(() => {
                  const r = unit * 2.9;
                  const fs = unit * 3.3;
                  const bb = base.halls[layer]?.bbox;
                  // Names only once zoomed in, so they do not pile up over the whole hall.
                  const named = !bb || view.w < (bb[2] - bb[0]) * 0.6;
                  // Visits at the same booth share one marker ("5·6").
                  const here: { booth: string; ns: number[]; names: string[] }[] = [];
                  for (const o of today?.order ?? []) {
                    if (seed!.booths[o.booth][2] !== layer) continue;
                    const nm = o.company?.name ?? o.item.title;
                    const g = here.find((x) => x.booth === o.booth);
                    if (g) {
                      g.ns.push(o.n);
                      if (!g.names.includes(nm)) g.names.push(nm);
                    } else here.push({ booth: o.booth, ns: [o.n], names: [nm] });
                  }
                  // Greedy label placement: right, left, below, above; skip the name if all collide.
                  const half = (o: (typeof here)[number]) => {
                    const t = o.ns.join(",");
                    return t.length > 1 ? r * (0.5 + t.length * 0.4) : r;
                  };
                  const boxes: [number, number, number, number][] = here.map((o) => {
                    const v = seed!.booths[o.booth];
                    return [v[0] - half(o), v[1] - r, v[0] + half(o), v[1] + r];
                  });
                  const hit = (a: [number, number, number, number]) => boxes.some((b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
                  const labels = here.map((o) => {
                    if (!named) return null;
                    const v = seed!.booths[o.booth];
                    const first = o.names[0].length > 18 ? o.names[0].slice(0, 17) + "…" : o.names[0];
                    const name = o.names.length > 1 ? `${first} 외 ${o.names.length - 1}개사` : first;
                    const pad = unit * 0.7;
                    const w = [...name].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.7), 0) * fs + pad * 2;
                    const h = fs * 1.25 + pad;
                    const g = unit * 0.9;
                    const hw = half(o);
                    const tries: [number, number, "start" | "end" | "middle"][] = [
                      [v[0] + hw + g, v[1], "start"],
                      [v[0] - hw - g, v[1], "end"],
                      [v[0], v[1] + r + g + h / 2, "middle"],
                      [v[0], v[1] - r - g - h / 2, "middle"],
                    ];
                    for (const [x, y, anchor] of tries) {
                      const x0 = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
                      const box: [number, number, number, number] = [x0, y - h / 2, x0 + w, y + h / 2];
                      const inside = box[0] >= view.x && box[2] <= view.x + view.w && box[1] >= view.y && box[3] <= view.y + view.h;
                      if (inside && !hit(box)) {
                        boxes.push(box);
                        return { x: anchor === "start" ? x + pad : anchor === "end" ? x - pad : x, y: y + fs * 0.35, anchor, name };
                      }
                    }
                    return null;
                  });
                  return here.map((o, i) => {
                    const v = seed!.booths[o.booth];
                    const l = labels[i];
                    const tag = o.ns.join(",");
                    const rw = half(o);
                    return (
                      <g
                        key={o.booth}
                        onClick={() => {
                          setPick(null);
                          setFocus(o.booth);
                        }}
                      >
                        <rect x={v[0] - rw} y={v[1] - r} width={rw * 2} height={r * 2} rx={r} fill={today!.order.filter((x) => x.booth === o.booth).every(done) ? "#12805c" : "#0e2f5a"} stroke="#fff" strokeWidth={r * 0.18} />
                        <text x={v[0]} y={v[1] + r * 0.4} fontSize={r * 1.15} textAnchor="middle" fill="#fff" fontWeight={800} fontFamily="Sora, Pretendard, sans-serif">
                          {tag}
                        </text>
                        {l && (
                          <text x={l.x} y={l.y} textAnchor={l.anchor} fontSize={fs} fontWeight={700} fill="#0b1b33" paintOrder="stroke" stroke="#fff" strokeWidth={unit * 1.1} strokeLinejoin="round">
                            {l.name}
                          </text>
                        )}
                      </g>
                    );
                  });
                })()}
                {pick &&
                  pick.layer === layer &&
                  (() => {
                    const d = base.dir?.[layer]?.find((y) => y[0] === pick.num)?.[5] ?? seed?.booths[pick.num]?.[4];
                    return (
                      <g pointerEvents="none">
                        {d ? (
                          <path d={d} fill="#ff7a2f" fillOpacity={0.12} stroke="#ff7a2f" strokeWidth={unit * 0.6} strokeLinejoin="round" />
                        ) : (
                          <circle cx={pick.x} cy={pick.y} r={unit * 2.8} fill="#ff7a2f" fillOpacity={0.18} stroke="#ff7a2f" strokeWidth={unit * 0.45} />
                        )}
                      </g>
                    );
                  })()}
                {focusBooth && focusBooth[2] === layer && (
                  <circle cx={focusBooth[0]} cy={focusBooth[1]} r={unit * 3.2} fill="none" stroke="#b42318" strokeWidth={unit * 0.5} />
                )}
              </g>
            )
          )}
          {shareOn &&
            mates.map((l) => {
              const [x, y] = toXY(base, l.lat, l.lng);
              const stale = Date.now() - l.at > 10 * 60_000;
              const m = seed?.members.find((x) => x.id === l.id);
              return (
                <g key={l.id} opacity={stale ? 0.45 : 1}>
                  <circle cx={x} cy={y} r={Math.max(l.acc, unit * 2)} fill="#1f6fd1" fillOpacity={0.12} />
                  <circle cx={x} cy={y} r={unit * 2} fill={m?.team === "A" ? "#0e3566" : "#146c43"} stroke="#fff" strokeWidth={unit * 0.4} />
                  <text x={x} y={y + unit * 0.75} fontSize={unit * 2} textAnchor="middle" fill="#fff" fontWeight={700}>
                    {m?.name.slice(0, 1)}
                  </text>
                </g>
              );
            })}
        </svg>
        <div className="absolute right-3 top-3 flex flex-col gap-2">
          <button onClick={() => zoom(1 / 1.5)} className="h-12 w-12 rounded-2xl bg-white text-[1.6rem] font-bold text-navy shadow" aria-label="확대">
            +
          </button>
          <button onClick={() => zoom(1.5)} className="h-12 w-12 rounded-2xl bg-white text-[1.6rem] font-bold text-navy shadow" aria-label="축소">
            −
          </button>
          <button onClick={() => setView(frame)} className="h-12 w-12 rounded-2xl bg-white text-[0.8rem] font-bold text-navy shadow" aria-label="전체 보기">
            전체
          </button>
        </div>
        <p className="absolute bottom-1 left-2 m-0 text-[0.7rem] text-muted">© OpenStreetMap contributors (ODbL) · CES 평면도</p>
        {(() => {
          // Phone: the booth panel opens below the fold, so the picked booth is named on the plan itself.
          const sel = pick && pick.layer === layer ? pick : focusBooth && focusBooth[2] === layer ? { num: focus!, name: focusBooth[5] ?? "" } : null;
          if (!sel) return null;
          const title = visitAt(sel.num)?.company?.name?.trim() || planned.get(sel.num.toUpperCase())?.c.name?.trim() || sel.name?.trim();
          return (
            <div className="absolute inset-x-2 bottom-6 flex items-center gap-2 rounded-2xl bg-white py-1.5 pl-3.5 pr-1.5 shadow-[0_12px_28px_-12px_rgba(10,30,60,0.6)] ring-1 ring-navy/15 lg:hidden">
              <span role="status" aria-live="polite" className="min-w-0 flex-1">
                <span className="num block text-[0.875rem] font-semibold leading-tight text-muted">부스 {sel.num}</span>
                <b className="line-clamp-2 block text-[1.02rem] leading-snug">{title || "이름 없는 부스"}</b>
              </span>
              <button
                onClick={() => {
                  const el = panelRef.current;
                  el?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
                  el?.focus({ preventScroll: true }); // a screen reader continues from the booth details
                }}
                className="btn-primary min-h-12 shrink-0 rounded-xl px-3.5 text-[0.95rem] font-bold"
              >
                정보 보기
              </button>
              <button onClick={() => (setPick(null), setFocus(undefined))} aria-label="부스 선택 지우기" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-paper text-ink/70 ring-1 ring-line">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          );
        })()}
      </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
      <div className="flex gap-2">
        <input
          aria-label="부스 번호 또는 기업 이름으로 찾기"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          placeholder="부스 번호 또는 기업 이름"
          inputMode="search"
          className="min-h-[3.1rem] min-w-0 flex-1 rounded-2xl bg-white card-edge px-4 text-base"
        />
        {query && (
          <button onClick={() => (setQuery(""), setMsg(""))} className="min-h-[3.1rem] shrink-0 rounded-2xl px-3 font-bold text-muted" aria-label="찾는 말 지우기">
            지우기
          </button>
        )}
        <Button onClick={search}>찾기</Button>
      </div>
      {msg && <p className="m-0 font-bold text-alert">{msg}</p>}

      {(() => {
        // The booth panel: a booth picked on the plan, or one opened from another screen.
        const num = pick?.num ?? (focusBooth ? focus : undefined);
        if (!num) return null;
        const name = pick?.name ?? focusBooth?.[5] ?? "";
        const p = planned.get(num.toUpperCase());
        const ords = today?.order.filter((o) => o.booth === num.toUpperCase()) ?? [];
        // Today's planned visit here: its button is the team check-in. Any other booth keeps a local mark.
        const ord = visitAt(num);
        const arr = ord ? arrival(ord.item.id) : undefined;
        const visited = ord ? !!arr : !!visits[num];
        // Today's visit names the company at a shared booth; otherwise the planned one.
        const who = ord?.company ?? p?.c;
        const pt = pick ?? (focusBooth ? { x: focusBooth[0], y: focusBooth[1] } : null);
        const ll = pt && base ? toLatLng(base, pt.x, pt.y) : focusLL;
        return (
          <section ref={panelRef} tabIndex={-1} aria-label={`부스 ${num}`} className="outline-none scroll-mt-[calc(152px+env(safe-area-inset-top))] scroll-mb-28 rounded-[22px] bg-white p-4 card-edge">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="num m-0 text-[0.9rem] font-semibold text-muted">부스 {num}</p>
                <p className="m-0 text-[1.2rem] font-bold leading-snug">{who?.name ?? name}</p>
                <p className="m-0 mt-1 flex flex-wrap gap-1.5 text-[0.88rem]">
                  {ords.length > 1 && pt
                    ? // Several visits here: tap one to check in and record for it.
                      ords.map((o) => (
                        <button
                          key={o.n}
                          onClick={() => setPick({ num, name, x: pt.x, y: pt.y, layer: pick?.layer ?? focusBooth?.[2] ?? layer, item: o.item.id })}
                          aria-pressed={o === ord}
                          className={`num min-h-[2.4rem] rounded-full px-2.5 py-0.5 font-bold ${o === ord ? "bg-navy text-white" : "bg-white text-navy ring-1 ring-inset ring-navy/30"}`}
                        >
                          {o.n}번째 방문 · {o.item.start}–{hhmm(endOf(o.item))}
                          {o.company ? ` · ${o.company.name}` : ""}
                        </button>
                      ))
                    : ords.map((o) => (
                        <span key={o.n} className="num rounded-full bg-navy px-2.5 py-0.5 font-bold text-white">
                          {o.n}번째 방문 · {o.item.start}–{hhmm(endOf(o.item))}
                        </span>
                      ))}
                  {p ? (
                    <span className="rounded-full bg-navy px-2.5 py-0.5 font-semibold text-white">{p.c.status === "테크투어" ? `테크투어 · ${p.c.date}` : `${p.c.team}조 방문 계획 · ${p.c.date}`}</span>
                  ) : (
                    <span className="rounded-full bg-paper px-2.5 py-0.5 font-semibold text-muted">방문 계획에 없는 부스</span>
                  )}
                  {visited && <span className="rounded-full bg-[#12805c] px-2.5 py-0.5 font-semibold text-white">방문함</span>}
                </p>
              </div>
              <button onClick={() => (setPick(null), setFocus(undefined))} className="min-h-[2.75rem] shrink-0 px-2 font-bold text-muted" aria-label="부스 정보 닫기">
                닫기
              </button>
            </div>
            {(who?.short || who?.product) && <p className="m-0 mt-2 text-[0.98rem]">{who.short || who.product}</p>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              {ord ? (
                !today?.live ? null : !arr ? (
                  <Button tone="ember" onClick={() => void check(ord.item, "arrive").then(() => openRecords(nav, ord.item), () => toast("도착을 저장하지 못했어요. 한 번 더 눌러 주세요."))}>
                    도착 체크인
                  </Button>
                ) : !arr.left ? (
                  <Button onClick={() => void (oneBooth(ord.item) ? endVisit(targetOf(ord.item, who), () => check(ord.item, "leave")) : check(ord.item, "leave"))}>방문 끝</Button>
                ) : (
                  <Button tone="secondary" disabled>
                    마침 <span className="num">{hhmm(lvNow(arr.left).minutes)}</span>
                  </Button>
                )
              ) : other ? null : (
                <Button tone={visits[num] ? "secondary" : "ember"} disabled={saving} onClick={() => void markVisited({ num, name: p?.c.name ?? name, layer: pick?.layer ?? focusBooth?.[2] ?? layer }, !visits[num])}>
                  {visits[num] ? "방문 표시 지우기" : "방문했어요"}
                </Button>
              )}
              {who ? (
                <Button tone="secondary" onClick={() => nav.open({ kind: "company", id: who.id })}>
                  기업 정보
                </Button>
              ) : (
                <LinkButton href={`https://www.google.com/search?q=${encodeURIComponent(`${name} CES 2027`)}`} external>
                  기업 찾아보기
                </LinkButton>
              )}
              {ll && (
                <LinkButton href={googleWalkUrl(ll[0], ll[1])} external>
                  길찾기
                </LinkButton>
              )}
              <LinkButton href={boothPlanUrl(num)} external className={ll ? "" : "col-span-2"}>
                CES 공식 지도
              </LinkButton>
            </div>
            {!other && (
              <div className="mt-3 border-t border-line pt-3">
                <p className="m-0 mb-2 text-[0.95rem] font-bold">이 부스 기록</p>
                <CaptureRow target={{ companyId: who?.id, companyName: who?.name ?? (name || `부스 ${num}`), scheduleId: ord?.item.id }} onList={ord && (() => nav.open({ kind: "booth", id: ord.item.id }))} />
              </div>
            )}
          </section>
        );
      })()}

      {layer !== "city" &&
        (() => {
          // This hall's planned booths and the ones marked visited, as a list to jump from.
          const rows = [...planned.entries()]
            .filter(([b]) => seed!.booths[b][2] === layer && !today?.booths.includes(b))
            .sort((x, y) => Number(y[1].mine) - Number(x[1].mine) || String(x[1].c.date).localeCompare(String(y[1].c.date)));
          const extra = Object.entries(visits).filter(([b, v]) => v.layer === layer && !planned.has(b));
          const dayList = today?.order ?? [];
          if (!rows.length && !extra.length && !dayList.length) return null;
          const open = (b: string, name: string, at = layer, item?: string) => {
            if (at !== layer) {
              // The frame effect resets the view on a hall change; focus makes it zoom to the booth instead.
              setLayer(at);
              setFocus(b);
              const v0 = seed!.booths[b];
              if (v0) setPick({ num: b, name, x: v0[0], y: v0[1], layer: at, item });
              bumpPick();
              if (!wide()) svgRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
              return;
            }
            const fr = base.halls[at]?.bbox;
            const v = seed!.booths[b] ?? null;
            const d = base.dir?.[at]?.find((y) => y[0] === b);
            const x = v ? v[0] : d?.[2];
            const y = v ? v[1] : d?.[3];
            if (x === undefined || y === undefined) return;
            setFocus(undefined);
            setPick({ num: b, name, x, y, layer: at, item });
            const fw = fr ? fr[2] - fr[0] : frame.w;
            const fh = fr ? fr[3] - fr[1] : frame.h;
            const w = Math.max(fw, fh) / 3.2;
            const h = (w * frame.h) / frame.w;
            setView(keepIn({ x: x - w / 2, y: y - h / 2, w, h }, area));
            bumpPick();
            if (!wide()) svgRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
          };
          const hallName = (k: string) => base.halls[k]?.name ?? k;
          return (
            <>
            {dayList.length > 0 && (
              <section aria-label="방문 순서" className="card px-4 py-2">
                <h3 className="m-0 flex items-baseline justify-between py-2 text-[1rem] font-bold">
                  <span>
                    <span className="num">{today!.date}</span> 방문 순서
                  </span>
                  <span className="text-[0.85rem] font-semibold text-muted">
                    방문 <span className="num">{dayList.length}</span>건
                  </span>
                </h3>
                <ol className="m-0 list-none p-0">
                  {dayList.map((o) => {
                    const at = seed!.booths[o.booth][2];
                    const here = at === layer;
                    const c = o.company;
                    return (
                      <li key={`${o.booth}:${o.n}`} className="border-t border-line first:border-0">
                        <div className="flex gap-3 py-3">
                          <span className={`num flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[0.95rem] font-bold text-white ${done(o) ? "bg-[#12805c]" : "bg-navy"}`}>{o.n}</span>
                          <button onClick={() => open(o.booth, c?.name ?? o.item.title, at, o.item.id)} className="min-w-0 flex-1 text-left" aria-label={`${o.n}번째 방문 ${c?.name ?? o.item.title}, 부스 ${o.booth}, 평면도에서 보기`}>
                            <b className="block leading-snug">{c?.name ?? o.item.title}</b>
                            <span className="num block text-[0.95rem] text-muted">
                              {o.item.start}–{hhmm(endOf(o.item))}
                              <span className="block">
                                부스 {o.booth} · {hallName(at)}
                                {!here && <b className="ml-1 font-semibold text-navy">(다른 홀)</b>}
                              </span>
                            </span>
                            {(c?.short || c?.product) && <span className="mt-0.5 block text-[0.92rem] leading-snug">{c.short || c.product}</span>}
                          </button>
                          {c && (
                            <button onClick={() => nav.open({ kind: "company", id: c.id })} className="btn-secondary min-h-[3rem] shrink-0 self-center rounded-xl px-3 text-[0.95rem] font-bold">
                              기업 정보
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}
            {(rows.length > 0 || extra.length > 0) && (
            <section aria-label="이 홀의 다른 부스" className="rounded-[22px] bg-white px-4 py-2 card-edge">
              <h3 className="m-0 py-2 text-[1rem] font-bold">이 홀의 다른 계획·방문한 곳</h3>
              <ul className="m-0 list-none p-0">
                {rows.map(([b, p]) => (
                  <li key={b} className="border-t border-line first:border-0">
                    <button onClick={() => open(b, p.c.name)} className="flex min-h-[3rem] w-full items-center gap-3 py-2 text-left">
                      <span className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${visits[b] ? "bg-[#12805c]" : p.mine ? "bg-navy" : "border-2 border-navy bg-white"}`} />
                      <span className="min-w-0 flex-1">
                        <b className={p.mine ? "" : "text-muted"}>{p.c.name}</b>
                        <span className="num block text-[0.85rem] text-muted">
                          {b} · {p.c.status === "테크투어" ? "테크투어" : `${p.c.team}조`} {p.c.date}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
                {extra.map(([b, v]) => (
                  <li key={b} className="border-t border-line first:border-0">
                    <button onClick={() => open(b, v.name)} className="flex min-h-[3rem] w-full items-center gap-3 py-2 text-left">
                      <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full bg-[#12805c]" />
                      <span className="min-w-0 flex-1">
                        <b>{v.name}</b>
                        <span className="num block text-[0.85rem] text-muted">{b} · 현장에서 추가</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            )}
            </>
          );
        })()}

      {layer !== "city" && (
        <div className="rounded-[20px] bg-white px-4 py-3 text-[0.92rem] card-edge">
          <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-2 p-0">
            <li className="flex items-center gap-2"><i className="num inline-flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[0.85rem] font-bold not-italic text-white">1</i>방문 순서(같은 부스는 5,6)</li>
            <li className="flex items-center gap-2"><i className="inline-block h-4 w-6 rounded-[3px] border-[2.5px] border-[#12805c] bg-[#cdeedd]" />방문한 부스</li>
            <li className="flex items-center gap-2"><i className="inline-block h-4 w-6 rounded-[3px] border-[2.5px] border-navy bg-[#d7e4f5]" />{other ? `${team}조` : "우리 조"} 다른 날</li>
            <li className="flex items-center gap-2"><i className="inline-block h-4 w-6 rounded-[3px] border-2 border-dashed border-[#6f86a6] bg-white" />{other ? "우리 조" : "다른 조"} 계획</li>
            <li className="flex items-center gap-2"><Pill tone="ok">WC</Pill>화장실</li>
            <li className="flex items-center gap-2"><i className="inline-block h-3 w-3 rounded-full bg-alert" />출구</li>
          </ul>
          <p className="m-0 mt-2 text-muted">확대하면 번호 옆에 기업 이름이 보여요. 아무 부스나 누르면 기업 이름이 나와요.{!other && " 방문한 곳은 '방문했어요'로 남겨요."}</p>
        </div>
      )}

      <CesLinks />

      <Section title="위치 공유">
        <p className="m-0 mb-3">{shareStatusText[nav.shareStatus]}</p>
        {shareOn ? (
          <div className="flex flex-col gap-3">
            <p className="m-0 font-bold">지금 방식: 24시간 공유</p>
            <div className="grid grid-cols-1 gap-2">
              <Button
                tone="secondary"
                onClick={async () => {
                  if (settings.sharePaused) return startShare("24h");
                  await setSettings({ sharePaused: true });
                  await sendShareOff();
                }}
              >
                {settings.sharePaused ? "다시 공유" : "잠시 멈춤"}
              </Button>
            </div>
            <Button
              tone="danger"
              onClick={async () => {
                await setSettings({ share: false, sharePaused: false });
                await sendShareOff();
              }}
            >
              공유 끄기
            </Button>
            {mates.length > 0 ? (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {mates.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 border-b border-line pb-2 last:border-0">
                    <span>
                      <b>{memberName(l.id)}</b> <span className="text-muted">· {ago(l.at)}</span>
                    </span>
                    <button onClick={() => nav.open({ kind: "mates", focus: l.id })} className="btn-secondary inline-flex min-h-[3rem] items-center rounded-2xl px-4 font-bold">
                      지도에서 위치 보기
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-muted">지금 보이는 사람이 없어요. 공유를 켠 사람끼리만 보여요.</p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-muted">
              켜면 공유를 켠 참관단(A·B조 모두)끼리 서로의 위치가 지도에 보여요. 위치는 30분이 지나면 지워지고, 출장 기간(1/5~1/9)에 미국 안에서만 보내요.
            </p>
            <Button onClick={() => startShare("24h")}>24시간 공유 켜기(호텔 포함)</Button>
          </div>
        )}
      </Section>
      </div>
    </div>
  );
}
