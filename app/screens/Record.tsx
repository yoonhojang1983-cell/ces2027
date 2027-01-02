// The "+기록" tab: a quick record. It opens on the booth being visited (or the one another screen asked
// for), so one tap on 사진 opens the camera.
import { useEffect, useMemo, useRef, useState } from "react";
import { CaptureRow } from "../components/CaptureRow";
import { Icon } from "../components/Icon";
import { Button } from "../components/ui";
import { openSheet, pick, useCapture, type Target } from "../lib/capture";
import { useNav } from "../lib/nav";
import { allCompanies } from "../lib/plan";
import { useApp } from "../lib/store";
import { useVisitNow } from "../lib/visit";

export function Record({ shared }: { shared?: { url?: string; text?: string; title?: string } | null }) {
  const { me, seed } = useApp();
  const { busy } = useCapture();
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

  // A link shared from Tiro is the evening meeting's: it opens its sheet once and belongs to no booth.
  const sharedOnce = useRef(false);
  useEffect(() => {
    if (sharedOnce.current || !(shared?.url || shared?.text)) return;
    sharedOnce.current = true;
    openSheet("tiro", {}, shared);
  }, [shared]);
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

      <section className="rounded-[24px] bg-white p-5 card-edge">
        <h2 className="m-0 sec-title">한꺼번에 담기</h2>
        <p className="m-0 mb-3 mt-1 text-muted">휴대폰 카메라와 녹음 앱으로 남긴 것을 모아서 골라요. 찍은 시각을 보고 어느 부스인지 나눠 드려요.</p>
        <div className="grid grid-cols-2 gap-2">
          <Button tone="secondary" disabled={busy} onClick={() => pick("photo", {}, "album", { sort: true })}>
            <Icon name="camera" size={20} /> 사진·영상
          </Button>
          <Button tone="secondary" disabled={busy} onClick={() => pick("audio", {}, "album", { sort: true })}>
            <Icon name="mic" size={20} /> 녹음 파일
          </Button>
        </div>
      </section>

      <p className="m-0 text-[0.92rem] leading-relaxed text-muted">
        기록은 인터넷이 되면 저절로 보내져요. 사진·파일은 관리자 드라이브의 '01_수집 › 기업 이름' 폴더에 기업별로 쌓이고, 회의 뒤 '정리 완료'를 누르면 클로드가 일지로 정리해요. 명함은 제한 폴더에 따로 보관하고, 총괄·취합 담당만 열어 봐요.
      </p>
    </div>
  );
}
