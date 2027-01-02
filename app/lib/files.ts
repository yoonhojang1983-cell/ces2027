export async function sha256(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function loadImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
    } catch {
      /* fall through */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** JPEG copy whose longer side is at most `max` px. */
export async function resizeImage(blob: Blob, max: number, quality = 0.85): Promise<Blob> {
  const img = await loadImage(blob);
  const w = img.width;
  const h = img.height;
  const k = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  if ("close" in img) img.close(); // many pictures in a row: give the memory back at once
  return await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("resize"))), "image/jpeg", quality));
}

const asDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

/** Largest preview the relay keeps (one sheet cell); the evening briefing shows it to both teams. */
export const THUMB_MAX = 45000;

/** Small preview of a photo, or a frame of a video, for lists and the evening briefing. */
export async function thumbnail(blob: Blob): Promise<string | undefined> {
  try {
    if (blob.type.startsWith("video/")) return await videoFrame(blob);
    if (!blob.type.startsWith("image/")) return undefined;
    const a = await asDataUrl(await resizeImage(blob, 360, 0.7));
    return a.length <= THUMB_MAX ? a : await asDataUrl(await resizeImage(blob, 240, 0.6));
  } catch {
    return undefined;
  }
}

/** A frame about one second in, 360 px; gives up after a few seconds (some phones cannot decode every video). */
async function videoFrame(blob: Blob): Promise<string | undefined> {
  const url = URL.createObjectURL(blob);
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  try {
    return await new Promise<string | undefined>((res) => {
      const stop = window.setTimeout(() => res(undefined), 6000);
      v.onloadedmetadata = () => {
        v.currentTime = Math.min(1, (v.duration || 2) / 3);
      };
      v.onseeked = () => {
        window.clearTimeout(stop);
        const k = Math.min(1, 360 / Math.max(v.videoWidth, v.videoHeight, 1));
        const c = document.createElement("canvas");
        c.width = Math.round(v.videoWidth * k);
        c.height = Math.round(v.videoHeight * k);
        if (!c.width || !c.height) return res(undefined);
        c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
        const a = c.toDataURL("image/jpeg", 0.7);
        res(a.length <= THUMB_MAX ? a : c.toDataURL("image/jpeg", 0.5));
      };
      v.onerror = () => {
        window.clearTimeout(stop);
        res(undefined);
      };
      v.src = url;
    });
  } finally {
    v.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Mobile data vs Wi-Fi, where the browser tells us (Android Chrome does). */
export function onMobileData() {
  const c = (navigator as unknown as { connection?: { type?: string; saveData?: boolean } }).connection;
  return c?.type === "cellular" || c?.saveData === true;
}

export const MB = 1024 * 1024;
export const DOC_LIMIT = 20 * MB;
/** A video or a recording made with the phone's own app: about 1.5 to 3 minutes of full-HD video, hours of voice. */
export const MEDIA_LIMIT = 200 * MB;

/** iPhone and iPad (an iPad calls itself a Mac). */
export const isIOS = (ua = navigator.userAgent, touch = navigator.maxTouchPoints || 0) => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);

// An iPhone never tells a web app whether it is on Wi-Fi, so its member says so once; that holds for two hours.
// Kept outside the page: a locked iPhone may restart the app in the middle of a long upload.
export const sayWifi = () => localStorage.setItem("wifiUntil", String(Date.now() + 2 * 3600_000));
export const wifiSaid = () => Date.now() < Number(localStorage.getItem("wifiUntil") || 0);

/** Should a video or recording of this size wait for Wi-Fi? */
export const waitsForWifi = (size: number) => (onMobileData() ? size > 1.5 * MB : isIOS() && !wifiSaid() && size > 10 * MB);

/** What a picked file is. Recorders differ in the type they give (iPhone: "audio/x-m4a", some phones: none), so the name counts first. */
export function kindOfFile(f: { name: string; type: string }): "photo" | "video" | "audio" | "doc" {
  if (/\.(m4a|mp3|wav|aac|amr|3ga|ogg|oga|opus|flac|caf|wma)$/i.test(f.name) || f.type.startsWith("audio/")) return "audio";
  if (/\.(mp4|mov|m4v|3gp|webm|mkv|avi)$/i.test(f.name) || f.type.startsWith("video/")) return "video";
  if (/\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name) || f.type.startsWith("image/")) return "photo";
  return "doc";
}
