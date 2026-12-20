import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Button, Section, toast } from "../components/ui";
import { db, type CaptureKind } from "../lib/db";
import { DOC_LIMIT, sha256, thumbnail } from "../lib/files";
import { useNav } from "../lib/nav";
import { allCompanies, companyForItem, daySchedule, focusDate, nowAndNext } from "../lib/plan";
import { useApp } from "../lib/store";
import { nextCaptureId, saveCapture } from "../lib/sync";
import { lvNow } from "../lib/time";

const KINDS: { kind: CaptureKind; label: string; icon: string; hint: string }[] = [
  { kind: "photo", label: "사진", icon: "camera", hint: "부스·패널·제품" },
  { kind: "doc", label: "문서", icon: "doc", hint: "PDF·PPT 등 20MB까지" },
  { kind: "card", label: "명함", icon: "card", hint: "앞면 한 장" },
  { kind: "memo", label: "메모", icon: "memo", hint: "글자·음성 입력" },
  { kind: "video", label: "영상", icon: "video", hint: "드라이브 앱으로 보냄" },
  { kind: "tiro", label: "녹음(Tiro)", icon: "mic", hint: "공유 링크 등록" },
  { kind: "receipt", label: "영수증", icon: "doc", hint: "금액·일자" },
];

const ACCEPT: Partial<Record<CaptureKind, string>> = {
  photo: "image/*",
  card: "image/*",
  receipt: "image/*",
  doc: ".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.hwp,.hwpx,image/*,application/pdf",
};

export function Record({ shared }: { shared?: { url?: string; text?: string; title?: string } | null }) {
  const { me, seed } = useApp();
  const nav = useNav();
  const [kind, setKind] = useState<CaptureKind | null>(shared?.url ? "tiro" : null);
  const [companyId, setCompanyId] = useState<string>("");
  const [memo, setMemo] = useState(shared?.text ?? "");
  const [url, setUrl] = useState(shared?.url ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cameraRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const preview = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : ""), [file]);
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview]);

  const companies = useMemo(() => (seed ? allCompanies(seed).sort((a, b) => a.name.localeCompare(b.name)) : []), [seed]);
  const current = useMemo(() => {
    if (!seed || !me) return undefined;
    const n = lvNow();
    const f = focusDate(seed, n.date, n.year);
    const { now } = nowAndNext(daySchedule(seed, me.team, f.date), n.minutes, f.preview);
    return now;
  }, [seed, me]);

  useEffect(() => {
    const target = nav.recordTarget;
    if (target?.companyId) setCompanyId(target.companyId);
    else if (current && seed) setCompanyId(companyForItem(seed, current)?.id ?? "");
  }, [nav.recordTarget, current, seed]);

  function reset() {
    setKind(null);
    setMemo("");
    setUrl("");
    setFile(null);
    setError("");
  }

  async function save() {
    if (!me || !kind) return;
    setError("");
    if (ACCEPT[kind] && !file) return setError("먼저 사진이나 파일을 골라 주세요.");
    if (kind === "memo" && !memo.trim()) return setError("메모를 적어 주세요.");
    if (kind === "video" && !memo.trim()) return setError("어떤 영상인지 한 줄 적어 주세요. 정리할 때 영상과 연결해요.");
    if (kind === "tiro" && !/^https:\/\//.test(url.trim())) return setError("Tiro에서 '공유'로 받은 링크(https://로 시작)를 붙여 넣어 주세요.");
    if (file && kind === "doc" && file.size > DOC_LIMIT) return setError("20MB가 넘는 파일은 영상처럼 Google 드라이브 앱으로 보내 주세요.");
    setBusy(true);
    try {
      const c = companies.find((x) => x.id === companyId);
      const id = await nextCaptureId(me.id);
      await saveCapture({
        id,
        kind,
        createdAt: Date.now(),
        member: me.id,
        companyId: c?.id,
        companyName: c?.name,
        scheduleId: nav.recordTarget?.scheduleId ?? current?.id,
        memo: memo.trim() || undefined,
        url: kind === "tiro" ? url.trim() : undefined,
        fileName: file?.name,
        mime: file?.type,
        size: file?.size,
        sha256: file ? await sha256(file) : undefined,
        blob: file ?? undefined,
        thumb: file ? await thumbnail(file) : undefined,
        state: "waiting",
      });
      reset();
      const done = kind === "video" ? "영상 설명을 저장했어요." : "기록했어요.";
      toast(`${done} ${navigator.onLine ? "보내는 중이에요." : "인터넷이 연결되면 보낼게요."}`, () => void db.captures.update(id, { deletedAt: Date.now() }));
    } catch {
      setError("저장하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }

  if (!kind) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="m-0 text-[1.4rem] font-bold">무엇을 기록할까요?</h1>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {KINDS.map((k) => (
            <button key={k.kind} onClick={() => setKind(k.kind)} className="flex min-h-[7.5rem] flex-col items-center justify-center gap-2 rounded-3xl bg-white card-edge p-4 text-navy active:bg-paper">
              <Icon name={k.icon} size={34} />
              <span className="text-[1.15rem] font-bold text-ink">{k.label}</span>
              <span className="text-[0.85rem] text-muted">{k.hint}</span>
            </button>
          ))}
        </div>
        <p className="m-0 text-[0.92rem] leading-relaxed text-muted">
          기록은 인터넷이 되면 저절로 보내져요. 사진·파일은 관리자 드라이브의 '01_수집 › 내 이름 폴더 › 날짜'에 쌓이고, 일과 후 요청하면 AI가 기업별로 나눠 정리해요.
        </p>
      </div>
    );
  }

  const meta = KINDS.find((k) => k.kind === kind)!;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="m-0 text-[1.4rem] font-bold">{meta.label} 기록</h1>
        <Button tone="quiet" onClick={reset}>
          다른 기록 고르기
        </Button>
      </div>

      {kind === "video" && (
        <Section title="영상은 이렇게 보내요">
          <ol className="m-0 flex flex-col gap-2 pl-5">
            <li>휴대폰 카메라로 영상을 찍어요.</li>
            <li>갤러리에서 영상을 고르고 [공유] → [드라이브]를 눌러요.</li>
            <li>폴더는 '99_수동업로드' 안의 본인 폴더를 골라요.</li>
            <li>올라간 것을 확인하기 전에는 휴대폰에서 지우지 마세요.</li>
          </ol>
          <p className="m-0 mt-3 text-muted">아래에 기업과 짧은 설명을 남기면 정리할 때 영상과 연결해요.</p>
        </Section>
      )}

      {kind === "tiro" && (
        <Section title="Tiro 녹음 등록">
          <p className="m-0 mb-3 text-muted">녹음 전에 상대방의 동의를 받아 주세요. Tiro에서 [공유] → 링크 복사 → 아래에 붙여 넣기. 파일로 받았다면 드라이브 '04_Tiro/본인 폴더'에 올려도 돼요.</p>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." inputMode="url" className="min-h-[3.1rem] w-full rounded-2xl border border-line px-4 text-base" />
        </Section>
      )}

      {ACCEPT[kind] && (
        <Section>
          <input ref={cameraRef} type="file" accept={ACCEPT[kind]} capture="environment" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <input ref={albumRef} type="file" accept={ACCEPT[kind]} className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className={`grid gap-2 ${kind === "doc" ? "grid-cols-1" : "grid-cols-2"}`}>
            {kind !== "doc" && (
              <Button big onClick={() => cameraRef.current?.click()}>
                <Icon name="camera" /> {file ? "다시 찍기" : "찍기"}
              </Button>
            )}
            <Button big tone={kind === "doc" ? "primary" : "secondary"} onClick={() => albumRef.current?.click()}>
              {kind === "doc" ? (file ? "다른 파일 고르기" : "파일 고르기") : "앨범에서 고르기"}
            </Button>
          </div>
          {preview && <img src={preview} alt="고른 사진 미리보기" className="mt-3 max-h-64 w-full rounded-2xl object-contain bg-paper" />}
          {file && (
            <p className="m-0 mt-3 font-bold">
              {file.name} · {(file.size / 1024 / 1024).toFixed(1)}MB
            </p>
          )}
          {kind === "card" && <p className="m-0 mt-3 text-muted">명함은 관리자 드라이브의 제한 폴더에 따로 보관하고, 총괄·취합 담당만 열어 봐요.</p>}
        </Section>
      )}

      <Section title={kind === "receipt" ? "어느 기업 일로 쓴 돈인가요?(선택)" : "어느 기업 기록인가요?"}>
        <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="min-h-[3.1rem] w-full rounded-2xl bg-white card-edge px-3 text-base">
          <option value="">나중에 정할게요</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.booth ? `· ${c.booth}` : ""} {c.status === "테크투어" ? "· 테크투어" : ""}
            </option>
          ))}
        </select>
      </Section>

      <Section title={kind === "memo" ? "메모" : kind === "video" ? "영상 설명" : "메모(선택)"}>
        <textarea
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          rows={kind === "memo" ? 6 : 3}
          placeholder={
            kind === "receipt" ? "예: 1/7 택시비 35달러" : kind === "video" ? "예: 시연 2분, 부스 정면" : "자판의 마이크 단추로 말해서 적을 수도 있어요"
          }
          className="w-full rounded-2xl border border-line p-3 text-base"
        />
      </Section>

      {error && (
        <p className="m-0 font-bold text-alert" role="alert">
          {error}
        </p>
      )}
      <Button big onClick={save} disabled={busy} className="w-full">
        {busy ? "저장하는 중…" : kind === "video" ? "영상 설명 저장하기" : "저장하기"}
      </Button>
    </div>
  );
}
