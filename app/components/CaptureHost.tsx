// Mounted once in the app: the camera and album inputs, the memo/Tiro sheet and the "다시 저장" bar.
// Being outside every screen, it survives a visit card that disappears while the camera is open.
import { useEffect, useState } from "react";
import { inputs, quickSave, saveFile, setCapture, takePending, useCapture } from "../lib/capture";
import { useBackClose } from "../lib/back";
import { useApp } from "../lib/store";
import { Button, Sheet } from "./ui";

const LABEL: Record<string, string> = { photo: "사진", card: "명함" };

export function CaptureHost() {
  const { me } = useApp();
  const { busy, sheet, failed } = useCapture();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => setError(""), [sheet?.kind]);

  const picked = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    const p = takePending();
    input.value = ""; // the same picture can be picked again; the File stays readable
    if (!file || !p || !me) return;
    void saveFile(me.id, p.kind, p.target, file);
  };
  const close = () => setCapture({ sheet: null });
  useBackClose(!!sheet, close);
  async function saveSheet() {
    if (!sheet || !me || saving) return;
    if (sheet.kind === "memo" && !sheet.text.trim()) return setError("메모를 적어 주세요.");
    if (sheet.kind === "tiro" && !/^https:\/\//.test(sheet.url.trim())) return setError("Tiro에서 '공유'로 받은 링크(https://로 시작)를 붙여 넣어 주세요.");
    setSaving(true);
    try {
      await quickSave(me.id, sheet.kind, sheet.target, sheet.kind === "memo" ? { memo: sheet.text } : { url: sheet.url, memo: sheet.text });
      close();
    } catch {
      setError("저장하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setSaving(false);
    }
  }
  const edit = (p: { url?: string; text?: string }) => sheet && setCapture({ sheet: { ...sheet, ...p } });
  const who = sheet?.target.companyName ? `${sheet.target.companyName} · ` : "";

  return (
    <>
      <input ref={(el) => void (inputs.camera = el)} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => picked(e.currentTarget)} />
      <input ref={(el) => void (inputs.album = el)} type="file" accept="image/*" className="hidden" onChange={(e) => picked(e.currentTarget)} />

      {failed && me && (
        <div role="alert" className="safe-bottom fixed inset-x-3 bottom-24 z-50 mx-auto flex max-w-xl items-center gap-2 rounded-2xl bg-night p-3 text-white shadow-lg">
          <p className="m-0 min-w-0 flex-1 text-[0.95rem] font-semibold">
            {LABEL[failed.kind] ?? "기록"}을 저장하지 못했어요{failed.target.companyName ? ` (${failed.target.companyName})` : ""}.
          </p>
          <button onClick={() => void saveFile(me.id, failed.kind, failed.target, failed.file)} disabled={busy} className="min-h-12 shrink-0 rounded-xl bg-ember px-3 font-bold text-white">
            다시 저장
          </button>
          <button onClick={() => setCapture({ failed: null })} className="min-h-12 shrink-0 rounded-xl px-2 font-bold text-sky">
            버리기
          </button>
        </div>
      )}

      {sheet && (
        <Sheet title={sheet.kind === "memo" ? `${who}메모` : `${who}녹음 링크(Tiro)`} onClose={close}>
          {sheet.kind === "tiro" && (
            <>
              <p className="m-0 text-muted">녹음은 Tiro 앱에서 해요. 녹음 전에 상대방의 동의를 받아 주세요. 녹음이 끝나면 Tiro에서 [공유] → 링크 복사 → 아래에 붙여 넣어요.</p>
              <input value={sheet.url} onChange={(e) => edit({ url: e.target.value })} placeholder="https://..." inputMode="url" aria-label="Tiro 공유 링크" className="min-h-[3.4rem] w-full rounded-2xl bg-white px-4 text-base card-edge" />
            </>
          )}
          <textarea
            value={sheet.text}
            onChange={(e) => edit({ text: e.target.value })}
            rows={sheet.kind === "memo" ? 7 : 3}
            autoFocus={sheet.kind === "memo"}
            aria-label={sheet.kind === "memo" ? "메모" : "설명(선택)"}
            placeholder={sheet.kind === "memo" ? "자판의 마이크 단추를 누르고 말하면 글자로 적혀요" : "설명(선택). 예: 담당자 설명 10분"}
            className="w-full rounded-2xl bg-white p-4 text-[1.05rem] card-edge"
          />
          {error && (
            <p className="m-0 font-bold text-alert" role="alert">
              {error}
            </p>
          )}
          <Button big onClick={() => void saveSheet()} disabled={saving} className="w-full">
            {saving ? "저장하는 중…" : "저장하기"}
          </Button>
        </Sheet>
      )}
    </>
  );
}
