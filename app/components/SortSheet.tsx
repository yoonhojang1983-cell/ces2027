// Files taken with the phone's own camera and recorder at several booths: shown by booth, as found from the
// time each was made, before they are saved. A wrong or unknown booth is picked from the list.
import { useEffect, useMemo, useState } from "react";
import { alreadyKept, fits, limitOf, saveGroups, type SheetState } from "../lib/capture";
import { useChecks, useTeamArrival } from "../lib/checkins";
import { kindOfFile, MB, thumbnail } from "../lib/files";
import { allCompanies } from "../lib/plan";
import { groupFiles, type Found, type Group } from "../lib/sort";
import { useApp } from "../lib/store";
import { takenInfo } from "../lib/taken";
import { dateLabel, hhmm, lvNow } from "../lib/time";
import { Button } from "./ui";

const LABEL: Record<string, string> = { photo: "사진", video: "영상", audio: "녹음" };
const HOW: Record<Group["how"], string> = { arrive: "도착 체크인 시각으로 찾았어요", plan: "일정 시간으로 찾았어요. 맞는지 봐 주세요", date: "파일 날짜로 찾았어요. 맞는지 봐 주세요", none: "어느 부스인지 찾지 못했어요. 골라 주세요" };
const tally = (files: Found[]) => ["photo", "video", "audio"].map((k) => [LABEL[k], files.filter((f) => f.kind === k).length] as const).filter(([, n]) => n).map(([l, n]) => `${l} ${n}`).join(" · ");
const span = (files: Found[]) => {
  const at = files.map((f) => f.at).filter((t): t is number => !!t);
  if (!at.length) return "찍은 시각을 알 수 없어요";
  const a = lvNow(Math.min(...at));
  const b = lvNow(Math.max(...at));
  return `${dateLabel(a.date)} ${hhmm(a.minutes)}${b.minutes !== a.minutes || b.date !== a.date ? `~${hhmm(b.minutes)}` : ""}`;
};

export function SortSheet({ sheet, member }: { sheet: SheetState; member: string }) {
  const { seed, me } = useApp();
  const { checks } = useChecks();
  const arrival = useTeamArrival(checks);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string[]>>({});
  const [left, setLeft] = useState<string[]>([]);
  const [twice, setTwice] = useState(0); // files that look like ones already kept
  const [again, setAgain] = useState(false); // … to be taken all the same
  const [saved, setSaved] = useState(-1); // counting while they are stored
  const companies = useMemo(() => (seed ? allCompanies(seed).sort((a, b) => a.name.localeCompare(b.name)) : []), [seed]);

  useEffect(() => {
    let gone = false;
    void (async () => {
      const picked = sheet.files ?? [];
      const kept = again ? new Set<File>() : await alreadyKept(picked).catch(() => new Set<File>());
      const out: string[] = [];
      const found: Found[] = [];
      for (const file of picked) {
        if (kept.has(file)) continue;
        const kind = kindOfFile(file);
        if (kind === "doc") out.push(`${file.name}: 사진·영상·녹음이 아니어서 뺐어요.`);
        else if (!fits(kind, file.size)) out.push(`${file.name}: ${limitOf(kind) / MB}MB가 넘어 뺐어요. Google 드라이브 앱의 '99_수동업로드' 폴더로 보내 주세요.`);
        else found.push({ file, kind, ...(await takenInfo(file)) });
      }
      if (gone || !seed || !me) return;
      const list = groupFiles(found, seed, me.team, arrival);
      setLeft(out);
      setTwice(kept.size);
      setThumbs({});
      setGroups(list);
      // A few small pictures per group, one after the other: enough to recognise the booth.
      for (const g of list) {
        for (const f of g.files.filter((x) => x.kind !== "audio").slice(0, 4)) {
          const t = await thumbnail(f.file);
          if (gone) return;
          if (t) setThumbs((old) => ({ ...old, [g.key]: [...(old[g.key] ?? []), t] }));
        }
      }
    })();
    return () => {
      gone = true;
    };
    // Once per pick: a check-in arriving meanwhile must not undo what the member chose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet.files, again]);

  if (!groups) return <p className="m-0 py-6 text-center font-bold">찍은 시각을 읽는 중이에요…</p>;
  const total = groups.reduce((n, g) => n + g.files.length, 0);
  const choose = (key: string, id: string) =>
    setGroups(groups.map((g) => {
      if (g.key !== key) return g;
      const c = companies.find((x) => x.id === id);
      return { ...g, how: "none", target: c ? { companyId: c.id, companyName: c.name } : {} };
    }));
  if (saved >= 0)
    return (
      <p role="status" className="m-0 py-6 text-center text-[1.05rem] font-bold leading-relaxed">
        휴대폰에 저장하는 중이에요 <span className="num">{saved}</span> / <span className="num">{total}</span>
        <br />
        <span className="font-medium text-muted">다 될 때까지 앱을 열어 두세요.</span>
      </p>
    );
  return (
    <>
      {twice > 0 && (
        <p className="m-0 flex items-center justify-between gap-3 text-[0.95rem] font-semibold text-muted">
          이미 남긴 것과 같아 보이는 {twice}건은 뺐어요.
          <button onClick={() => setAgain(true)} className="min-h-11 shrink-0 rounded-xl px-2 font-bold text-navy underline underline-offset-4">
            그래도 담기
          </button>
        </p>
      )}
      {left.map((x) => (
        <p key={x} className="m-0 text-[0.95rem] font-semibold text-muted">
          {x}
        </p>
      ))}
      {total === 0 && <p className="m-0 font-bold">새로 담을 것이 없어요.</p>}
      {groups.map((g) => (
        <section key={g.key} className="flex flex-col gap-2 rounded-[22px] bg-white p-4 card-edge">
          <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-3">
            <b className="num text-[1.02rem]">{span(g.files)}</b>
            <span className="text-[0.95rem] text-muted">{tally(g.files)}</span>
          </p>
          {!!thumbs[g.key]?.length && (
            <div className="grid grid-cols-4 gap-1.5">
              {thumbs[g.key].map((t, i) => (
                <img key={i} src={t} alt="" className="aspect-square w-full rounded-xl object-cover" />
              ))}
            </div>
          )}
          {g.files.some((f) => f.kind === "audio") && <p className="m-0 truncate text-[0.95rem] text-muted">{g.files.filter((f) => f.kind === "audio").map((f) => f.file.name).join(", ")}</p>}
          <select
            value={g.target.scheduleId ? "found" : g.target.companyId ?? ""}
            onChange={(e) => choose(g.key, e.target.value)}
            aria-label={`${span(g.files)} 기록의 기업`}
            className="min-h-[3.2rem] w-full rounded-2xl bg-paper px-3 text-[1.05rem] font-bold ring-1 ring-inset ring-navy/10"
          >
            {g.target.scheduleId && <option value="found">{g.target.companyName}</option>}
            <option value="">기업은 나중에 정할게요</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.booth ? ` · ${c.booth}` : ""}
              </option>
            ))}
          </select>
          {(g.target.scheduleId || !g.target.companyId) && <p className={`m-0 text-[0.92rem] ${g.how === "arrive" ? "text-muted" : "font-semibold text-ember"}`}>{HOW[g.how]}</p>}
        </section>
      ))}
      {total > 1 && <p className="m-0 text-[0.92rem] text-muted">묶음에서 일부만 다른 기업이면 담은 뒤 기록함에서 하나씩 바꿀 수 있어요.</p>}
      {total > 0 && (
        <Button
          big
          className="w-full"
          onClick={() => {
            setSaved(0);
            void saveGroups(member, groups, setSaved);
          }}
        >
          {total}건 담기
        </Button>
      )}
    </>
  );
}
