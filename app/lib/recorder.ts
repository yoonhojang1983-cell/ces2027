// Recording inside the app: a voice memo or a short video, small enough to send by itself.
// The phone's own camera app makes files of 100 MB a minute, which the relay cannot take.
import { MB } from "./files";

export type RecKind = "audio" | "video";
export const REC_LIMIT: Record<RecKind, number> = { audio: 10 * 60, video: 60 }; // seconds
const MAX_BYTES = 18 * MB; // under the 20 MB one file may have, whatever bit rate the phone really uses

const TYPES: Record<RecKind, string[]> = {
  // MP4 first: it plays on every phone and PC. WebM where a browser has no MP4.
  audio: ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"],
  video: ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp8,opus", "video/webm"],
};
export const pickType = (kind: RecKind, ok: (t: string) => boolean) => TYPES[kind].find(ok) ?? "";

export const canRecord = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

/** "음성_1분05초.m4a": the length is in the name, so every list and folder shows it. */
export function recName(kind: RecKind, seconds: number, mime: string) {
  const s = Math.max(1, Math.round(seconds));
  const long = s >= 60 ? `${Math.floor(s / 60)}분${String(s % 60).padStart(2, "0")}초` : `${s}초`;
  const ext = mime.includes("mp4") ? (kind === "audio" ? "m4a" : "mp4") : mime.includes("ogg") ? "ogg" : "webm";
  return `${kind === "audio" ? "음성" : "영상"}_${long}.${ext}`;
}

export const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, "0")}`;

export interface Recording {
  stream: MediaStream;
  /** Ends it; the file arrives through onDone. */
  stop: () => void;
  /** Lets go of the microphone and camera without a file. */
  drop: () => void;
  level: () => number; // 0–1, how loud it is now
}

export async function openStream(kind: RecKind): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia(
    kind === "audio"
      ? { audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } }
      : { audio: true, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } },
  );
}

export type RecEnd = "user" | "phone"; // ended by the member (or the time limit), or by the phone

/** Starts at once. onDone is called exactly once, also when the phone itself ends the recording (a call,
 *  another app, the size limit): what was recorded until then is never thrown away. */
export function startRecording(kind: RecKind, stream: MediaStream, onDone: (file: File | null, end: RecEnd) => void): Recording {
  const type = pickType(kind, (t) => MediaRecorder.isTypeSupported(t));
  const rate = { audioBitsPerSecond: 64_000, ...(kind === "video" ? { videoBitsPerSecond: 2_000_000 } : {}) };
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), ...rate });
  } catch {
    rec = new MediaRecorder(stream); // said to be supported but refused: whatever this browser records by default
  }
  const parts: Blob[] = [];
  let bytes = 0;
  let dropped = false;
  let done = false;
  let end: RecEnd = "user";
  const t0 = performance.now();
  let ended = 0;

  let ctx: AudioContext | undefined;
  let meter: AnalyserNode | undefined;
  let buf: Uint8Array<ArrayBuffer> | undefined;

  const stop = () => {
    ended ||= performance.now();
    if (rec.state !== "inactive") rec.stop();
  };
  const byPhone = () => {
    if (!ended) end = "phone";
    stop();
  };
  const hidden = () => document.visibilityState === "hidden" && byPhone();
  const finish = () => {
    if (done) return;
    done = true;
    ended ||= performance.now();
    document.removeEventListener("visibilitychange", hidden);
    stream.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => undefined);
    if (dropped) return;
    const mime = (rec.mimeType || type || `${kind}/webm`).split(";")[0];
    onDone(bytes ? new File(parts, recName(kind, (ended - t0) / 1000, mime), { type: mime }) : null, end);
  };
  rec.ondataavailable = (e) => {
    if (!e.data.size) return;
    parts.push(e.data);
    bytes += e.data.size;
    if (bytes > MAX_BYTES) stop();
  };
  rec.onstop = finish;
  rec.onerror = () => (rec.state === "inactive" ? ((end = "phone"), finish()) : byPhone());
  stream.getTracks().forEach((t) => t.addEventListener("ended", byPhone));
  rec.start(1000); // throws before anything else is set up when the phone refuses
  document.addEventListener("visibilitychange", hidden);
  try {
    ctx = new AudioContext();
    void ctx.resume().catch(() => undefined);
    meter = ctx.createAnalyser();
    meter.fftSize = 512;
    buf = new Uint8Array(meter.fftSize);
    ctx.createMediaStreamSource(stream).connect(meter);
  } catch {
    meter = undefined; // no level display; the recording itself does not need it
  }

  return {
    stream,
    stop,
    drop: () => {
      dropped = true;
      if (rec.state === "inactive") finish();
      else stop();
    },
    level: () => {
      if (!meter || !buf || ctx?.state !== "running") return -1; // a meter that sleeps must not say "no sound"
      meter.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      return Math.min(1, peak / 90);
    },
  };
}
