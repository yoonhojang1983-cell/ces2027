// Voice and video of a booth: a file made with the phone's own recorder or camera (what most members use), or
// one recorded inside the app. Both are saved onto the booth at once.
// Closing the sheet, a phone call or another app ends the recording and keeps what was recorded.
import { useEffect, useRef, useState } from "react";
import { keepFailed, openSheet, pick, quickSave, readDraft, setCapture, type SheetState } from "../lib/capture";
import { MB, MEDIA_LIMIT } from "../lib/files";
import { canRecord, clockText, openStream, REC_LIMIT, startRecording, type Recording, type RecEnd, type RecKind } from "../lib/recorder";
import { useWakeLock } from "../lib/wake";
import { VoiceFileHelp } from "./FileHelp";
import { Icon } from "./Icon";
import { Button } from "./ui";

const field = "w-full rounded-2xl bg-white p-4 text-[1.05rem] card-edge";

export function RecordSheet({ sheet, member }: { sheet: SheetState; member: string }) {
  const kind = sheet.kind as RecKind;
  const voice = kind === "audio";
  const max = REC_LIMIT[kind];
  const [step, setStep] = useState<"ready" | "asking" | "on" | "saving">("ready");
  const [stream, setStream] = useState<MediaStream | null>(null); // video: the picture while recording
  const [problem, setProblem] = useState<"" | "denied" | "none" | "save" | "empty">(canRecord() ? "" : "none");
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(-1);
  const [heard, setHeard] = useState(true); // any sound in the last three seconds (a pause between words is fine)
  const [sure, setSure] = useState(false); // "저장하지 않기" asks once more
  const [memo, setMemo] = useState("");
  const words = useRef("");
  words.current = memo;
  const rec = useRef<Recording | null>(null);
  const live = useRef<MediaStream | null>(null);
  const kept = useRef<File | null>(null); // a finished recording the phone could not store
  const open = useRef(true);
  const view = useRef<HTMLVideoElement>(null);
  useWakeLock(step === "on" || !!stream);

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      // Left while recording: what was recorded is saved, with an undo.
      if (rec.current) rec.current.stop();
      else live.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  useEffect(() => {
    if (view.current) view.current.srcObject = stream;
  }, [stream, step]);
  useEffect(() => {
    if (step !== "on") return;
    const t0 = performance.now();
    let loud = t0;
    const id = setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      setSeconds(s);
      const now = rec.current?.level() ?? -1;
      if (now < 0 || now >= 0.06) loud = performance.now();
      setLevel(now);
      setHeard(performance.now() - loud < 3000);
      if (s >= max) rec.current?.stop();
    }, 200);
    return () => clearInterval(id);
  }, [step, max]);

  async function save(file: File, end: RecEnd = "user") {
    const here = open.current;
    kept.current = file;
    if (here) setStep("saving");
    try {
      await quickSave(member, kind, sheet.target, { file, memo: words.current });
      kept.current = null;
      if (!open.current) return; // closed by hand: the recording is kept, the next step is not taken
      setCapture({ sheet: null });
      // A phone call or another app ended it: saved, but the visit goes on until the member ends it.
      if (end === "user") sheet.after?.();
    } catch {
      if (!open.current) return keepFailed({ kind, target: sheet.target, files: [file], memo: words.current });
      setProblem("save");
      setStep("ready");
    }
  }
  async function ask(): Promise<MediaStream | null> {
    setProblem("");
    setStep("asking");
    try {
      const s = await openStream(kind);
      if (!open.current) {
        s.getTracks().forEach((t) => t.stop());
        return null;
      }
      live.current = s;
      return s;
    } catch (e) {
      if (open.current) {
        setProblem((e as Error)?.name === "NotAllowedError" ? "denied" : "none");
        setStep("ready");
      }
      return null;
    }
  }
  async function start() {
    const s = await ask();
    if (!s) return;
    setSure(false);
    setSeconds(0);
    setLevel(-1);
    try {
      rec.current = startRecording(kind, s, (file, end) => {
        rec.current = null;
        live.current = null;
        if (open.current) setStream(null);
        if (file) return void save(file, end);
        if (open.current) {
          setProblem("empty");
          setStep("ready");
        }
      });
      if (!voice) setStream(s);
      setStep("on");
    } catch {
      s.getTracks().forEach((t) => t.stop());
      live.current = null;
      setStream(null);
      setProblem("none");
      setStep("ready");
    }
  }
  /** Without the other person's consent, or started by mistake: nothing is saved. */
  function discard() {
    rec.current?.drop();
    rec.current = null;
    live.current = null;
    setStream(null);
    setMemo("");
    setStep("ready");
  }

  const on = step === "on";
  const left = Math.max(0, Math.ceil(max - seconds));
  return (
    <>
      {problem && (
        <p role="alert" className="m-0 rounded-2xl bg-white p-4 font-semibold text-alert card-edge">
          {problem === "denied" && `${voice ? "마이크" : "카메라·마이크"} 사용이 막혀 있어요. 주소창의 자물쇠(설치한 앱은 휴대폰 설정 › 앱 › CES 2027 › 권한)에서 허용한 뒤 다시 눌러 주세요.`}
          {problem === "none" && (voice ? "이 기기에서는 앱 녹음을 쓸 수 없어요. 휴대폰 기본 녹음 앱으로 녹음한 뒤 [녹음 파일 가져오기]를 눌러 주세요." : "이 기기에서는 앱 촬영을 쓸 수 없어요. 휴대폰 카메라로 찍은 뒤 [앨범 영상 고르기]를 눌러 주세요.")}
          {problem === "save" && "저장하지 못했어요. 휴대폰 저장 공간을 확인하고 [다시 저장]을 눌러 주세요."}
          {problem === "empty" && `${voice ? "녹음" : "촬영"}된 내용이 없어요. 다시 눌러 주세요.`}
        </p>
      )}

      {voice && step === "ready" && !kept.current ? (
        <p className="m-0 text-[1rem] leading-relaxed text-muted">
          휴대폰 기본 녹음 앱으로 녹음한 파일을 골라요. 여러 개를 한 번에 골라도 돼요.
          <br />
          상대방 말을 녹음할 때는 먼저 동의를 받아 주세요.
        </p>
      ) : voice ? (
        <section className="flex flex-col items-center gap-3 rounded-[24px] bg-white p-6 text-center card-edge" aria-live="off">
          <span className={`flex h-20 w-20 items-center justify-center rounded-full ${on ? "bg-ember text-white" : "bg-paper text-navy"}`} style={on && level >= 0 ? { boxShadow: `0 0 0 ${Math.round(4 + level * 18)}px rgba(255,122,47,0.22)` } : undefined}>
            <Icon name="mic" size={38} />
          </span>
          {on ? (
            <>
              <p className="num m-0 text-[2.2rem] font-semibold leading-none">{clockText(seconds)}</p>
              <p className="m-0 text-[0.95rem] text-muted">{level < 0 ? "녹음하고 있어요" : !heard ? "소리가 거의 안 들려요. 휴대폰을 입 가까이 대 주세요" : "소리가 잘 들어오고 있어요"}</p>
              {left <= 30 && <p className="m-0 font-bold text-alert">{left}초 뒤에 저절로 저장돼요</p>}
            </>
          ) : (
            <p className="m-0 text-[1rem] text-muted">{kept.current ? "녹음은 아직 이 화면에 있어요." : "마이크를 준비하고 있어요."}</p>
          )}
        </section>
      ) : (
        (stream || on) && (
          <section className="relative overflow-hidden rounded-[24px] bg-night">
            <video ref={view} muted playsInline autoPlay className="max-h-[52dvh] w-full object-contain" aria-label="카메라 화면" />
            {on && (
              <p className="num absolute left-3 top-3 m-0 rounded-full bg-alert px-3 py-1 text-[1rem] font-semibold text-white">
                {clockText(seconds)} / {clockText(max)}
              </p>
            )}
          </section>
        )
      )}

      {step === "ready" && kept.current ? (
        <Button big tone="ember" className="w-full" onClick={() => void save(kept.current!)}>
          다시 저장
        </Button>
      ) : on ? (
        <Button big tone="danger" className="w-full" onClick={() => rec.current?.stop()}>
          {voice ? "녹음 끝내고 저장" : "촬영 끝내고 저장"}
        </Button>
      ) : voice && step === "ready" ? (
        <>
          <Button big tone="ember" className="w-full" onClick={() => pick("audio", sheet.target, "album", { after: sheet.after })}>
            <Icon name="mic" size={24} /> 녹음 파일 가져오기
          </Button>
          <VoiceFileHelp />
          <div className={`grid gap-2 ${canRecord() ? "grid-cols-2" : ""}`}>
            {canRecord() && (
              <Button tone="secondary" onClick={() => void start()}>
                앱에서 바로 녹음
              </Button>
            )}
            <Button tone="secondary" onClick={() => openSheet("memo", sheet.target, { after: sheet.after, text: readDraft(sheet.target) })}>
              글로 메모
            </Button>
          </div>
          {canRecord() && <p className="m-0 text-[0.92rem] text-muted">앱에서 바로 녹음하면 한 번에 {max / 60}분까지 되고, 끝내면 이 부스에 저절로 담겨요.</p>}
        </>
      ) : voice ? (
        <Button big tone="ember" className="w-full" disabled>
          {step === "saving" ? "저장하는 중…" : "준비하는 중…"}
        </Button>
      ) : (
        <VideoChoices sheet={sheet} member={member} waiting={step !== "ready"} saving={step === "saving"} onCamera={canRecord() ? () => void start() : undefined} />
      )}

      {(on || (voice && step !== "ready") || stream) && (
        <input value={memo} onChange={(e) => setMemo(e.target.value)} aria-label="설명(선택)" placeholder={voice ? "설명(선택). 예: 담당자 설명 요약" : "설명(선택). 예: 시연 장면, 부스 정면"} className="min-h-[3.4rem] w-full rounded-2xl bg-white px-4 text-base card-edge" />
      )}

      {on && (
        <button onClick={() => (sure ? discard() : setSure(true))} className="min-h-12 self-center rounded-xl px-4 font-bold text-alert">
          {sure ? "한 번 더 누르면 지워져요" : "저장하지 않고 그만두기"}
        </button>
      )}
    </>
  );
}

function VideoChoices({ sheet, member, waiting, saving, onCamera }: { sheet: SheetState; member: string; waiting: boolean; saving: boolean; onCamera?: () => void }) {
  const big = sheet.tooBig;
  const [steps, setSteps] = useState(!!big);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (big) setSteps(true);
  }, [big]);
  // The video itself goes through the Drive app; this line lets the evening work find it.
  async function saveNote() {
    if (!memo.trim()) return setError("어떤 영상인지 한 줄 적어 주세요. 정리할 때 영상과 연결해요.");
    setBusy(true);
    try {
      await quickSave(member, "video", sheet.target, { memo: big ? `${memo.trim()} (드라이브로 보냄: ${big.name})` : `${memo.trim()} (드라이브로 보냄)` });
      setCapture({ sheet: null });
    } catch {
      setError("저장하지 못했어요. 다시 눌러 주세요.");
      setBusy(false);
    }
  }
  return (
    <>
      {big && (
        <p role="alert" className="m-0 rounded-2xl bg-white p-4 font-semibold card-edge">
          고른 영상이 <span className="num">{Math.round(big.size / MB)}MB</span>예요. 앱은 <span className="num">{MEDIA_LIMIT / MB}MB</span>까지 보낼 수 있어서, 이 영상은 아래 순서로 드라이브 앱에서 보내 주세요.
        </p>
      )}
      <Button big tone={big ? "secondary" : "ember"} className="w-full" disabled={waiting} onClick={() => pick("video", sheet.target, "album")}>
        <Icon name="video" size={24} /> 앨범 영상 고르기
      </Button>
      {onCamera && (
        <Button big tone="secondary" className="w-full" disabled={waiting} onClick={onCamera}>
          {saving ? "저장하는 중…" : waiting ? "카메라를 켜는 중…" : "앱에서 바로 찍기(1분)"}
        </Button>
      )}
      <p className="m-0 text-[0.95rem] leading-relaxed text-muted">부스에서 찍어도 되는지 먼저 물어봐 주세요. 소리도 함께 녹음되니 상대방 동의도 받아 주세요.</p>
      <p className="m-0 text-[0.95rem] leading-relaxed text-muted">휴대폰 카메라로 찍은 영상은 <span className="num">{MEDIA_LIMIT / MB}MB</span>까지 담겨요(보통 화질로 1~3분). 영상은 휴대폰에 먼저 저장하고 <span className="whitespace-nowrap">Wi-Fi</span>에서 보내요.</p>
      <section className="rounded-[24px] bg-white p-4 card-edge">
        <button onClick={() => setSteps(!steps)} aria-expanded={steps} className="flex min-h-[3rem] w-full items-center justify-between rounded-xl text-left font-bold">
          {MEDIA_LIMIT / MB}MB가 넘는 영상 보내기 <span className="text-navy">{steps ? "접기" : "방법 보기"}</span>
        </button>
        {steps && (
          <div className="mt-2 flex flex-col gap-3">
            <ol className="m-0 list-decimal flex flex-col gap-2 pl-5">
              <li>앨범에서 영상을 고르고 [공유] → [드라이브]를 눌러요.</li>
              <li>폴더는 '99_수동업로드' 안의 본인 폴더를 골라요.</li>
              <li>아래에 어떤 영상인지 한 줄 적어 저장해요.</li>
              <li>올라간 것을 확인하기 전에는 휴대폰에서 지우지 마세요.</li>
            </ol>
            <textarea value={memo} onChange={(e) => setMemo(e.target.value)} rows={2} aria-label="영상 설명" placeholder="영상 설명. 예: 시연 5분, 부스 정면" className={field} />
            {error && (
              <p className="m-0 font-bold text-alert" role="alert">
                {error}
              </p>
            )}
            <Button onClick={() => void saveNote()} disabled={busy} className="w-full">
              {busy ? "저장하는 중…" : "영상 설명 저장하기"}
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
