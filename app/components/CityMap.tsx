// The night-blue city map: the day's route as one lit ribbon, numbered stops, teammates.
// Drawn from the app's own OSM extract (no tiles, works offline).
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPE, type ReactNode } from "react";
import { Icon } from "./Icon";
import { fitBox, legOf, legPath, legText, midOf, type MapStop, type XY } from "../lib/geo";
import { walking, type StopKey } from "../lib/route";
import { useApp } from "../lib/store";
import type { MapBase } from "../lib/types";
import { arrowsAlong, GLYPH, legPoints, offsetLine, pathOf, placeLabels, staticMarks, textWidth, type MarkKind } from "./mapMarks";

export interface Mate {
  id: string;
  label: string; // short name shown in the dot ("나" for this phone)
  name?: string; // full name, shown above the dot when focused
  team: "A" | "B";
  me?: boolean;
  xy: XY;
  stale: boolean;
  acc: number;
  /** Placed at the building of the member's last check-in (no live position): drawn as a tag, not a dot. */
  checkin?: boolean;
}

type View = { x: number; y: number; w: number; h: number };
const ROAD_W: Record<number, number> = { 1: 16, 2: 10, 3: 6, 4: 4 };

export function CityMap({
  base,
  stops,
  next,
  done,
  mates = [],
  interactive = false,
  className = "",
  label,
  children,
  inset,
  focusId,
  onExpand,
}: {
  base: MapBase;
  stops: MapStop[];
  next?: number; // index in stops of the stop the member is heading to
  done?: number; // stops before this index are behind us
  mates?: Mate[];
  interactive?: boolean;
  className?: string;
  label: string;
  children?: ReactNode;
  /** Pixels at each edge covered by overlays (title, chips, the sheet below); the route stays clear of them. */
  inset?: { top?: number; right?: number; bottom?: number; left?: number };
  /** A mate to centre and enlarge (about 600 m across), shown only inside the app. */
  focusId?: string;
  /** When given, a tap on the map (not a drag) and the expand button open a full-screen view. */
  onExpand?: () => void;
}) {
  // The frame follows the box's shape, so the route fills a wide desk screen and a tall phone alike.
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 400, h: 320 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (el.clientWidth && el.clientHeight) setSize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight) setSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Real street paths between the buildings (walk or shuttle); a gentle curve when none is known.
  const { seed } = useApp();
  const legs = useMemo(
    () =>
      stops.slice(1).map((s, i) => {
        const a = stops[i];
        const road = legOf(seed, a.key, s.key);
        const walk = walking(a.key as StopKey, s.key as StopKey);
        // Out and back along the same street: both legs are drawn as lanes beside each other.
        const twin = stops.slice(1).some((t, j) => j !== i && stops[j].key === s.key && t.key === a.key);
        // Without a street path, both directions of a pair follow one curve (else they bend apart).
        const line = road?.pts.length ? road.pts : twin && a.key > s.key ? legPoints([], s.xy, a.xy).reverse() : legPoints([], a.xy, s.xy);
        // A shuttle leg also shows the walks to and from the boarding points, and the points themselves.
        const cut = road?.cut && road.cut[1] < line.length ? road.cut : undefined;
        const ride = cut ? line.slice(cut[0], cut[1] + 1) : undefined;
        const stopsOn = cut && road ? [{ xy: line[cut[0]], name: road.board?.name ?? "셔틀 승차" }, { xy: line[cut[1]], name: road.alight?.name ?? "셔틀 하차" }] : [];
        return { d: road?.d ?? legPath(a.xy, s.xy), mid: ride ? midOf(ride) : road ? midOf(road.pts) : line[Math.floor(line.length / 2)], walk: road ? road.mode === "walk" : walk, text: legText(road, walk), pts: road?.pts ?? [], line, twin, cut, stopsOn };
      }),
    [seed, stops],
  );
  const marks = useMemo(() => staticMarks(base), [base]);
  const points = [...stops.map((s) => s.xy), ...legs.flatMap((l) => l.pts), ...mates.map((m) => m.xy)];
  const pointsKey = points.map((p) => p.map(Math.round).join(",")).join(";");
  const stopsKey = stops.map((s) => s.key).join(">");
  const it = { top: 0, right: 0, bottom: 0, left: 0, ...inset };
  const insetKey = `${it.top},${it.right},${it.bottom},${it.left}`;
  const frame = useMemo(() => {
    // Fit the points into the clear part of the box, then grow the view to the whole box.
    const iw = Math.max(80, size.w - it.left - it.right);
    const ih = Math.max(80, size.h - it.top - it.bottom);
    const f = fitBox(points, iw / ih);
    const k = f.w / iw;
    return { x: f.x - it.left * k, y: f.y - it.top * k, w: size.w * k, h: size.h * k };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey, size.w, size.h, insetKey]);
  const [view, setView] = useState<View>(frame);
  const anim = useRef(0);
  // Where a running glide is heading, so quick repeated taps add up from there, not from mid-way.
  const goal = useRef<View | null>(null);
  const stopGlide = () => {
    cancelAnimationFrame(anim.current);
    goal.current = null;
  };
  // Once someone pans or zooms, new positions no longer re-frame the map; "처음" hands control back.
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) {
      stopGlide();
      setView(frame);
    }
  }, [frame]);
  // A box that changes size (window resized, phone turned) keeps a moved map's centre and scale.
  const lastSize = useRef(size);
  useEffect(() => {
    const was = lastSize.current;
    lastSize.current = size;
    if (!touched.current || (was.w === size.w && was.h === size.h)) return;
    stopGlide();
    setView((v) => {
      const k = v.w / Math.max(1, was.w);
      const w = size.w * k;
      const h = size.h * k;
      return { x: v.x + v.w / 2 - w / 2, y: v.y + v.h / 2 - h / 2, w, h };
    });
  }, [size]);
  // A different day (another set of stops) starts from its own whole view again.
  useEffect(() => {
    touched.current = false;
    stopGlide();
    setView(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopsKey]);
  // Zoom to a person only when they are picked (not on every position update, so a pinch stays);
  // dropping the pick, or the person leaving the list, hands the map back to the whole view.
  const focusMate = focusId ? mates.find((m) => m.id === focusId) : undefined;
  const focusOn = focusMate ? focusMate.id : "";
  const hadFocus = useRef("");
  useEffect(() => {
    stopGlide();
    if (focusMate) {
      touched.current = true;
      const w = 600;
      const h = (w * size.h) / Math.max(1, size.w);
      setView({ x: focusMate.xy[0] - w / 2, y: focusMate.xy[1] - h / 2, w, h });
    } else if (hadFocus.current) {
      touched.current = false;
      setView(frame);
    }
    hadFocus.current = focusOn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusOn, size.w, size.h]);
  // Two maps can be on screen at once (the full-screen one over the small one): ids must not collide.
  const uid = useId().replace(/:/g, "");
  const reduceMotion = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ v: View; x: number; y: number; dist: number } | null>(null);

  // Zoom limits follow the box: in to about 250 m across, out to a little past the whole day.
  // (A fixed 6 km cap made "−" zoom in on a wide desk screen, whose whole view is wider than that.)
  const maxW = Math.max(1500, frame.w * 1.8);
  const scaled = (v: View, k: number, fx = 0.5, fy = 0.5): View => {
    const w = Math.min(maxW, Math.max(250, v.w * k));
    const r = w / v.w;
    return { x: v.x + v.w * (1 - r) * fx, y: v.y + v.h * (1 - r) * fy, w, h: v.h * r };
  };
  // Buttons glide to the new view (about a quarter second) instead of jumping.
  const viewNow = useRef(view);
  viewNow.current = view;
  const aim = () => goal.current ?? viewNow.current;
  const glide = (to: View) => {
    stopGlide();
    const from = viewNow.current;
    if (reduceMotion) return setView(to);
    goal.current = to;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0) / 240));
      const e = 1 - Math.pow(1 - p, 3);
      setView({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e });
      if (p < 1) anim.current = requestAnimationFrame(step);
      else goal.current = null;
    };
    anim.current = requestAnimationFrame(step);
    // If frames are held back (a busy or hidden page), still land on the target.
    setTimeout(() => {
      if (goal.current === to) {
        stopGlide();
        setView(to);
      }
    }, 400);
  };
  useEffect(() => () => cancelAnimationFrame(anim.current), []);
  // A tap (no drag, short) opens the full-screen view when the caller offers one.
  const tap = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null);
  // The wheel zooms around the pointer and does not scroll the page (needs a non-passive listener).
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !interactive) return;
    const onWheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect();
      if (!e.deltaY || !r.width || !r.height) return;
      e.preventDefault();
      stopGlide();
      touched.current = true;
      const k = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 300 : 1) * 0.0025)));
      setView((v) => scaled(v, k, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive, maxW]);
  const start = (v: View) => {
    const ps = [...pointers.current.values()];
    gesture.current = {
      v,
      x: ps.reduce((a, p) => a + p.x, 0) / ps.length,
      y: ps.reduce((a, p) => a + p.y, 0) / ps.length,
      dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0,
    };
  };
  const release = (id: number) => {
    pointers.current.delete(id);
    if (pointers.current.size) start(viewNow.current);
    else gesture.current = null;
  };
  const handlers = interactive
    ? {
        onPointerDown: (e: RPE<SVGSVGElement>) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          stopGlide();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          tap.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), moved: false } : null;
          start(viewNow.current);
        },
        onPointerMove: (e: RPE<SVGSVGElement>) => {
          const g = gesture.current;
          const el = svgRef.current;
          if (!g || !el || !pointers.current.has(e.pointerId)) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          // Until a finger travels 8 px it may still be a tap: the map stays still, so a tap never also drags.
          if (tap.current) {
            if (Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) <= 8) return;
            tap.current.moved = true;
          }
          const ps = [...pointers.current.values()];
          if (ps.length > 1 && g.dist > 0) {
            // Pinch: the spot between the fingers stays under them, and moving both fingers pans.
            const d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
            if (!(d > 0)) return;
            const r = el.getBoundingClientRect();
            const mx = (ps[0].x + ps[1].x) / 2;
            const my = (ps[0].y + ps[1].y) / 2;
            const z = scaled(g.v, g.dist / d, (g.x - r.left) / r.width, (g.y - r.top) / r.height);
            const k = z.w / r.width;
            touched.current = true;
            setView({ ...z, x: z.x - (mx - g.x) * k, y: z.y - (my - g.y) * k });
            return;
          }
          const k = g.v.w / el.clientWidth;
          touched.current = true;
          setView({ ...g.v, x: g.v.x - (e.clientX - g.x) * k, y: g.v.y - (e.clientY - g.y) * k });
        },
        onPointerUp: (e: RPE<SVGSVGElement>) => {
          const t = tap.current;
          release(e.pointerId);
          tap.current = null;
          if (onExpand && t && !t.moved && performance.now() - t.t < 350) onExpand();
        },
        onPointerCancel: (e: RPE<SVGSVGElement>) => {
          tap.current = null;
          release(e.pointerId);
        },
        onLostPointerCapture: (e: RPE<SVGSVGElement>) => {
          if (!pointers.current.has(e.pointerId)) return;
          tap.current = null;
          release(e.pointerId);
        },
      }
    : {};

  // One unit is about 3.75 screen pixels whatever the box size, so labels and dots look the same on a
  // phone and on a wide desk screen (tied to the view width alone, they grew huge on a wide screen).
  const u = (view.w / Math.max(1, size.w)) * (size.w < 640 ? 4.1 : 5.2);
  const nextIdx = next ?? -1;
  const doneIdx = done ?? 0;
  // Lanes for out-and-back legs (about 4 px either side of the street) and the arrows along each leg.
  // Worked out again only when the zoom changes, not on every frame of a drag.
  const uKey = Math.round(u * 100) / 100;
  const lanes = useMemo(() => {
    const placed: XY[] = [];
    return legs.map((l, i) => {
      const line = l.twin ? offsetLine(l.line, uKey * 1.1) : l.line;
      // The return lane of a pair puts its arrows half a step later, so the lanes' arrows never sit side by side.
      const later = l.twin && legs.findIndex((x, j) => x.twin && stops[j].key === stops[i + 1].key && stops[j + 1].key === stops[i].key) < i;
      // Where two different legs share a street, an arrow that would sit on another leg's arrow is left out.
      // On a shuttle leg the arrows run along the ride only (the walks are dotted).
      const run = l.cut ? line.slice(l.cut[0], l.cut[1] + 1) : line;
      const arrows = i + 1 <= doneIdx ? [] : arrowsAlong(run, uKey * 16, uKey * 5, { xy: l.mid, r: uKey * 6.5 }, later ? uKey * 8 : 0).filter((a) => !placed.some((p) => Math.hypot(p[0] - a.xy[0], p[1] - a.xy[1]) < uKey * 3));
      placed.push(...arrows.map((a) => a.xy));
      return { d: l.twin ? pathOf(line) : l.d, line, arrows };
    });
  }, [legs, stops, uKey, doneIdx]);

  // Names on the map: the day's stops always; hall names and well-known places where there is room.
  const near = (a: XY, b: XY, d: number) => Math.hypot(a[0] - b[0], a[1] - b[1]) < d;
  const inView = (xy: XY) => xy[0] > view.x && xy[0] < view.x + view.w && xy[1] > view.y && xy[1] < view.y + view.h;
  const shown = stops.map((s, i) => !(s.key === "hotel" && i > 0 && stops[0].key === "hotel" && i === stops.length - 1));
  // The hotel is drawn once (as the first stop): on the way back it is also the next stop.
  const last = stops.length - 1;
  const nextAt = (i: number) => i === nextIdx || (i === 0 && last > 0 && !shown[last] && nextIdx === last);
  const stopR = (i: number) => u * (nextAt(i) ? 2.6 : 2.1);
  const legBox = legs.map((l, i) => {
    const fs = u * 2.4;
    const w = textWidth(l.text, fs) + u * 2.4;
    return { x: l.mid[0] - w / 2, y: l.mid[1] - fs * 0.95, w, h: fs * 1.7, on: !(i + 1 <= doneIdx && !interactive) };
  });
  // Larger type on a phone (about 12 px for stops, 10 px for other places).
  const small = size.w < 640;
  const STOP_FS = u * (small ? 3 : 2.5);
  const MARK_FS = u * (small ? 2.5 : 2.1);
  const HALL_FS = u * (small ? 2.4 : 2);
  const ROAD_FS = u * (small ? 2.3 : 1.9);
  type Cand = { type: "stop" | "hall" | "mark"; text: string; icon?: MarkKind; xy: XY; w: number; h: number; gap: number; must?: boolean; center?: boolean; far?: boolean; i?: number };
  const cands: Cand[] = [];
  stops.forEach((s, i) => {
    if (!shown[i]) return;
    const text = s.key === "hotel" ? "숙소" : s.name;
    cands.push({ type: "stop", i, text, icon: s.key === "hotel" ? "hotel" : "expo", xy: s.xy, w: textWidth(text, STOP_FS) + STOP_FS * 2.7, h: STOP_FS * 1.9, gap: stopR(i) + u * 0.8, must: true });
  });
  // Each boarding point once (a stop used twice in a day shows one sign), the legs still ahead first.
  const signs: { b: { xy: XY; name: string }; i: number }[] = [];
  for (const i of legs.map((_, i) => i).sort((a, b) => Number(a + 1 <= doneIdx) - Number(b + 1 <= doneIdx) || a - b))
    for (const b of legs[i].stopsOn) if (!signs.some((s) => near(s.b.xy, b.xy, 30))) signs.push({ b, i });
  signs.forEach(({ b, i }) => {
    if ((i + 1 <= doneIdx && !interactive) || !inView(b.xy)) return;
    // Named where there is room (zoom in to see them all); the signs themselves always show.
    cands.push({ type: "mark", text: b.name, icon: "bus", xy: b.xy, w: textWidth(b.name, MARK_FS) + MARK_FS * 2.7, h: MARK_FS * 1.9, gap: u * 1.8, far: true });
  });
  if (view.w < 2600)
    for (const h of marks.halls) {
      if (inView(h.xy) && !stops.some((s) => near(s.xy, h.xy, 150))) cands.push({ type: "hall", text: h.label, xy: h.xy, w: textWidth(h.label, HALL_FS), h: HALL_FS * 1.2, gap: 0, center: true });
    }
  for (const l of marks.landmarks) {
    if ((l.tier === 2 && view.w > 5200) || (l.tier === 3 && view.w > 2800) || !inView(l.xy) || stops.some((s) => near(s.xy, l.xy, 260))) continue;
    cands.push({ type: "mark", text: l.label, icon: l.kind, xy: l.xy, w: textWidth(l.label, MARK_FS) + MARK_FS * 2.7, h: MARK_FS * 1.9, gap: u * 1.4 });
  }
  const placed = placeLabels(cands, [
    ...stops.flatMap((s, i) => (shown[i] ? [{ x: s.xy[0] - stopR(i), y: s.xy[1] - stopR(i), w: stopR(i) * 2, h: stopR(i) * 2 }] : [])),
    ...legBox.filter((b) => b.on),
    // The bus signs stay visible under the names.
    ...signs.map(({ b }) => ({ x: b.xy[0] - u * 1.6, y: b.xy[1] - u * 1.6, w: u * 3.2, h: u * 3.2 })),
    ...mates.map((m) => ({ x: m.xy[0] - u * 2.9, y: m.xy[1] - u * 2.9, w: u * 5.8, h: u * 5.8 })),
    // The zoom buttons in the top right corner (72 px wide).
    ...(interactive ? [((k) => ({ x: view.x + view.w - 76 * k, y: view.y, w: 76 * k, h: (onExpand ? 236 : 172) * k }))(view.w / Math.max(1, size.w))] : []),
  ], ((k) => ({ x: view.x + it.left * k, y: view.y + it.top * k, w: view.w - (it.left + it.right) * k, h: view.h - (it.top + it.bottom) * k }))(view.w / Math.max(1, size.w))); // clear of the title, chips and buttons laid over the map
  const pillLabel = (c: Cand, p: { x: number; y: number; w: number; h: number }, k: number) => {
    const fs = c.type === "stop" ? STOP_FS : MARK_FS;
    const i = c.i ?? -1;
    const isNext = c.type === "stop" && nextAt(i);
    const past = c.type === "stop" && i < doneIdx && !isNext;
    const tone =
      c.type === "mark"
        ? { bg: "#0a1e3c", line: "#2b5a92", text: "#d6e6f8", badge: "#173a66", glyph: "#7fd3f6", weight: 600 }
        : isNext
          ? { bg: "#ff7a2f", line: "#ffd2b5", text: "#0a1e3c", badge: "#0a1e3c", glyph: "#ffb37f", weight: 800 }
          : past
            ? { bg: "#294a78", line: "#3c5f8f", text: "#c9d6e8", badge: "#1d3b63", glyph: "#9db4d3", weight: 700 }
            : { bg: "#f4f8fc", line: "#0a1e3c", text: "#0a1e3c", badge: "#0a1e3c", glyph: "#7fd3f6", weight: 800 };
    const r = p.h / 2;
    const g = p.h * 0.5; // glyph box
    return (
      <g key={`lb${k}`} opacity={c.type === "mark" ? 0.92 : 1}>
        <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={r} fill={tone.bg} fillOpacity={c.type === "mark" ? 0.86 : 1} stroke={tone.line} strokeWidth={u * (c.type === "mark" ? 0.18 : 0.28)} />
        <circle cx={p.x + r} cy={p.y + r} r={r * 0.74} fill={tone.badge} />
        {c.icon && (
          <path d={GLYPH[c.icon]} transform={`translate(${p.x + r - g / 2} ${p.y + r - g / 2}) scale(${g / 24})`} fill="none" stroke={tone.glyph} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
        )}
        <text x={p.x + p.h * 0.98} y={p.y + r + fs * 0.36} fontSize={fs} fill={tone.text} fontWeight={tone.weight} fontFamily="Pretendard Variable, sans-serif">
          {c.text}
        </text>
      </g>
    );
  };

  return (
    <div ref={box} className={`relative overflow-hidden bg-night ${className}`}>
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid slice"
        className={`block h-full w-full select-none ${interactive ? "touch-none" : ""}`}
        role="img"
        aria-label={label}
        {...handlers}
      >
        <defs>
          <linearGradient id={`ribbon${uid}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#7fd3f6" />
            <stop offset="1" stopColor="#ff7a2f" />
          </linearGradient>
          <filter id={`glow${uid}`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation={u * 0.9} />
          </filter>
        </defs>
        <rect x={view.x - view.w} y={view.y - view.h} width={view.w * 3} height={view.h * 3} fill="#0a1e3c" />
        {base.osm.roads.map(([name, cls, d], i) => (
          <path key={i} d={d} fill="none" stroke={cls <= 1 ? "#24497d" : "#1a3a66"} strokeWidth={ROAD_W[cls] ?? 4} strokeLinecap="round" aria-label={name} />
        ))}
        {base.osm.bld.map(([name, d], i) => (
          <path key={i} aria-label={name} d={d} fill="#12305a" stroke="#1e4377" strokeWidth={2} />
        ))}
        {Object.entries(base.halls).map(([k, h]) => (
          <path key={k} d={h.hull} fill="#7fd3f6" fillOpacity={0.08} stroke="#7fd3f6" strokeOpacity={0.35} strokeWidth={3} />
        ))}
        {/* A few street names, quiet, along the street. */}
        {view.w < 7000 &&
          marks.roads.map((r, i) => {
            const fs = ROAD_FS;
            if (r.len < textWidth(r.text, fs) * 1.25 || !inView(r.xy)) return null;
            return (
              <text key={`rd${i}`} transform={`translate(${r.xy[0]} ${r.xy[1]}) rotate(${r.angle})`} y={fs * 0.35} fontSize={fs} textAnchor="middle" fill="#5a82b4" fontWeight={600} letterSpacing={fs * 0.04} paintOrder="stroke" stroke="#0a1e3c" strokeWidth={u * 0.7} strokeLinejoin="round" fontFamily="Pretendard Variable, sans-serif">
                {r.text}
              </text>
            );
          })}
        {placed.map((p, k) => {
          const c = cands[k];
          if (!p || c.type !== "hall") return null;
          return (
            <text key={`hl${k}`} x={c.xy[0]} y={c.xy[1] + u * 0.7} fontSize={HALL_FS} textAnchor="middle" fill="#7fd3f6" fillOpacity={0.8} fontWeight={700} fontFamily="Pretendard Variable, sans-serif">
              {c.text}
            </text>
          );
        })}

        {/* The ribbon along the streets: a shuttle ride is a solid line, a walk a row of dots.
            Legs already done stay faint, the rest glow. */}
        {legs.map((l, i) => {
          const past = i + 1 <= doneIdx;
          const dots = l.walk ? `0 ${u * 1.25}` : undefined;
          // Shuttle legs: the ride is the ribbon; the walks to and from the boarding points are dotted.
          const ln = lanes[i].line;
          const ride = l.cut ? pathOf(ln.slice(l.cut[0], l.cut[1] + 1)) : lanes[i].d;
          const walks = l.cut ? [ln.slice(0, l.cut[0] + 1), ln.slice(l.cut[1])].filter((w) => w.length > 1).map(pathOf) : [];
          return (
            <g key={`leg${i}`}>
              {walks.map((w, k) => (
                <path key={k} d={w} fill="none" stroke={past ? "#3c5f8f" : "#7fd3f6"} strokeWidth={u * 0.95} strokeLinecap="round" strokeDasharray={`0 ${u * 1.25}`} />
              ))}
              {!past && <path d={ride} fill="none" stroke={`url(#ribbon${uid})`} strokeWidth={u * 1.6} strokeLinecap="round" strokeLinejoin="round" opacity={0.5} filter={`url(#glow${uid})`} />}
              <path
                d={ride}
                fill="none"
                stroke={past ? "#3c5f8f" : `url(#ribbon${uid})`}
                strokeWidth={u * (l.walk ? 0.95 : past ? 0.45 : 0.7)}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={dots ?? (past ? `${u} ${u * 0.8}` : undefined)}
              />
              {/* Which way to go: a light pulse runs along the leg, and arrow heads point the way. */}
              {!past && !reduceMotion && (
                <path d={lanes[i].d} fill="none" stroke="#ffffff" strokeOpacity={0.75} strokeWidth={u * 0.42} strokeLinecap="round" strokeDasharray={`${u * 2.6} ${u * 13.4}`}>
                  <animate attributeName="stroke-dashoffset" from={u * 16} to={0} dur="1.4s" repeatCount="indefinite" />
                </path>
              )}
              {!past &&
                lanes[i].arrows.map((a, k) => (
                  <path key={k} d={`M${-u * 0.68} ${-u * 0.78}L${u * 0.92} 0L${-u * 0.68} ${u * 0.78}Z`} transform={`translate(${a.xy[0]} ${a.xy[1]}) rotate(${a.angle})`} fill="#ffffff" stroke="#0a1e3c" strokeWidth={u * 0.24} strokeLinejoin="round" paintOrder="stroke" />
                ))}
            </g>
          );
        })}

        {/* Where to get on and off the shuttle: a small bus sign at each boarding point. */}
        {signs.map(({ b, i }, k) => {
            const r = u * 1.35;
            const past = i + 1 <= doneIdx;
            return (
              <g key={`bs${k}`} opacity={past ? 0.55 : 1}>
                <rect x={b.xy[0] - r} y={b.xy[1] - r} width={r * 2} height={r * 2} rx={r * 0.45} fill="#ffb547" stroke="#0a1e3c" strokeWidth={u * 0.3} />
                <path d={GLYPH.bus} transform={`translate(${b.xy[0] - r * 0.8} ${b.xy[1] - r * 0.8}) scale(${(r * 1.6) / 24})`} fill="none" stroke="#0a1e3c" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
              </g>
            );
          })}

        {stops.map((s, i) => {
          const isNext = nextAt(i);
          const past = i < doneIdx && !isNext;
          const r = stopR(i);
          const hotel = s.key === "hotel";
          // Hotel is the first and last stop: draw it once.
          if (hotel && i > 0 && stops[0].key === "hotel" && i === stops.length - 1) return null;
          return (
            <g key={`st${i}`}>
              {isNext && (
                <circle cx={s.xy[0]} cy={s.xy[1]} r={r * 1.9} fill="#ff7a2f" opacity={0.22} className="motion-safe:animate-ping [transform-box:fill-box] [transform-origin:center]" />
              )}
              <circle cx={s.xy[0]} cy={s.xy[1]} r={r} fill={isNext ? "#ff7a2f" : past ? "#294a78" : "#f4f8fc"} stroke="#0a1e3c" strokeWidth={u * 0.45} />
              <text x={s.xy[0]} y={s.xy[1] + r * 0.36} fontSize={r * 1.05} textAnchor="middle" fontWeight={700} fill={isNext ? "#0a1e3c" : past ? "#9db4d3" : "#0a1e3c"} fontFamily="Sora, Pretendard Variable, sans-serif">
                {hotel ? "H" : s.n}
              </text>
            </g>
          );
        })}

        {/* How each leg is made: "셔틀 4.0km", "도보 7분". */}
        {legs.map((l, i) => {
          if (i + 1 <= doneIdx && !interactive) return null;
          const fs = u * 2.4;
          const w = textWidth(l.text, fs) + u * 2.4;
          return (
            <g key={`lt${i}`} transform={`translate(${l.mid[0]} ${l.mid[1]})`} opacity={i + 1 <= doneIdx ? 0.55 : 1}>
              <rect x={-w / 2} y={-fs * 0.95} width={w} height={fs * 1.7} rx={fs * 0.85} fill="#0a1e3c" stroke={l.walk ? "#7fd3f6" : "#ffb37f"} strokeWidth={u * 0.22} />
              <text y={fs * 0.32} fontSize={fs} textAnchor="middle" fill="#fff" fontWeight={700} fontFamily="Pretendard Variable, sans-serif">
                {l.text}
              </text>
            </g>
          );
        })}

        {/* Well-known places first, then the day's own stops on top. */}
        {placed.map((p, k) => {
          const c = cands[k];
          if (!p || c.type !== "mark") return null;
          // A shuttle stop's name is tied to its bus sign by a thin line (it may sit a little away).
          if (c.icon === "bus") {
            const lx = Math.max(p.x, Math.min(c.xy[0], p.x + p.w));
            const ly = Math.max(p.y, Math.min(c.xy[1], p.y + p.h));
            return (
              <g key={`mk${k}`}>
                <line x1={c.xy[0]} y1={c.xy[1]} x2={lx} y2={ly} stroke="#ffb547" strokeWidth={u * 0.22} strokeOpacity={0.8} />
                {pillLabel(c, p, k)}
              </g>
            );
          }
          return (
            <g key={`mk${k}`}>
              <circle cx={c.xy[0]} cy={c.xy[1]} r={u * 0.75} fill="#7fd3f6" stroke="#0a1e3c" strokeWidth={u * 0.3} />
              {pillLabel(c, p, k)}
            </g>
          );
        })}
        {placed.map((p, k) => (p && cands[k].type === "stop" ? pillLabel(cands[k], p, k) : null))}

        {[...mates].sort((a, b) => Number(a.id === focusId) - Number(b.id === focusId)).map((m) => {
          const r = u * 2.9;
          const on = m.id === focusId;
          return (
            <g key={m.id} opacity={m.stale && !on ? 0.5 : 1}>
              {on && (
                <>
                  <circle cx={m.xy[0]} cy={m.xy[1]} r={r * 2.1} fill="none" stroke="#ff7a2f" strokeWidth={u * 0.7}>
                    {!reduceMotion && <animate attributeName="r" values={`${r * 1.6};${r * 2.6};${r * 1.6}`} dur="2.4s" repeatCount="indefinite" />}
                  </circle>
                  <text x={m.xy[0]} y={m.xy[1] - r * 3.1} fontSize={r * 1.1} textAnchor="middle" fill="#fff" fontWeight={800} paintOrder="stroke" stroke="#0a1e3c" strokeWidth={u * 1.2} strokeLinejoin="round">
                    {m.name ?? m.label}
                  </text>
                </>
              )}
              {!m.checkin && <circle cx={m.xy[0]} cy={m.xy[1]} r={Math.max(m.acc, r * 1.4)} fill="#7fd3f6" opacity={0.12} />}
              {m.checkin ? (
                <rect x={m.xy[0] - r} y={m.xy[1] - r} width={r * 2} height={r * 2} rx={r * 0.45} fill={m.me ? "#ffffff" : m.team === "A" ? "#2f7fe0" : "#18a879"} stroke={m.me ? "#ff7a2f" : "#fff"} strokeWidth={u * 0.5} strokeDasharray={`${u * 0.9} ${u * 0.6}`} />
              ) : (
                <circle cx={m.xy[0]} cy={m.xy[1]} r={r} fill={m.me ? "#ffffff" : m.team === "A" ? "#2f7fe0" : "#18a879"} stroke={m.me ? "#ff7a2f" : "#fff"} strokeWidth={u * 0.5} />
              )}
              <text x={m.xy[0]} y={m.xy[1] + r * 0.33} fontSize={m.label.length > 1 ? r * 0.82 : r * 1.05} textAnchor="middle" fill={m.me ? "#0a1e3c" : "#fff"} fontWeight={700}>
                {m.label}
              </text>
            </g>
          );
        })}
      </svg>
      {interactive && (
        <div className="absolute right-3 top-3 flex flex-col gap-2">
          {onExpand && (
            <button type="button" onClick={onExpand} className="flex h-14 w-12 flex-col items-center justify-center gap-0.5 rounded-2xl bg-white/95 text-night shadow-lg" aria-label="지도 크게 보기">
              <Icon name="expand" size={20} />
              <span className="text-[0.68rem] font-bold leading-none">크게</span>
            </button>
          )}
          <div className="flex flex-col overflow-hidden rounded-2xl bg-white/95 shadow-lg">
            <button type="button" disabled={view.w <= 251} onClick={() => ((touched.current = true), glide(scaled(aim(), 1 / 1.6)))} className="h-12 w-12 text-[1.5rem] font-bold text-night disabled:text-night/30" aria-label="확대">
              +
            </button>
            <button type="button" disabled={view.w >= maxW - 1} onClick={() => ((touched.current = true), glide(scaled(aim(), 1.6)))} className="h-12 w-12 border-t border-line text-[1.5rem] font-bold text-night disabled:text-night/30" aria-label="축소">
              −
            </button>
            <button type="button" onClick={() => ((touched.current = false), glide(frame))} className="h-12 w-12 border-t border-line text-[0.8rem] font-bold text-night" aria-label="처음 크기로">
              처음
            </button>
          </div>
        </div>
      )}
      <p className="pointer-events-none absolute bottom-1 right-2 m-0 text-[0.62rem] text-white/45">© OpenStreetMap contributors (ODbL)</p>
      {children}
    </div>
  );
}
