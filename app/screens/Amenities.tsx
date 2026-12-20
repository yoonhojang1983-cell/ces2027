// Food, coffee, convenience stores and pharmacies near where you are (or near one of the day's
// buildings), from OpenStreetMap. Works offline: the list ships with the app.
import { useEffect, useMemo, useState } from "react";
import { Sheet } from "../components/ui";
import { Icon } from "../components/Icon";
import { useDay } from "../lib/day";
import { stopXY, type XY } from "../lib/geo";
import { toXY } from "../lib/plan";
import type { StopKey } from "../lib/route";
import { useApp } from "../lib/store";

type Kind = "food" | "cafe" | "shop" | "pharmacy";
// [kind, name, x, y, category, signature dish, opening hours, lat, lon]
type Row = [Kind, string, number, number, string, string, string, number, number];
const KINDS: [Kind, string][] = [
  ["food", "식사"],
  ["cafe", "카페"],
  ["shop", "편의점"],
  ["pharmacy", "약국"],
];

let cache: Row[] | null = null;
function useAmenities() {
  const [rows, setRows] = useState<Row[] | null>(cache);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (cache) return;
    setFailed(false);
    fetch(`${import.meta.env.BASE_URL}map/amenities.json`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((j: { list: Row[] }) => setRows((cache = j.list)))
      .catch(() => setFailed(true));
  }, [tries]);
  return { rows, failed, retry: () => setTries((n) => n + 1) };
}

const FOOD_TYPES = ["한식", "중식", "일식", "아시안", "양식", "멕시칸", "패스트푸드", "푸드코트", "뷔페"];

const NAME: Partial<Record<StopKey, string>> = {
  hotel: "호텔",
  venetian: "베네시안",
  lvcc: "LVCC",
  lvcc_west: "LVCC 웨스트홀",
  lvcc_north: "LVCC 노스홀",
  lvcc_central: "LVCC 센트럴홀",
  lvcc_south: "LVCC 사우스홀",
  fb: "퐁텐블로",
};

export function Amenities({ onClose, at }: { onClose: () => void; at?: StopKey }) {
  const { base, seed, me, news } = useApp();
  const day = useDay();
  const { rows, failed, retry } = useAmenities();
  const [kind, setKind] = useState<Kind>("food");
  const [food, setFood] = useState("전체");
  // Where to measure from: my position when it is fresh, otherwise one of the day's buildings.
  const mine = news?.locations.find((l) => l.id === me?.id && Date.now() - l.at < 15 * 60_000);
  const keys = useMemo(() => [...new Set([...(at ? [at] : []), ...(day.view?.stops ?? []).map((s) => s.key)])], [day.view, at]);
  const [from, setFrom] = useState<"me" | StopKey>(at ?? (mine ? "me" : (keys[1] ?? "hotel")));
  const origin: XY | undefined = !base ? undefined : (from === "me" ? (mine ? toXY(base, mine.lat, mine.lng) : undefined) : seed ? stopXY(base, seed, from) : undefined);

  const list = useMemo(() => {
    if (!rows || !origin) return [];
    return rows
      .filter((r) => r[0] === kind && (kind !== "food" || food === "전체" || r[4] === food))
      .map((r) => ({ r, d: Math.hypot(r[2] - origin[0], r[3] - origin[1]) }))
      .filter((x) => x.d < 1500)
      .sort((a, b) => a.d - b.d)
      .slice(0, 40);
  }, [rows, origin, kind, food]);

  return (
    <Sheet title="근처 편의시설" onClose={onClose}>
      <div className="flex flex-col gap-2">
        <p className="m-0 text-[0.95rem] font-semibold text-muted">어디 기준으로 볼까요?</p>
        <div className="scroll-x -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {mine && (
            <button onClick={() => setFrom("me")} className={`min-h-[2.75rem] shrink-0 rounded-full px-4 font-bold ${from === "me" ? "chip on" : "chip"}`}>
              지금 내 위치
            </button>
          )}
          {keys.map((k) => (
            <button key={k} onClick={() => setFrom(k)} className={`min-h-[2.75rem] shrink-0 rounded-full px-4 font-bold ${from === k ? "chip on" : "chip"}`}>
              {NAME[k] ?? k}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-4 rounded-2xl bg-white p-1 ring-1 ring-ink/10" role="tablist" aria-label="종류">
        {KINDS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`min-h-[2.9rem] rounded-xl text-[0.92rem] font-bold ${kind === k ? "bg-night text-white" : "text-ink"}`}>
            {label}
          </button>
        ))}
      </div>
      {kind === "food" && (
        <div className="scroll-x -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="음식 종류">
          {["전체", ...FOOD_TYPES].map((t) => (
            <button key={t} onClick={() => setFood(t)} aria-pressed={food === t} className={`min-h-[2.6rem] shrink-0 rounded-full px-3.5 text-[0.92rem] font-bold ${food === t ? "bg-ember text-white" : "bg-white text-ink ring-1 ring-ink/10"}`}>
              {t}
            </button>
          ))}
        </div>
      )}
      {failed ? (
        <div className="flex flex-col gap-2 rounded-[20px] bg-white p-4">
          <p className="m-0">목록을 불러오지 못했어요. 인터넷이 되는 곳에서 한 번 열면 그다음부터는 인터넷 없이도 보여요.</p>
          <button onClick={retry} className="min-h-[3rem] rounded-2xl font-bold text-navy ring-1 ring-navy/25">
            다시 불러오기
          </button>
        </div>
      ) : !rows ? (
        <p className="m-0 text-muted">목록을 여는 중이에요.</p>
      ) : !origin ? (
        <p className="m-0 rounded-[20px] bg-white p-4 text-muted">위에서 기준이 될 건물을 골라 주세요.</p>
      ) : list.length === 0 ? (
        <p className="m-0 rounded-[20px] bg-white p-4 text-muted">1.5km 안에 찾은 곳이 없어요. 다른 종류나 기준을 골라 보세요.</p>
      ) : (
        <ul className="m-0 list-none rounded-[22px] bg-white px-4 py-1 card-edge">
          {list.map(({ r, d }, i) => {
            const walk = Math.max(1, Math.round((d * 1.3) / 75)); // streets are not straight: about 1.3× the straight line
            return (
              <li key={`${r[1]}${i}`} className="flex items-center gap-3 border-t border-line py-3 first:border-0">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    {r[4] && r[4] !== "기타" && <span className="shrink-0 rounded-md bg-paper px-1.5 py-0.5 text-[0.78rem] font-bold text-navy">{r[4]}</span>}
                    <b className="truncate">{r[1]}</b>
                  </span>
                  {r[5] && <span className="block truncate text-[0.92rem]">대표 메뉴 · {r[5]}</span>}
                  <span className="block truncate text-[0.85rem] text-muted">
                    <span className="num">{d < 1000 ? `${Math.round(d / 10) * 10}m` : `${(d / 1000).toFixed(1)}km`}</span> · 걸어서 약 <span className="num">{walk}</span>분
                  </span>
                  {r[6] && <span className="block truncate text-[0.8rem] text-muted">영업 {r[6]}</span>}
                </span>
                {/* Google's search at the place itself (a name alone may find a branch in another city): live star
                    rating, reviews, photos, hours and the way there (free, no key). */}
                <a
                  href={Number.isFinite(Number(r[7])) && Number.isFinite(Number(r[8])) ? `https://www.google.com/maps/search/${encodeURIComponent(r[1].replace(/\//g, " "))}/@${r[7]},${r[8]},18z` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${r[1]} Las Vegas`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${r[1]} Google 별점·리뷰와 길찾기`}
                  className="btn-secondary inline-flex min-h-[3rem] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-3 text-[0.8rem] font-bold leading-none no-underline"
                >
                  <span className="flex items-center gap-1 text-[0.95rem] text-[#b7791f]">
                    <Icon name="star" size={16} /> 별점
                  </span>
                  <span className="text-navy/70">리뷰·길</span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
      <p className="m-0 text-[0.8rem] text-muted">
        © OpenStreetMap contributors (ODbL). 음식 종류와 대표 메뉴는 공개 지도 정보와 가게 이름으로 정리한 것이라 실제와 다를 수 있어요. [별점]을 누르면 Google 지도에서 지금의 별점·리뷰·영업시간과 길을 볼 수 있어요. 행사 기간에는 영업시간이 바뀌기도 하니 가기 전에 확인해 주세요.
      </p>
    </Sheet>
  );
}
