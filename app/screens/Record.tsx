// The "+기록" tab: a quick record. It opens on the booth being visited (or the one another screen asked
// for), so one tap on 사진 opens the camera. Documents and video steps sit under "더 보기".
import { useEffect, useMemo, useRef, useState } from "react";
import { CaptureRow } from "../components/CaptureRow";
import { Icon } from "../components/Icon";
import { Button, Section } from "../components/ui";
import { openSheet, quickSave, type Target } from "../lib/capture";
import { DOC_LIMIT } from "../lib/files";
import { useNav } from "../lib/nav";
import { allCompanies } from "../lib/plan";
import { useApp } from "../lib/store";
import { useVisitNow } from "../lib/visit";

export function Record({ shared }: { shared?: { url?: string; text?: string; title?: string } | null }) {
  const { me, seed } = useApp();
  const nav = useNav();
  const visit = useVisitNow();
  const companies = useMemo(() => (seed ? allCompanies(seed).sort((a, b) => a.name.localeCompare(b.name)) : []), [seed]);

  // What the records belong to unless the member picks another company.
  const base = useMemo((): Target & { from?: "screen" | "visit" } => {
    const t = nav.recordTarget;
    if (t?.companyId || t?.scheduleId) {
      const c = companies.find((x) => x.id === t.companyId);
      const item = t.scheduleId ? seed?.schedule.find((s) => s.id === t.scheduleId) : undefined;
      return { companyId: c?.id, companyName: c?.name ?? item?.title, scheduleId: t.scheduleId, from: "screen" };
    }
    if (visit) return { companyId: visit.company?.id, companyName: visit.company?.name ?? visit.item.title, scheduleId: visit.item.id, from: "visit" };
    return {};
  }, [nav.recordTarget, visit, companies, seed]);

  // "" keeps the base, "-" means no company yet, anything else is a company id. Another screen's request
  // resets the choice; a teammate's check-in meanwhile does not overwrite it.
  const [picked, setPicked] = useState("");
  useEffect(() => setPicked(""), [nav.recordTarget]);
  const target: Target = useMemo(() => {
    if (!picked) return base;
    if (picked === "-") return {};
    const c = companies.find((x) => x.id === picked);
    return { companyId: c?.id, companyName: c?.name };
  }, [picked, base, companies]);
  const atVisit = !picked && base.from === "visit";
  const [more, setMore] = useState<"doc" | "video" | null>(null);

  // A link shared from Tiro opens its sheet once.
  const sharedOnce = useRef(false);
  useEffect(() => {
    if (sharedOnce.current || !(shared?.url || shared?.text)) return;
    sharedOnce.current = true;
    openSheet("tiro", target, shared);
  }, [shared, target]);
  if (!me) return null;

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-[24px] bg-white p-5 card-edge">
        <p className="m-0 text-[0.95rem] font-bold text-ember">{atVisit ? "방문 중" : "기록"}</p>
        <label className="mt-1 block">
          <span className="sr-only">어느 기업 기록인가요?</span>
          <select value={picked} onChange={(e) => setPicked(e.target.value)} className="min-h-[3.4rem] w-full rounded-2xl bg-paper px-3 text-[1.15rem] font-bold ring-1 ring-inset ring-navy/10">
            {base.companyName ? <option value="">{base.companyName}</option> : <option value="">기업은 나중에 정할게요</option>}
            {base.companyName && <option value="-">기업은 나중에 정할게요</option>}
            {companies
              .filter((c) => c.id !== base.companyId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.booth ? ` · ${c.booth}` : ""}
                  {c.status === "테크투어" ? " · 테크투어" : ""}
                </option>
              ))}
          </select>
        </label>
        <p className="m-0 mb-4 mt-2 text-[0.9rem] text-muted">{atVisit ? "도착 체크인한 부스로 골라 두었어요. 다른 기업이면 위에서 바꿔요." : "기업을 고른 뒤 아래 단추를 눌러요. 정하지 않은 기록은 기록함에서 나중에 기업을 정할 수 있어요."}</p>
        <CaptureRow big target={target} />
      </section>

      <Section title="더 보기">
        <div className="grid grid-cols-2 gap-2">
          <Button tone={more === "doc" ? "primary" : "secondary"} onClick={() => setMore(more === "doc" ? null : "doc")}>
            <Icon name="doc" size={20} /> 문서
          </Button>
          <Button tone={more === "video" ? "primary" : "secondary"} onClick={() => setMore(more === "video" ? null : "video")}>
            <Icon name="video" size={20} /> 영상
          </Button>
        </div>
        {more && <MoreForm key={more} kind={more} target={target} member={me.id} onDone={() => setMore(null)} />}
      </Section>

      <p className="m-0 text-[0.92rem] leading-relaxed text-muted">
        기록은 인터넷이 되면 저절로 보내져요. 사진·파일은 관리자 드라이브의 '01_수집 › 기업 이름' 폴더에 기업별로 쌓이고, 회의 뒤 '정리 완료'를 누르면 클로드가 일지로 정리해요. 명함은 제한 폴더에 따로 보관하고, 총괄·취합 담당만 열어 봐요.
      </p>
    </div>
  );
}

export function MoreForm({ kind, target, member, onDone }: { kind: "doc" | "video"; target: Target; member: string; onDone: () => void }) {
  const pickRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setError("");
    if (kind === "doc" && !file) return setError("먼저 파일을 골라 주세요.");
    if (kind === "doc" && file && file.size > DOC_LIMIT) return setError("20MB가 넘는 파일은 영상처럼 Google 드라이브 앱으로 보내 주세요.");
    if (kind === "video" && !memo.trim()) return setError("어떤 영상인지 한 줄 적어 주세요. 정리할 때 영상과 연결해요.");
    setBusy(true);
    try {
      // Only a document carries a file; a video note is text (the video goes through the Drive app).
      await quickSave(member, kind, { ...target }, { file: kind === "doc" ? (file ?? undefined) : undefined, memo });
      onDone();
    } catch {
      setError("저장하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 flex flex-col gap-3">
      {kind === "video" ? (
        <ol className="m-0 flex flex-col gap-2 pl-5">
          <li>휴대폰 카메라로 영상을 찍어요.</li>
          <li>갤러리에서 영상을 고르고 [공유] → [드라이브]를 눌러요.</li>
          <li>폴더는 '99_수동업로드' 안의 본인 폴더를 골라요.</li>
          <li>올라간 것을 확인하기 전에는 휴대폰에서 지우지 마세요.</li>
        </ol>
      ) : (
        <>
          <input ref={pickRef} type="file" accept=".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.hwp,.hwpx,image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <Button onClick={() => pickRef.current?.click()}>{file ? "다른 파일 고르기" : "파일 고르기"}</Button>
          {file && (
            <p className="m-0 font-bold">
              {file.name} · {(file.size / 1024 / 1024).toFixed(1)}MB
            </p>
          )}
        </>
      )}
      <textarea
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        rows={3}
        aria-label={kind === "video" ? "영상 설명" : "메모(선택)"}
        placeholder={kind === "video" ? "영상 설명. 예: 시연 2분, 부스 정면" : "메모(선택)"}
        className="w-full rounded-2xl border border-line p-3 text-base"
      />
      {error && (
        <p className="m-0 font-bold text-alert" role="alert">
          {error}
        </p>
      )}
      <Button big onClick={() => void save()} disabled={busy} className="w-full">
        {busy ? "저장하는 중…" : kind === "video" ? "영상 설명 저장하기" : "문서 저장하기"}
      </Button>
    </div>
  );
}
