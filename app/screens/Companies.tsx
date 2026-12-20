import { useMemo, useState } from "react";
import { Icon } from "../components/Icon";
import { Button, Empty, Pill, Section, Sheet } from "../components/ui";
import { useNav } from "../lib/nav";
import { allCompanies } from "../lib/plan";
import { useApp } from "../lib/store";
import type { Company, CompanyLinks } from "../lib/types";
import { useLiveQuery } from "../lib/live";
import { db } from "../lib/db";
import { KIND } from "./Summary";

const FILTERS = [
  ["all", "전체"],
  ["mine", "우리 조"],
  ["방문", "방문 확정"],
  ["테크투어", "테크투어"],
  ["media", "영상·자료"],
] as const;

export function youtubeId(url?: string) {
  return url?.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/)?.[1];
}
const thumbOf = (c: Company) => {
  const y = youtubeId(c.links?.video);
  return y ? `https://i.ytimg.com/vi/${y}/mqdefault.jpg` : c.links?.image;
};
const hasMedia = (l?: CompanyLinks) => !!l && !!(l.video || l.brochure || l.website || l.ces);

/** A tile for the list: the video still when there is one, otherwise the name's first letter. */
function Tile({ c, big }: { c: Company; big?: boolean }) {
  const [broken, setBroken] = useState(false); // offline or a removed video: fall back to the letter tile
  const t = broken ? undefined : thumbOf(c);
  const size = big ? "aspect-video w-full rounded-[20px]" : "h-[4.4rem] w-[5.6rem] rounded-2xl";
  if (t)
    return (
      <span className={`relative block shrink-0 overflow-hidden bg-night ${size}`}>
        <img src={t} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        {c.links?.video && (
          <span className="absolute inset-0 flex items-center justify-center">
            <span className={`flex items-center justify-center rounded-full bg-night/70 text-white ${big ? "h-16 w-16" : "h-8 w-8"}`}>
              <svg viewBox="0 0 24 24" width={big ? 28 : 14} height={big ? 28 : 14} fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            </span>
          </span>
        )}
      </span>
    );
  return (
    <span className={`flex shrink-0 items-center justify-center bg-night text-white ${size}`}>
      <span className="num text-[1.7rem] font-semibold">{c.name.slice(0, 1)}</span>
      {c.field && <span className="ml-1 text-[0.9rem] text-sky">{c.field}</span>}
    </span>
  );
}

const dayNo = (d?: string) => (d ? Number(d.split("/")[1]) || 99 : 99);

export function Companies() {
  const { seed, me } = useApp();
  const nav = useNav();
  const [q, setQ] = useState("");
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("all");
  const list = useMemo(() => {
    if (!seed) return [];
    const k = q.trim().toLowerCase();
    return allCompanies(seed)
      .filter((c) => f === "all" || (f === "mine" ? c.team === me?.team : f === "media" ? hasMedia(c.links) : c.status === f))
      .filter((c) => !k || [c.name, c.product, c.booth, c.summary, c.short].some((v) => String(v ?? "").toLowerCase().includes(k)))
      .sort((a, b) => dayNo(a.date) - dayNo(b.date) || a.name.localeCompare(b.name));
  }, [seed, q, f, me]);
  // My team's companies come first, then the joint tech tours, then the other team, then the rest.
  const groups = useMemo(() => {
    const t = me?.team;
    const other = t === "A" ? "B" : "A";
    const g: { key: string; title: string; mine?: boolean; items: Company[] }[] = [
      { key: "mine", title: `우리 조(${t}조) 방문`, mine: true, items: list.filter((c) => c.team === t && c.status !== "테크투어") },
      { key: "tour", title: "테크투어(함께)", items: list.filter((c) => c.status === "테크투어") },
      { key: "other", title: `${other}조 방문`, items: list.filter((c) => c.team === other && c.status !== "테크투어") },
      { key: "rest", title: "그 밖의 후보", items: list.filter((c) => c.status !== "테크투어" && c.team !== t && c.team !== other) },
    ];
    return g.filter((x) => x.items.length);
  }, [list, me]);

  return (
    <div className="flex flex-col gap-3">
      <input
        aria-label="기업 이름이나 부스 번호로 찾기"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="기업·제품·부스 번호로 찾기"
        inputMode="search"
        className="min-h-[3.1rem] rounded-2xl bg-white px-4 text-base ring-1 ring-ink/10"
      />
      <p className="m-0 px-1 text-[0.9rem] text-muted">{list.length}개사</p>
      <div className="scroll-x flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map(([k, label]) => (
          <button key={k} onClick={() => setF(k)} className={`min-h-[2.9rem] shrink-0 rounded-full px-4 font-bold ${f === k ? "chip on" : "chip"}`}>
            {label}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <Empty text="찾는 기업이 없어요. 이름을 다시 확인하거나 기록에서 '나중에 정할게요'로 남겨 주세요." action={<Button onClick={() => nav.record()}>기록 남기기</Button>} />
      ) : (
        groups.map((g) => (
          <section key={g.key} aria-label={g.title} className="flex flex-col gap-2">
            <h2 className={`m-0 flex items-baseline justify-between px-1 pt-1 text-[1.02rem] font-bold ${g.mine ? "text-ink" : "text-muted"}`}>
              {g.title}
              <span className="num text-[0.9rem] font-semibold text-muted">{g.items.length}개사</span>
            </h2>
            <ul className={`m-0 list-none rounded-[22px] bg-white px-3 py-1 ring-1 md:grid md:grid-cols-2 md:gap-x-8 md:px-5 2xl:grid-cols-3 ${g.mine ? "ring-navy/25" : "ring-ink/[0.06]"}`}>
              {g.items.map((c) => (
                <li key={c.id} className="border-t border-line first:border-0 md:[&:nth-child(2)]:border-0 2xl:[&:nth-child(3)]:border-0">
                  <button onClick={() => nav.open({ kind: "company", id: c.id })} className="flex w-full items-center gap-3 py-3 text-left">
                    <Tile c={c} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2">
                        <b className="text-[1.08rem]">{c.name}</b>
                        {c.status !== "방문" && c.status !== "테크투어" && <Pill>{c.status}</Pill>}
                      </span>
                      <span className="block truncate text-[0.95rem]">{c.short || c.product || c.summary}</span>
                      <span className="block text-[0.88rem] text-muted">
                        {c.date && <span className="num">{c.date} </span>}
                        {c.booth && c.booth !== "미확인" && (
                          <>
                            · 부스 <span className="num">{c.booth}</span>
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

export function CompanySheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { seed } = useApp();
  const nav = useNav();
  const c: Company | undefined = seed ? allCompanies(seed).find((x) => x.id === id) : undefined;
  const records = useLiveQuery(() => db.captures.where("companyId").equals(id).filter((x) => !x.deletedAt).toArray(), [id]) ?? [];
  if (!c) return null;
  return (
    <Sheet title={c.name} onClose={onClose}>
      {thumbOf(c) &&
        (c.links?.video ? (
          <a href={c.links.video} target="_blank" rel="noopener noreferrer" aria-label={`${c.name} 소개 영상 보기(YouTube)`}>
            <Tile c={c} big />
          </a>
        ) : (
          <Tile c={c} big />
        ))}
      <Section>
        <div className="flex flex-wrap gap-2">
          <Pill tone="navy">{c.status === "방문" ? "방문 확정" : c.status}</Pill>
          {c.country && <Pill>{c.country}</Pill>}
          {c.team && <Pill>{c.team}조 · {c.date}</Pill>}
          {c.grade && <Pill tone="amber">사전 {c.grade}등급{c.score ? ` · ${c.score}점` : ""}</Pill>}
        </div>
        {c.product && <p className="m-0 mt-3 text-[1.2rem] font-bold">{c.product}</p>}
        {c.summary && <p className="m-0 mt-2 leading-relaxed">{c.summary}</p>}
        {c.point && <p className="m-0 mt-2 leading-relaxed text-muted">확인할 점: {c.point}</p>}
        <p className="m-0 mt-3 text-muted">{[c.hall, c.booth && `부스 ${c.booth}`, c.near && `근처 ${c.near}`].filter(Boolean).join(" · ")}</p>
      </Section>
      {hasMedia(c.links) && <LinksList l={c.links!} />}
      <div className="grid grid-cols-2 gap-3">
        <Button onClick={() => { onClose(); nav.showOnMap(c.booth); }}>지도에서 보기</Button>
        <Button onClick={() => { onClose(); nav.record(c.id); }}>이 기업 기록</Button>
        <Button tone="secondary" className="col-span-2" onClick={() => nav.open({ kind: "cards" })}>
          질문 카드 열기
        </Button>
      </div>
      <Section title={`내 기기의 기록 ${records.length}건`}>
        {records.length === 0 ? (
          <p className="m-0 text-muted">아직 이 기업 기록이 없어요.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {records.map((r) => (
              <li key={r.id} className="flex items-center gap-3">
                {r.thumb ? <img src={r.thumb} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-paper text-[0.8rem] font-bold">{KIND[r.kind]}</span>}
                <span className="text-[0.95rem]">{r.memo || r.fileName || r.url || `${KIND[r.kind]} 기록`}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {!hasMedia(c.links) && <p className="m-0 text-[0.9rem] text-muted">이 기업의 공식 자료 링크는 확인되는 대로 추가돼요.</p>}
    </Sheet>
  );
}

const LINK_ROWS: [keyof CompanyLinks, string, string][] = [
  ["video", "소개 영상", "video"],
  ["website", "공식 웹사이트", "link"],
  ["ces", "CES 전시 페이지", "company"],
  ["brochure", "브로슈어·자료", "doc"],
];

function LinksList({ l }: { l: CompanyLinks }) {
  const host = (u: string) => {
    try {
      return new URL(u).hostname.replace(/^www\./, "");
    } catch {
      return u;
    }
  };
  return (
    <section className="rounded-[22px] bg-white px-4 py-1 card-edge" aria-label="공식 자료">
      {LINK_ROWS.filter(([k]) => l[k]).map(([k, label, icon]) => (
        <a key={k} href={l[k]} target="_blank" rel="noopener noreferrer" className="flex min-h-[3.6rem] items-center gap-3 border-t border-line py-2 text-ink no-underline first:border-0">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-paper text-navy">
            <Icon name={icon} size={22} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">{label}</span>
            <span className="block truncate text-[0.88rem] text-muted">{host(l[k]!)}</span>
          </span>
          <Icon name="external" size={18} className="shrink-0 text-muted" />
        </a>
      ))}
    </section>
  );
}
