import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import { Button, LinkButton, Pill, Section } from "../components/ui";
import { ago, DAY_FROM, DAY_TO, sendShareOff, shareStatusText } from "../lib/location";
import { hhmm } from "../lib/time";
import { useNav } from "../lib/nav";
import { boothOf, buildingCenter, daySchedule, focusDate, googleWalkUrl, toLatLng, toXY } from "../lib/plan";
import { useApp } from "../lib/store";
import { lvNow } from "../lib/time";
import { useWakeLock } from "../lib/wake";

type View = { x: number; y: number; w: number; h: number };

const ROAD_W: Record<number, number> = { 1: 14, 2: 9, 3: 6, 4: 4 };

export function MapView() {
  const { seed, base, me, news, settings, setSettings, memberName } = useApp();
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

  useEffect(() => {
    chips.current.get(layer)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [layer]);

  const today = useMemo(() => {
    if (!seed || !me) return null;
    const n = lvNow();
    const f = focusDate(seed, n.date, n.year);
    const items = daySchedule(seed, me.team, f.date);
    const booths = items.map((s) => boothOf(s.place)).filter((b): b is string => !!b && !!seed.booths[b]);
    return { date: f.date, booths, routes: seed.routes[`${f.date}${me.team}조`] ?? [] };
  }, [seed, me]);

  // Jump to a booth requested from another screen.
  useEffect(() => {
    const b = nav.mapFocus?.booth;
    if (b && seed?.booths[b]) {
      setLayer(seed.booths[b][2]);
      setFocus(b);
    } else if (nav.mapFocus?.hall) setLayer(nav.mapFocus.hall);
  }, [nav.mapFocus, seed]);

  const frame = useMemo<View | null>(() => {
    if (!base) return null;
    let bb: [number, number, number, number] | undefined;
    if (layer === "city") {
      bb = [-900, -900, 3300, 3600];
    } else bb = base.halls[layer]?.bbox;
    if (!bb) return null;
    const pad = Math.max(bb[2] - bb[0], bb[3] - bb[1]) * 0.06;
    return { x: bb[0] - pad, y: bb[1] - pad, w: bb[2] - bb[0] + pad * 2, h: bb[3] - bb[1] + pad * 2 };
  }, [base, layer]);

  useEffect(() => {
    if (!frame) return;
    if (focus && seed?.booths[focus] && seed.booths[focus][2] === layer) {
      const [x, y] = seed.booths[focus];
      const w = frame.w / 2.2;
      const h = frame.h / 2.2;
      setView({ x: x - w / 2, y: y - h / 2, w, h });
    } else setView(frame);
  }, [frame, focus, layer, seed]);

  if (!base || !view || !frame) return <Section title="지도">지도를 여는 중이에요…</Section>;

  // Zoom keeps the centre; between 8 % and 150 % of the whole layer.
  const scaled = (v: View, k: number): View => {
    const w = Math.min(frame.w * 1.5, Math.max(frame.w * 0.08, v.w * k));
    const r = w / v.w;
    return { x: v.x + (v.w * (1 - r)) / 2, y: v.y + (v.h * (1 - r)) / 2, w, h: v.h * r };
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
    startGesture(view);
  };
  const move = (e: RPE<SVGSVGElement>) => {
    const g = gesture.current;
    const el = svgRef.current;
    if (!g || !el || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const ps = [...pointers.current.values()];
    const k = g.v.w / el.clientWidth;
    if (ps.length > 1 && g.dist > 0) {
      // Two fingers: pinch to zoom.
      const dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (dist > 0) setView(scaled(g.v, g.dist / dist));
      return;
    }
    setView({ ...g.v, x: g.v.x - (e.clientX - g.x) * k, y: g.v.y - (e.clientY - g.y) * k });
  };
  const up = (e: RPE<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size) startGesture(view);
    else gesture.current = null;
  };

  function search() {
    const b = query.trim();
    if (seed?.booths[b]) {
      setLayer(seed.booths[b][2]);
      setFocus(b);
      setMsg("");
      return;
    }
    const hit = seed && Object.entries(seed.booths).find(([, v]) => v[5]?.toLowerCase().includes(b.toLowerCase()));
    if (b && hit) {
      setLayer(hit[1][2]);
      setFocus(hit[0]);
      setMsg("");
    } else setMsg("찾지 못했어요. 부스 번호나 기업 이름을 확인해 주세요.");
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
    <div className="flex flex-col gap-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {[["city", "도시"], ...Object.entries(base.halls).map(([k, h]) => [k, h.name])].map(([k, label]) => (
          <button
            key={k}
            ref={(el) => {
              if (el) chips.current.set(k, el);
            }}
            onClick={() => {
              setLayer(k);
              setFocus(undefined);
            }}
            className={`min-h-[3rem] shrink-0 rounded-full px-4 font-bold ${layer === k ? "bg-navy text-white" : "border border-line bg-white text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="relative overflow-hidden rounded-3xl border border-line bg-[#eef2f6]">
        <svg
          ref={svgRef}
          viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
          className="block h-[58dvh] w-full touch-none select-none"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onWheel={(e) => zoom(e.deltaY > 0 ? 1.2 : 1 / 1.2)}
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
                {today?.booths.map((b, i) => {
                  const v = seed!.booths[b];
                  if (v[2] !== layer) return null;
                  return (
                    <g key={`${b}:${i}`} onClick={() => setFocus(b)}>
                      <path d={v[4]} fill="#ffb547" stroke="#0b1b33" strokeWidth={unit * 0.15} />
                      <circle cx={v[0]} cy={v[1]} r={unit * 1.6} fill="#0e3566" stroke="#fff" strokeWidth={unit * 0.3} />
                      <text x={v[0]} y={v[1] + unit * 0.7} fontSize={unit * 2} textAnchor="middle" fill="#fff" fontWeight={700}>
                        {i + 1}
                      </text>
                    </g>
                  );
                })}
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
      </div>

      <div className="flex gap-2">
        <input
          aria-label="부스 번호 또는 기업 이름으로 찾기"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          placeholder="부스 번호 또는 기업 이름"
          inputMode="search"
          className="min-h-[3.1rem] min-w-0 flex-1 rounded-2xl border border-line bg-white px-4 text-base"
        />
        {query && (
          <button onClick={() => (setQuery(""), setMsg(""))} className="min-h-[3.1rem] shrink-0 rounded-2xl px-3 font-bold text-muted" aria-label="찾는 말 지우기">
            지우기
          </button>
        )}
        <Button onClick={search}>찾기</Button>
      </div>
      {msg && <p className="m-0 font-bold text-alert">{msg}</p>}

      {focusBooth && focusLL && (
        <Section title={`부스 ${focus}`}>
          <p className="m-0 mb-3 text-[1.1rem] font-bold">{focusBooth[5]}</p>
          <div className="flex flex-wrap gap-2">
            <LinkButton href={googleWalkUrl(focusLL[0], focusLL[1])} external>
              Google 지도로 길찾기
            </LinkButton>
          </div>
        </Section>
      )}

      {layer !== "city" && (
        <p className="m-0 flex flex-wrap items-center gap-2 text-[0.95rem] text-muted">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[0.8rem] font-bold text-white">1</span> 오늘 방문 순서(주황 칸) <Pill tone="ok">WC</Pill> 화장실 <span className="inline-block h-3 w-3 rounded-full bg-alert" /> 출구
          <span className="ml-1">파란 점선: 오늘 걷는 길</span>
        </p>
      )}

      <Section title="위치 공유">
        <p className="m-0 mb-3">{shareStatusText[nav.shareStatus]}</p>
        {shareOn ? (
          <div className="flex flex-col gap-3">
            <p className="m-0 font-bold">
              지금 방식: {settings.shareMode === "24h" ? "24시간 공유" : `일과 중만(${hhmm(DAY_FROM)}~${hhmm(DAY_TO)})`}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button tone="secondary" onClick={() => startShare(settings.shareMode === "24h" ? "day" : "24h")}>
                {settings.shareMode === "24h" ? "일과 중만으로" : "24시간으로"}
              </Button>
              <Button
                tone="secondary"
                onClick={async () => {
                  if (settings.sharePaused) return startShare(settings.shareMode);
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
                    <a href={googleWalkUrl(l.lat, l.lng)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[3rem] items-center rounded-2xl border border-navy px-4 font-bold text-navy">
                      길찾기
                    </a>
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
            <div className="grid grid-cols-1 gap-2">
              <Button onClick={() => startShare("24h")}>24시간 공유(호텔 포함)</Button>
              <Button tone="secondary" onClick={() => startShare("day")}>
                일과 중만({hhmm(DAY_FROM)}~{hhmm(DAY_TO)})
              </Button>
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
