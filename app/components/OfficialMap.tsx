import { useEffect, useRef, useState, type PointerEvent as RPE } from "react";
import { useApp } from "../lib/store";
import { CES } from "../lib/ces";

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * An official CES campus map kept on the device (its PDF pages as images), shown full screen so it
 * opens without internet. One finger drags, two fingers pinch, a double tap zooms in or back out.
 */
export function OfficialMapView({ id, onClose }: { id: string; onClose: () => void }) {
  const { maps } = useApp();
  const map = maps.find((m) => m.id === id);
  const [pageNo, setPageNo] = useState(0);
  const page = map?.pages[pageNo];
  const frame: View | null = page ? { x: 0, y: 0, w: page.w, h: page.h } : null;
  const [view, setView] = useState<View | null>(frame);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ v: View; x: number; y: number; dist: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; t: number } | null>(null);
  const tap = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  // A new page starts whole.
  useEffect(() => setView(page ? { x: 0, y: 0, w: page.w, h: page.h } : null), [id, pageNo, !!page]);

  // Screen point → map point (the page is letterboxed inside the box: "meet").
  const toMap = (cx: number, cy: number, v: View) => {
    const r = svgRef.current!.getBoundingClientRect();
    const s = Math.max(v.w / r.width, v.h / r.height);
    return { x: v.x + (cx - r.left - (r.width - v.w / s) / 2) * s, y: v.y + (cy - r.top - (r.height - v.h / s) / 2) * s, s };
  };
  // Zoom by k around a map point, between 8 % and 120 % of the page width.
  const zoomAt = (v: View, k: number, p: { x: number; y: number }): View => {
    if (!frame) return v;
    const w = Math.min(frame.w * 1.2, Math.max(frame.w * 0.08, v.w * k));
    const q = w / v.w;
    return { x: p.x - (p.x - v.x) * q, y: p.y - (p.y - v.y) * q, w, h: v.h * q };
  };
  const centre = (v: View) => ({ x: v.x + v.w / 2, y: v.y + v.h / 2 });
  const zoom = (k: number) => setView((v) => v && zoomAt(v, k, centre(v)));

  // The wheel zooms around the pointer and never scrolls the page.
  const live = useRef({ view, frame });
  live.current = { view, frame };
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const v = live.current.view;
      if (!v || !e.deltaY) return;
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 300 : 1);
      const k = Math.exp(Math.max(-0.5, Math.min(0.5, dy * 0.0025)));
      setView(zoomAt(v, k, toMap(e.clientX, e.clientY, v)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [!!page]);

  const startGesture = (v: View) => {
    const ps = [...pointers.current.values()];
    const x = ps.reduce((a, p) => a + p.x, 0) / ps.length;
    const y = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    gesture.current = { v, x, y, dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0 };
  };
  const down = (e: RPE<SVGSVGElement>) => {
    if (!view) return;
    try {
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    startGesture(view);
  };
  const move = (e: RPE<SVGSVGElement>) => {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ps = [...pointers.current.values()];
    const t = tap.current;
    if (t && (ps.length > 1 || Math.hypot(e.clientX - t.x, e.clientY - t.y) >= 10)) tap.current = null;
    if (ps.length > 1 && g.dist > 0) {
      // Two fingers: pinch around where they started, and follow them as they move.
      const dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (!dist) return;
      const z = zoomAt(g.v, g.dist / dist, toMap(g.x, g.y, g.v));
      const { s } = toMap(g.x, g.y, z);
      const cx = (ps[0].x + ps[1].x) / 2;
      const cy = (ps[0].y + ps[1].y) / 2;
      setView({ ...z, x: z.x - (cx - g.x) * s, y: z.y - (cy - g.y) * s });
      return;
    }
    const { s } = toMap(g.x, g.y, g.v);
    setView({ ...g.v, x: g.v.x - (e.clientX - g.x) * s, y: g.v.y - (e.clientY - g.y) * s });
  };
  const up = (e: RPE<SVGSVGElement>) => {
    const t = tap.current;
    if (t && pointers.current.size === 1 && view && frame) {
      // Double tap: zoom in where tapped, or back to the whole page when already close in.
      const l = lastTap.current;
      if (l && Date.now() - l.t < 350 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 30) {
        setView(view.w < frame.w * 0.6 ? frame : zoomAt(view, 0.4, toMap(e.clientX, e.clientY, view)));
        lastTap.current = null;
      } else lastTap.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    }
    tap.current = null;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size && view) startGesture(view);
    else gesture.current = null;
  };

  const btn = "flex h-12 min-w-12 items-center justify-center rounded-2xl bg-white px-3 text-[1.15rem] font-bold text-navy shadow-[0_4px_14px_rgba(10,30,60,0.22)]";
  const title = map ? `${map.label} 공식 지도` : "CES 공식 지도";
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#eef1f5]" role="dialog" aria-modal="true" aria-label={title}>
      <header className="safe-top flex items-center gap-2 bg-night px-4 py-2 text-white">
        <h1 className="m-0 min-w-0 flex-1 truncate text-[1.2rem] font-bold">{title}</h1>
        {map && map.pages.length > 1 && (
          <div className="flex gap-1" role="group" aria-label="쪽 선택">
            {map.pages.map((_, i) => (
              <button key={i} onClick={() => setPageNo(i)} aria-pressed={i === pageNo} className={`min-h-[2.6rem] rounded-xl px-3 font-bold ${i === pageNo ? "bg-white text-navy" : "text-white/80 ring-1 ring-inset ring-white/30"}`}>
                {i + 1}쪽
              </button>
            ))}
          </div>
        )}
        <button onClick={onClose} className="min-h-[3.1rem] rounded-2xl px-3 text-base font-bold text-sky" aria-label="닫기">
          닫기
        </button>
      </header>

      {page && view ? (
        <div className="relative min-h-0 flex-1">
          <svg
            ref={svgRef}
            viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full touch-none select-none"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            role="img"
            aria-label={`${title}${map!.pages.length > 1 ? ` ${pageNo + 1}쪽` : ""}. 두 손가락으로 확대, 두 번 누르면 확대·전체 보기`}
          >
            <image href={page.src} x={0} y={0} width={page.w} height={page.h} />
          </svg>
          <div className="safe-bottom pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
            <a href={map!.pdf} target="_blank" rel="noopener noreferrer" className="pointer-events-auto rounded-xl bg-white/90 px-3 py-2 text-[0.85rem] font-bold text-muted no-underline">
              원본 PDF(인터넷 필요)
            </a>
            <div className="pointer-events-auto flex flex-col gap-2">
              <button className={btn} onClick={() => zoom(0.6)} aria-label="확대">
                +
              </button>
              <button className={btn} onClick={() => zoom(1 / 0.6)} aria-label="축소">
                −
              </button>
              <button className={`${btn} text-[0.95rem]`} onClick={() => frame && setView(frame)} aria-label="전체 보기">
                전체
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          <p className="m-0 text-[1.05rem]">공식 지도를 아직 받지 못했어요. 인터넷에 연결된 상태로 앱을 한 번 열면 저장돼요.</p>
          <a href={CES.maps} target="_blank" rel="noopener noreferrer" className="rounded-2xl bg-navy px-5 py-3 font-bold text-white no-underline">
            CES 지도 페이지 열기(인터넷 필요)
          </a>
        </div>
      )}
    </div>
  );
}
