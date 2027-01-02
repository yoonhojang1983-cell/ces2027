// Mounted once in the app: the file inputs, the record sheets, the "한 장 더" bar and the "다시 저장" bar.
// Being outside every screen, it survives a visit card that disappears while the camera is open.
import { useEffect, useState } from "react";
import { alreadyKept, captionSaved, fits, inputs, keepDraft, kindFor, limitOf, openSheet, pick, quickSave, retryFailed, saveFiles, setCapture, takePending, undoPick, useCapture, type SheetState } from "../lib/capture";
import { useBackClose } from "../lib/back";
import { isIOS, kindOfFile, MB } from "../lib/files";
import { tidyMemo } from "../lib/memo";
import { useApp } from "../lib/store";
import { Icon } from "./Icon";
import { MemoField } from "./MemoField";
import { RecordSheet } from "./RecordSheet";
import { SortSheet } from "./SortSheet";
import { Button, Sheet, toast } from "./ui";
import { FinishSheet } from "./VisitEnd";

const LABEL: Record<string, string> = { photo: "사진", card: "명함", doc: "문서", video: "영상", audio: "음성" };
const UNIT: Record<string, string> = { photo: "장", card: "장", doc: "건", video: "건", audio: "건" };
const DOCS = ".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.hwp,.hwpx,image/*,application/pdf";

export function CaptureHost() {
  const { me } = useApp();
  const { busy, sheet, failed, burst } = useCapture();

  const picked = async (input: HTMLInputElement) => {
    let files = [...(input.files ?? [])];
    const p = takePending();
    input.value = ""; // the same picture can be picked again; the File stays readable
    if (!files.length || !p || !me) return;
    if (p.sort) return openSheet("sort", {}, { files });
    const ending = sheet?.kind === "finish"; // the closing sheet stays open until "방문 끝" is pressed
    if (p.from === "album" && p.kind !== "doc") {
      // Picked at the booth and again at its end: the same file is kept once.
      setCapture({ busy: true }); // from here on: the visit cannot end, nor a second pick start, in between
      const kept = await alreadyKept(files, p.target).catch(() => new Set<File>());
      setCapture({ busy: false }); // saving takes over at once, below
      files = files.filter((f) => !kept.has(f));
      if (!files.length) return void toast("이 부스에 이미 담은 파일이에요.");
    }
    // The phone's file list may offer anything: only a recording is a recording.
    const right = p.kind === "audio" ? files.filter((f) => kindOfFile(f) === "audio") : files;
    const ok = right.filter((f) => fits(kindFor(p.kind, f), f.size));
    const big = right.find((f) => !fits(kindFor(p.kind, f), f.size));
    const film = !ending && !!big && kindFor(p.kind, big) === "video";
    if (big && film) openSheet("video", p.target, { tooBig: { name: big.name, size: big.size } });
    else if (!ending && ok.length && (p.kind === "video" || p.kind === "audio")) setCapture({ sheet: null });
    const saved = ok.length ? saveFiles(me.id, p.kind, p.target, ok, p.from) : Promise.resolve();
    // After the rest is saved: saving clears the line that is on the screen.
    void saved.then(() => {
      if (right.length < files.length) toast("녹음 파일이 아닌 것은 뺐어요. 확장자가 m4a·mp3·wav인 파일을 골라 주세요.");
      else if (big && !film) toast(`${big.name}: ${limitOf(p.kind) / MB}MB가 넘어 저장하지 않았어요. Google 드라이브 앱의 '99_수동업로드' 폴더로 보내 주세요.`);
      if (ok.length) p.after?.();
    });
  };
  const close = () => {
    if (sheet && (sheet.kind === "memo" || sheet.kind === "finish") && tidyMemo(sheet.text)) toast("쓰던 메모는 남겨 두었어요. 메모를 다시 열면 이어서 쓸 수 있어요.");
    setCapture({ sheet: null });
  };
  useBackClose(!!sheet, close);

  // The bar steps aside by itself; the records are saved either way.
  useEffect(() => {
    if (!burst) return;
    const t = setTimeout(() => setCapture({ burst: null }), 12_000);
    return () => clearTimeout(t);
  }, [burst]);

  const who = sheet?.target.companyName ? `${sheet.target.companyName} · ` : "";
  const TITLE: Record<SheetState["kind"], string> = { memo: "메모", tiro: "회의 녹음 링크(Tiro)", caption: "설명 쓰기", audio: "음성", video: "영상", finish: "방문 마무리", sort: "한꺼번에 담기" };
  const taken = burst?.picks.flatMap((p) => p.ids) ?? [];
  const shown = burst?.picks[burst.picks.length - 1]?.thumb;
  const bar = "safe-bottom fixed inset-x-3 bottom-24 mx-auto max-w-xl rounded-2xl text-white shadow-lg";

  return (
    <>
      <input ref={(el) => void (inputs.camera = el)} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void picked(e.currentTarget)} />
      <input ref={(el) => void (inputs.album = el)} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => void picked(e.currentTarget)} />
      <input ref={(el) => void (inputs.cards = el)} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void picked(e.currentTarget)} />
      <input ref={(el) => void (inputs.video = el)} type="file" accept="video/*" multiple className="hidden" onChange={(e) => void picked(e.currentTarget)} />
      {/* iPhone: with a sound type the list opens on the photo album and may grey out recordings, so any file is offered there. */}
      <input ref={(el) => void (inputs.audio = el)} type="file" accept={isIOS() ? undefined : "audio/*"} multiple className="hidden" onChange={(e) => void picked(e.currentTarget)} />
      <input ref={(el) => void (inputs.doc = el)} type="file" accept={DOCS} multiple className="hidden" onChange={(e) => void picked(e.currentTarget)} />

      {failed.length > 0 && me ? (
        <div role="alert" className={`${bar} z-50 flex items-center gap-2 bg-night p-3`}>
          <p className="m-0 min-w-0 flex-1 text-[0.95rem] font-semibold">
            {failed.length === 1 ? LABEL[failed[0].kind] : "기록"} {failed.reduce((n, f) => n + f.files.length, 0)}건을 저장하지 못했어요{failed.length === 1 && failed[0].target.companyName ? ` (${failed[0].target.companyName})` : ""}. 저장 공간을 확인해 주세요.
          </p>
          <button onClick={() => void retryFailed(me.id)} disabled={busy} className="min-h-12 shrink-0 rounded-xl bg-ember px-3 font-bold text-white">
            다시 저장
          </button>
          <button onClick={() => setCapture({ failed: [] })} className="min-h-12 shrink-0 rounded-xl px-2 font-bold text-sky">
            버리기
          </button>
        </div>
      ) : (
        burst && sheet?.kind !== "finish" && (
          <div role="status" aria-live="polite" className={`${bar} z-50 bg-ink p-3`}>
            <div className="flex items-center gap-3">
              {shown ? <img src={shown} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" /> : <Icon name={burst.kind === "audio" ? "mic" : burst.kind} size={26} className="mx-2 shrink-0" />}
              <p className="m-0 min-w-0 flex-1 text-[1rem] font-semibold leading-snug">
                {burst.target.companyName ? <span className="block truncate text-[0.88rem] font-medium text-white/75">{burst.target.companyName}</span> : null}
                {burst.mixed ? "사진·영상" : LABEL[burst.kind]} <span className="num">{taken.length}</span>
                {burst.mixed ? "건" : UNIT[burst.kind]} 저장했어요
              </p>
              <button
                onClick={() => void undoPick(burst)}
                className="min-h-12 shrink-0 rounded-xl px-2 font-bold text-amber"
              >
                되돌리기
              </button>
              <button onClick={() => setCapture({ burst: null })} className="min-h-12 shrink-0 rounded-xl px-2 font-bold text-sky">
                닫기
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button onClick={() => openSheet("caption", burst.target, { ids: taken })} className="min-h-12 rounded-xl bg-white/10 font-bold text-white ring-1 ring-inset ring-white/25">
                {taken.length > 1 ? `${taken.length}${burst.mixed ? "건" : UNIT[burst.kind]}에 설명 쓰기` : "설명 쓰기"}
              </button>
              <button onClick={() => pick(burst.kind, burst.target, burst.from)} disabled={busy} className="min-h-12 rounded-xl bg-ember font-bold text-white">
                {burst.from === "camera" ? "한 장 더 찍기" : "더 고르기"}
              </button>
            </div>
          </div>
        )
      )}

      {sheet && me && (
        <Sheet title={`${who}${TITLE[sheet.kind]}`} onClose={close}>
          {sheet.kind === "audio" || sheet.kind === "video" ? (
            <RecordSheet key={sheet.kind} sheet={sheet} member={me.id} />
          ) : sheet.kind === "finish" ? (
            <FinishSheet sheet={sheet} member={me.id} />
          ) : sheet.kind === "sort" ? (
            <SortSheet sheet={sheet} member={me.id} />
          ) : (
            <TextSheet key={sheet.kind} sheet={sheet} member={me.id} />
          )}
        </Sheet>
      )}
    </>
  );
}

function TextSheet({ sheet, member }: { sheet: SheetState; member: string }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const edit = (p: Partial<SheetState>) => setCapture({ sheet: { ...sheet, ...p } });
  async function save() {
    if (saving) return;
    const memo = tidyMemo(sheet.text);
    if (sheet.kind !== "tiro" && !memo) return setError(sheet.kind === "memo" ? "메모를 적어 주세요." : "설명을 적어 주세요.");
    if (sheet.kind === "tiro" && !/^https:\/\//.test(sheet.url.trim())) return setError("Tiro에서 '공유'로 받은 링크(https://로 시작)를 붙여 넣어 주세요.");
    setSaving(true);
    try {
      if (sheet.kind === "caption") {
        await captionSaved(sheet.ids ?? [], memo);
        toast("설명을 저장했어요.");
      } else {
        await quickSave(member, sheet.kind as "memo" | "tiro", sheet.target, sheet.kind === "memo" ? { memo } : { url: sheet.url, memo: sheet.text });
        if (sheet.kind === "memo") keepDraft(sheet.target, "");
      }
      setCapture({ sheet: null });
      sheet.after?.();
    } catch {
      setError("저장하지 못했어요. 다시 눌러 주세요.");
      setSaving(false);
    }
  }
  return (
    <>
      {sheet.kind === "tiro" && (
        <>
          <p className="m-0 text-muted">일과 뒤 회의를 Tiro로 녹음한 분만 등록해요. Tiro에서 [공유] → 링크 복사 → 아래에 붙여 넣어요. 부스에서 녹음한 파일은 [녹음 파일]로 담아요.</p>
          <input value={sheet.url} onChange={(e) => edit({ url: e.target.value })} placeholder="https://..." inputMode="url" aria-label="Tiro 공유 링크" className="min-h-[3.4rem] w-full rounded-2xl bg-white px-4 text-base card-edge" />
        </>
      )}
      {sheet.kind === "memo" ? (
        <MemoField sheet={sheet} rows={7} focus />
      ) : (
        <textarea
          value={sheet.text}
          onChange={(e) => edit({ text: e.target.value })}
          rows={3}
          autoFocus={sheet.kind === "caption"}
          aria-label={sheet.kind === "caption" ? "설명" : "설명(선택)"}
          placeholder={sheet.kind === "caption" ? "예: 누수 감지 센서 시연 화면" : "설명(선택). 예: 1/7 저녁 전체 회의"}
          className="w-full rounded-2xl bg-white p-4 text-[1.05rem] card-edge"
        />
      )}
      {error && (
        <p className="m-0 font-bold text-alert" role="alert">
          {error}
        </p>
      )}
      <Button big onClick={() => void save()} disabled={saving} className="w-full">
        {saving ? "저장하는 중…" : "저장하기"}
      </Button>
    </>
  );
}
