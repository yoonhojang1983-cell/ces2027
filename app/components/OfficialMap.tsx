import { useCallback, useEffect, useRef, useState, type PointerEvent as RPE, type ReactNode } from "react";
import { BackKey } from "./ui";
import { useApp } from "../lib/store";
import { CES } from "../lib/ces";

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

type WheelSvg = SVGSVGElement & { _wheel?: (e: WheelEvent) => void };

/** An official CES campus map kept on the device (its PDF pages as images). */
export function OfficialMapView({ id, onClose }: { id: string; onClose: () => void }) {
  const { maps } = useApp();
  const map = maps.find((m) => m.id === id);
  return (
    <PageZoom
      title={map ? `${map.label} 공식 지도` : "CES 공식 지도"}
      pages={map?.pages}
      onClose={onClose}
      foot={
        <a href={map?.pdf} target="_blank" rel="noopener noreferrer" className="pointer-events-auto inline-flex min-h-[2.75rem] items-center rounded-xl bg-white px-3 text-[0.9rem] font-bold text-ink no-underline shadow-[0_4px_14px_rgba(10,30,60,0.18)]">
          원본 PDF(인터넷 필요)
        </a>
      }
      empty={
        <>
          <p className="m-0 text-[1.05rem]">공식 지도를 아직 받지 못했어요. 인터넷에 연결된 상태로 앱을 한 번 열면 저장돼요.</p>
          <a href={CES.maps} target="_blank" rel="noopener noreferrer" className="rounded-2xl bg-navy px-5 py-3 font-bold text-white no-underline">
            CES 지도 페이지 열기(인터넷 필요)
          </a>
        </>
      }
    />
  );
}

/**
 * Pages kept on the device as images, one at a time and full screen, so they open without internet.
 * One finger drags, two fingers pinch, a double tap zooms in or back out.
 */
export function PageZoom({ title, pages, start = 0, onClose, foot, empty }: { title: string; pages?: { w: number; h: number; src: string }[]; start?: number; onClose: () => void; foot?: ReactNode; empty?: ReactNode }) {
  const [chosen, setPageNo] = useState(start);
  const pageNo = pages?.length ? Math.min(chosen, pages.length - 1) : chosen; // a new version may have fewer pages
  const page = pages?.[pageNo];
  const frame: View | null = page ? { x: 0, y: 0, w: page.w, h: page.h } : null;
  const [view, setViewState] = useState<View | null>(frame);
  const [hint, setHint] = useState(true);

  // The latest view and page, read by every gesture step: state alone can lag a render behind.
  const viewRef = useRef<View | null>(view);
  const frameRef = useRef<View | null>(frame);
  frameRef.current = frame;
  const commit = useCallback((v: View | null) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const svgEl = useRef<WheelSvg | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ v: View; x: number; y: number; dist: number } | null>(null);
  const tap = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastTap = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  // A new page (or a map that arrives while this is open) starts whole.
  useEffect(() => commit(page ? { x: 0, y: 0, w: page.w, h: page.h } : null), [pageNo, !!page, commit]);

  // Screen point → map point (the page is letterboxed inside the box: "meet").
  const toMap = (cx: number, cy: number, v: View) => {
    const r = svgEl.current!.getBoundingClientRect();
    const s = Math.max(v.w / r.width, v.h / r.height);
    return { x: v.x + (cx - r.left - (r.width - v.w / s) / 2) * s, y: v.y + (cy - r.top - (r.height - v.h / s) / 2) * s, s };
  };
  // The page never leaves the screen: zoomed in, its edges stop at the screen's; zoomed out, it stays centred.
  const clamp = (v: View, f: View): View => {
    const fit = (c: number, half: number, size: number) => (half * 2 >= size ? size / 2 : Math.min(size - half, Math.max(half, c)));
    const cx = fit(v.x + v.w / 2, v.w / 2, f.w);
    const cy = fit(v.y + v.h / 2, v.h / 2, f.h);
    return { ...v, x: cx - v.w / 2, y: cy - v.h / 2 };
  };
  // Zoom by k around a map point, between 8 % and 120 % of the page width.
  const zoomAt = (v: View, k: number, p: { x: number; y: number }, f: View): View => {
    const w = Math.min(f.w * 1.2, Math.max(f.w * 0.08, v.w * k));
    const q = w / v.w;
    return clamp({ x: p.x - (p.x - v.x) * q, y: p.y - (p.y - v.y) * q, w, h: v.h * q }, f);
  };
  const zoom = (k: number) => {
    const v = viewRef.current;
    const f = frameRef.current;
    if (v && f) commit(zoomAt(v, k, { x: v.x + v.w / 2, y: v.y + v.h / 2 }, f));
  };

  // The wheel zooms around the pointer and never scrolls the page. Attached when the svg itself
  // appears (a callback ref), so it also works for a map that arrives after this view opened.
  const wheel = useRef<(e: WheelEvent) => void>(() => undefined);
  wheel.current = (e: WheelEvent) => {
    const v = viewRef.current;
    const f = frameRef.current;
    if (!v || !f || !e.deltaY) return;
    e.preventDefault();
    const dy = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 300 : 1);
    const k = Math.exp(Math.max(-0.5, Math.min(0.5, dy * 0.0025)));
    commit(zoomAt(v, k, toMap(e.clientX, e.clientY, v), f));
  };
  const svgRef = useCallback((el: SVGSVGElement | null) => {
    const old = svgEl.current;
    if (old?._wheel) old.removeEventListener("wheel", old._wheel);
    svgEl.current = el;
    if (el) {
      const w = el as WheelSvg;
      w._wheel = (e: WheelEvent) => wheel.current(e);
      w.addEventListener("wheel", w._wheel, { passive: false });
    }
  }, []);

  // Gestures use the first two fingers only; a third (or a palm) is ignored.
  const active = () => [...pointers.current.values()].slice(0, 2);
  const startGesture = () => {
    const v = viewRef.current;
    const ps = active();
    if (!v || !ps.length) {
      gesture.current = null;
      return;
    }
    const x = ps.reduce((a, p) => a + p.x, 0) / ps.length;
    const y = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    gesture.current = { v, x, y, dist: ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0 };
  };
  const down = (e: RPE<SVGSVGElement>) => {
    if (!viewRef.current || pointers.current.size >= 2) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tap.current = pointers.current.size === 1 ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    setHint(false);
    startGesture();
  };
  const move = (e: RPE<SVGSVGElement>) => {
    const g = gesture.current;
    const f = frameRef.current;
    if (!g || !f || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ps = active();
    const t = tap.current;
    if (t && (ps.length > 1 || Math.hypot(e.clientX - t.x, e.clientY - t.y) >= 10)) tap.current = null;
    if (ps.length > 1 && g.dist >= 1) {
      // Two fingers: pinch around where they started, and follow them as they move.
      const dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (dist < 1) return;
      const z = zoomAt(g.v, g.dist / dist, toMap(g.x, g.y, g.v), f);
      const { s } = toMap(g.x, g.y, z);
      commit(clamp({ ...z, x: z.x - ((ps[0].x + ps[1].x) / 2 - g.x) * s, y: z.y - ((ps[0].y + ps[1].y) / 2 - g.y) * s }, f));
      return;
    }
    const { s } = toMap(g.x, g.y, g.v);
    commit(clamp({ ...g.v, x: g.v.x - (e.clientX - g.x) * s, y: g.v.y - (e.clientY - g.y) * s }, f));
  };
  const release = (e: RPE<SVGSVGElement>, cancelled: boolean) => {
    if (!pointers.current.has(e.pointerId)) return;
    const t = tap.current;
    const v = viewRef.current;
    const f = frameRef.current;
    if (!cancelled && t && pointers.current.size === 1 && v && f) {
      // Double tap: zoom in where tapped, or back to the whole page when already close in.
      const l = lastTap.current;
      if (l && Date.now() - l.t < 350 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 30) {
        commit(v.w < f.w * 0.6 ? f : zoomAt(v, 0.4, toMap(e.clientX, e.clientY, v), f));
        lastTap.current = null;
      } else lastTap.current = { x: e.clientX, y: e.clientY, t: Date.now() };
    }
    tap.current = null;
    pointers.current.delete(e.pointerId);
    startGesture(); // the remaining finger carries on from where the map is now
  };

  const btn = "flex h-12 min-w-12 items-center justify-center rounded-2xl bg-white px-3 text-[1.15rem] font-bold text-navy shadow-[0_4px_14px_rgba(10,30,60,0.22)]";
  const count = pages?.length ?? 0;
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#eef1f5]" role="dialog" aria-modal="true" aria-label={title}>
      <header className="safe-top flex items-center gap-1 bg-night px-2 py-2 text-white">
        <BackKey />
        <h1 className="m-0 min-w-0 flex-1 truncate text-[1.2rem] font-bold">{title}</h1>
        {count > 1 && count <= 4 && (
          <div className="flex gap-1" role="group" aria-label="쪽 선택">
            {pages!.map((_, i) => (
              <button key={i} onClick={() => setPageNo(i)} aria-pressed={i === pageNo} className={`min-h-[2.75rem] rounded-xl px-3 font-bold ${i === pageNo ? "bg-white text-navy" : "text-white/80 ring-1 ring-inset ring-white/30"}`}>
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
            onPointerUp={(e) => release(e, false)}
            onPointerCancel={(e) => release(e, true)}
            onLostPointerCapture={(e) => release(e, true)}
            role="img"
            aria-label={`${title}${count > 1 ? ` ${pageNo + 1}쪽` : ""}`}
          >
            <image href={page.src} x={0} y={0} width={page.w} height={page.h} />
          </svg>
          {hint && (
            <p className="pointer-events-none absolute inset-x-0 top-3 m-0 flex justify-center px-4" aria-hidden="true">
              <span className="rounded-full bg-ink/80 px-4 py-2 text-[0.92rem] font-bold text-white">두 손가락으로 벌리거나, 두 번 누르면 크게 봐요</span>
            </p>
          )}
          <div className="safe-bottom pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4">
            {foot}
            {count > 4 && (
              <div className="pointer-events-auto flex items-center gap-2" role="group" aria-label="쪽 이동">
                <button className={`${btn} disabled:text-navy/30`} disabled={!pageNo} onClick={() => setPageNo(pageNo - 1)} aria-label="앞 쪽">
                  ‹
                </button>
                <span className="num rounded-full bg-white px-3 py-1.5 text-[0.95rem] font-bold text-navy shadow-[0_4px_14px_rgba(10,30,60,0.18)]" aria-live="polite">
                  {pageNo + 1}/{count}
                </span>
                <button className={`${btn} disabled:text-navy/30`} disabled={pageNo === count - 1} onClick={() => setPageNo(pageNo + 1)} aria-label="다음 쪽">
                  ›
                </button>
              </div>
            )}
            <div className="pointer-events-auto ml-auto flex flex-col gap-2">
              <button className={btn} onClick={() => zoom(0.6)} aria-label="확대">
                +
              </button>
              <button className={btn} onClick={() => zoom(1 / 0.6)} aria-label="축소">
                −
              </button>
              <button className={`${btn} text-[0.95rem]`} onClick={() => frame && commit(frame)} aria-label="전체 보기">
                전체
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">{empty}</div>
      )}
    </div>
  );
}
