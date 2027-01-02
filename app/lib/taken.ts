// When a file from the phone's own camera or recorder was made: the time written inside the file
// (EXIF of a JPEG, the movie header of MP4, MOV and M4A), else the file's own date.
const text = (v: DataView, at: number, n: number) => {
  let s = "";
  for (let i = 0; i < n && at + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(at + i));
  return s;
};

/** "2027:01:07 10:32:05" in the phone's own time zone, unless the picture names its zone ("-08:00"). */
export function exifTime(buf: ArrayBuffer): number | undefined {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return undefined;
  let p = 2;
  while (p + 10 < v.byteLength && v.getUint8(p) === 0xff) {
    const size = v.getUint16(p + 2);
    if (v.getUint8(p + 1) === 0xe1 && text(v, p + 4, 4) === "Exif") return tiffTime(v, p + 10);
    if (v.getUint8(p + 1) === 0xda) return undefined; // the picture itself starts
    p += 2 + size;
  }
  return undefined;
}

function tiffTime(v: DataView, base: number): number | undefined {
  const le = text(v, base, 2) === "II";
  const u16 = (at: number) => v.getUint16(base + at, le);
  const u32 = (at: number) => v.getUint32(base + at, le);
  const find = (dir: number, tag: number) => {
    const n = u16(dir);
    for (let i = 0; i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12;
    return undefined;
  };
  const str = (e: number | undefined) => (e === undefined ? "" : text(v, base + (u32(e + 4) > 4 ? u32(e + 8) : e + 8), u32(e + 4)).replace(/\0.*$/s, ""));
  const first = u32(4);
  const sub = find(first, 0x8769);
  const exif = sub === undefined ? undefined : u32(sub + 8);
  const when = (exif !== undefined && str(find(exif, 0x9003))) || str(find(first, 0x0132));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(when);
  if (!m) return undefined;
  const zone = exif === undefined ? "" : str(find(exif, 0x9011));
  const t = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${/^[+-]\d{2}:\d{2}$/.test(zone) ? zone : ""}`).getTime();
  return Number.isFinite(t) ? t : undefined;
}

/** The movie header's creation time (UTC seconds since 1904). Only the box heads are read, never the whole film. */
export async function movieTime(file: Blob): Promise<number | undefined> {
  let p = 0;
  for (let i = 0; i < 64 && p + 8 <= file.size; i++) {
    const v = new DataView(await file.slice(p, p + 64).arrayBuffer());
    let size = v.getUint32(0);
    let head = 8;
    if (size === 1 && v.byteLength >= 16) {
      size = v.getUint32(8) * 2 ** 32 + v.getUint32(12);
      head = 16;
    } else if (size === 0) size = file.size - p;
    if (size < head) return undefined;
    if (text(v, 4, 4) === "moov") return headerTime(file, p + head, p + size);
    p += size;
  }
  return undefined;
}

/** mvhd is usually the first box inside moov, but need not be. */
async function headerTime(file: Blob, from: number, end: number): Promise<number | undefined> {
  for (let i = 0; i < 32 && from + 32 <= end; i++) {
    const v = new DataView(await file.slice(from, from + 32).arrayBuffer());
    if (v.byteLength < 32) return undefined;
    if (text(v, 4, 4) === "mvhd") {
      const s = v.getUint8(8) === 1 ? v.getUint32(12) * 2 ** 32 + v.getUint32(16) : v.getUint32(12);
      return s > 2082844800 ? (s - 2082844800) * 1000 : undefined; // 0 or 1904: the phone wrote no time
    }
    if (v.getUint32(0) < 8) return undefined;
    from += v.getUint32(0);
  }
  return undefined;
}

/** When a file was made, and whether that is certain. Only a time written inside it is; the file's own date may be
 *  the day it was copied, and one of the last few minutes is most likely the moment the phone handed it over. */
export async function takenInfo(file: File, now = Date.now(), days = 30): Promise<{ at?: number; sure: boolean }> {
  const ok = (t: number | undefined) => (t && t <= now + 5 * 60_000 && t > now - days * 864e5 ? t : undefined);
  let inside: number | undefined;
  try {
    inside = /\.(jpe?g)$/i.test(file.name) || file.type === "image/jpeg" ? exifTime(await file.slice(0, 256 * 1024).arrayBuffer()) : /^(video|audio)\//.test(file.type) || /\.(mp4|mov|m4a|m4v|3gp|3ga)$/i.test(file.name) ? await movieTime(file) : undefined;
  } catch {
    /* not readable that way */
  }
  const fresh = (t: number) => now - t < 3 * 60_000;
  const a = ok(inside);
  if (a) return { at: a, sure: !fresh(a) };
  const b = ok(file.lastModified);
  return b && !fresh(b) ? { at: b, sure: false } : { sure: false };
}
export const takenAt = async (file: File, now?: number, days?: number) => (await takenInfo(file, now, days)).at;
