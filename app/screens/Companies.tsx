import { useMemo, useState } from "react";
import { Button, Empty, Pill, Section, Sheet } from "../components/ui";
import { useNav } from "../lib/nav";
import { allCompanies } from "../lib/plan";
import { useApp } from "../lib/store";
import type { Company } from "../lib/types";
import { useLiveQuery } from "../lib/live";
import { db } from "../lib/db";
import { KIND } from "./Summary";

const FILTERS = [
  ["all", "전체"],
  ["방문", "방문 확정"],
  ["선택", "선택 방문"],
  ["테크투어", "테크투어"],
] as const;

export function Companies() {
  const { seed, me } = useApp();
  const nav = useNav();
  const [q, setQ] = useState("");
  const [f, setF] = useState<(typeof FILTERS)[number][0]>("all");
  const list = useMemo(() => {
    if (!seed) return [];
    const k = q.trim().toLowerCase();
    return allCompanies(seed)
      .filter((c) => f === "all" || c.status === f)
      .filter((c) => !k || [c.name, c.product, c.booth, c.summary, c.short].some((v) => String(v ?? "").toLowerCase().includes(k)))
      .sort((a, b) => (a.team === me?.team ? 0 : 1) - (b.team === me?.team ? 0 : 1) || a.name.localeCompare(b.name));
  }, [seed, q, f, me]);

  return (
    <div className="flex flex-col gap-3">
      <input
        aria-label="기업 이름이나 부스 번호로 찾기"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="기업·제품·부스 번호로 찾기"
        inputMode="search"
        className="min-h-[3.1rem] rounded-2xl border border-line bg-white px-4 text-base"
      />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map(([k, label]) => (
          <button key={k} onClick={() => setF(k)} className={`min-h-[3rem] shrink-0 rounded-full px-4 font-bold ${f === k ? "bg-navy text-white" : "border border-line bg-white"}`}>
            {label}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <Empty text="찾는 기업이 없어요. 이름을 다시 확인하거나 기록에서 '나중에 정할게요'로 남겨 주세요." action={<Button onClick={() => nav.record()}>기록 남기기</Button>} />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {list.map((c) => (
            <li key={c.id}>
              <button onClick={() => nav.open({ kind: "company", id: c.id })} className="flex w-full flex-col gap-1 rounded-3xl border border-line bg-white p-4 text-left">
                <span className="flex flex-wrap items-center gap-2">
                  <b className="text-[1.1rem]">{c.name}</b>
                  <Pill tone={c.status === "방문" ? "navy" : c.status === "테크투어" ? "amber" : "plain"}>{c.status === "방문" ? "방문 확정" : c.status}</Pill>
                  {c.team && <Pill>{c.team}조</Pill>}
                </span>
                <span className="text-[0.95rem] text-muted">
                  {[c.hall, c.booth && `부스 ${c.booth}`, c.date].filter(Boolean).join(" · ")}
                </span>
                {(c.short || c.summary) && <span className="text-[0.95rem]">{c.short || c.summary}</span>}
              </button>
            </li>
          ))}
        </ul>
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
      <p className="m-0 text-[0.9rem] text-muted">기업별 사전조사 내용과 질문은 출발 전에 이 카드에 추가돼요.</p>
    </Sheet>
  );
}
