// The night-blue city map: the day's route as one lit ribbon, numbered stops, teammates.
// Drawn from the app's own OSM extract (no tiles, works offline).
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE, type ReactNode } from "react";
import { fitBox, legOf, legPath, legText, midOf, type MapStop, type XY } from "../lib/geo";
import { walking, type StopKey } from "../lib/route";
import { useApp } from "../lib/store";
import type { MapBase } from "../lib/types";

export interface Mate {
  id: string;
  label: string; // short name shown in the dot ("나" for this phone)
  name?: string; // full name, shown above the dot when focused
  team: "A" | "B";
  me?: boolean;
  xy: XY;
  stale: boolean;
  acc: number;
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
}) {
  // The frame follows the box's shape, so the route fills a wide desk screen and a tall phone alike.
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 400, h: 320 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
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
        return { d: road?.d ?? legPath(a.xy, s.xy), mid: road ? midOf(road.pts) : ([(a.xy[0] + s.xy[0]) / 2, (a.xy[1] + s.xy[1]) / 2] as XY), walk: road ? road.mode === "walk" : walk, text: legText(road, walk), pts: road?.pts ?? [] };
      }),
    [seed, stops],
  );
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
  // Once someone pans or zooms, new positions no longer re-frame the map; "처음" hands control back.
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) setView(frame);
  }, [frame]);
  // A different day (another set of stops) starts from its own whole view again.
  useEffect(() => {
    touched.current = false;
    setView(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopsKey]);
  // Zoom to a person only when they are picked (not on every position update, so a pinch stays);
  // dropping the pick, or the person leaving the list, hands the map back to the whole view.
  const focusMate = focusId ? mates.find((m) => m.id === focusId) : undefined;
  const focusOn = focusMate ? focusMate.id : "";
  const hadFocus = useRef("");
  useEffect(() => {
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
  }, [focusOn, size.w > 0]);
  const reduceMotion = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ v: View; x: number; y: number; dist: number } | null>(null);

  const scaled = (v: View, k: number): View => {
    const w = Math.min(6000, Math.max(250, v.w * k));
    const r = w / v.w;
    return { x: v.x + (v.w * (1 - r)) / 2, y: v.y + (v.h * (1 - r)) / 2, w, h: v.h * r };
  };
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
    if (pointers.current.size) start(view);
    else gesture.current = null;
  };
  const handlers = interactive
    ? {
        onPointerDown: (e: RPE<SVGSVGElement>) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          start(view);
        },
        onPointerMove: (e: RPE<SVGSVGElement>) => {
          const g = gesture.current;
          const el = svgRef.current;
          if (!g || !el || !pointers.current.has(e.pointerId)) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const ps = [...pointers.current.values()];
          if (ps.length > 1 && g.dist > 0) {
            const d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
            touched.current = true;
            if (d > 0) setView(scaled(g.v, g.dist / d));
            return;
          }
          const k = g.v.w / el.clientWidth;
          touched.current = true;
          setView({ ...g.v, x: g.v.x - (e.clientX - g.x) * k, y: g.v.y - (e.clientY - g.y) * k });
        },
        onPointerUp: (e: RPE<SVGSVGElement>) => release(e.pointerId),
        onPointerCancel: (e: RPE<SVGSVGElement>) => release(e.pointerId),
        onWheel: (e: React.WheelEvent) => {
          touched.current = true;
          setView((v) => scaled(v, e.deltaY > 0 ? 1.2 : 1 / 1.2));
        },
      }
    : {};

  const u = view.w / 100; // one unit = 1 % of the visible width, so marks keep their size
  const nextIdx = next ?? -1;
  const doneIdx = done ?? 0;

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
          <linearGradient id="ribbon" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#7fd3f6" />
            <stop offset="1" stopColor="#ff7a2f" />
          </linearGradient>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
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

        {/* The ribbon along the streets: a shuttle ride is a solid line, a walk a row of dots.
            Legs already done stay faint, the rest glow. */}
        {legs.map((l, i) => {
          const past = i + 1 <= doneIdx;
          const dots = l.walk ? `0 ${u * 1.25}` : undefined;
          return (
            <g key={`leg${i}`}>
              {!past && <path d={l.d} fill="none" stroke="url(#ribbon)" strokeWidth={u * 1.6} strokeLinecap="round" strokeLinejoin="round" opacity={0.5} filter="url(#glow)" />}
              <path
                d={l.d}
                fill="none"
                stroke={past ? "#3c5f8f" : "url(#ribbon)"}
                strokeWidth={u * (l.walk ? 0.95 : past ? 0.45 : 0.7)}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={dots ?? (past ? `${u} ${u * 0.8}` : undefined)}
              />
            </g>
          );
        })}

        {stops.map((s, i) => {
          const isNext = i === nextIdx;
          const past = i < doneIdx;
          const r = u * (isNext ? 2.6 : 2.1);
          const hotel = s.key === "hotel";
          // Hotel is the first and last stop: draw it once.
          if (hotel && i > 0 && stops[0].key === "hotel" && i === stops.length - 1) return null;
          return (
            <g key={`st${i}`}>
              {isNext && (
                <circle cx={s.xy[0]} cy={s.xy[1]} r={r * 1.9} fill="#ff7a2f" opacity={0.22} className="motion-safe:animate-ping [transform-box:fill-box] [transform-origin:center]" />
              )}
              <circle cx={s.xy[0]} cy={s.xy[1]} r={r} fill={isNext ? "#ff7a2f" : past ? "#294a78" : "#f4f8fc"} stroke="#0a1e3c" strokeWidth={u * 0.45} />
              <text x={s.xy[0]} y={s.xy[1] + r * 0.36} fontSize={r * 1.05} textAnchor="middle" fontWeight={700} fill={isNext ? "#fff" : past ? "#9db4d3" : "#0a1e3c"} fontFamily="Sora, Pretendard Variable, sans-serif">
                {hotel ? "H" : s.n}
              </text>
            </g>
          );
        })}

        {/* How each leg is made: "셔틀 4.0km", "도보 7분". */}
        {legs.map((l, i) => {
          if (i + 1 <= doneIdx && !interactive) return null;
          const fs = u * 2.1;
          const w = l.text.length * fs * 0.62 + u * 2.4;
          return (
            <g key={`lt${i}`} transform={`translate(${l.mid[0]} ${l.mid[1]})`} opacity={i + 1 <= doneIdx ? 0.55 : 1}>
              <rect x={-w / 2} y={-fs * 0.95} width={w} height={fs * 1.7} rx={fs * 0.85} fill="#0a1e3c" stroke={l.walk ? "#7fd3f6" : "#ffb37f"} strokeWidth={u * 0.22} />
              <text y={fs * 0.32} fontSize={fs} textAnchor="middle" fill="#fff" fontWeight={700} fontFamily="Pretendard Variable, sans-serif">
                {l.text}
              </text>
            </g>
          );
        })}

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
              <circle cx={m.xy[0]} cy={m.xy[1]} r={Math.max(m.acc, r * 1.4)} fill="#7fd3f6" opacity={0.12} />
              <circle cx={m.xy[0]} cy={m.xy[1]} r={r} fill={m.me ? "#ffffff" : m.team === "A" ? "#2f7fe0" : "#18a879"} stroke={m.me ? "#ff7a2f" : "#fff"} strokeWidth={u * 0.5} />
              <text x={m.xy[0]} y={m.xy[1] + r * 0.33} fontSize={m.label.length > 1 ? r * 0.82 : r * 1.05} textAnchor="middle" fill={m.me ? "#0a1e3c" : "#fff"} fontWeight={700}>
                {m.label}
              </text>
            </g>
          );
        })}
      </svg>
      {interactive && (
        <div className="absolute right-3 top-3 flex flex-col overflow-hidden rounded-2xl bg-white/95 shadow-lg">
          <button onClick={() => ((touched.current = true), setView((v) => scaled(v, 1 / 1.5)))} className="h-12 w-12 text-[1.5rem] font-bold text-night" aria-label="확대">
            +
          </button>
          <button onClick={() => ((touched.current = true), setView((v) => scaled(v, 1.5)))} className="h-12 w-12 border-t border-line text-[1.5rem] font-bold text-night" aria-label="축소">
            −
          </button>
          <button onClick={() => ((touched.current = false), setView(frame))} className="h-12 w-12 border-t border-line text-[0.8rem] font-bold text-night" aria-label="처음 크기로">
            처음
          </button>
        </div>
      )}
      <p className="pointer-events-none absolute bottom-1 right-2 m-0 text-[0.62rem] text-white/45">© OpenStreetMap contributors (ODbL)</p>
      {children}
    </div>
  );
}
