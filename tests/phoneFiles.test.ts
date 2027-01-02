import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() };
  return { calls: [] as { action: string; data: any }[], wait: false, during: undefined as undefined | ((a: string, d: any) => unknown) };
});
vi.mock("../app/lib/relay", () => {
  class RelayError extends Error { constructor(public code: string) { super(code); } }
  return { RelayError, call: async (action: string, data: any) => { h.calls.push({ action, data }); await h.during?.(action, data); return { ok: true }; } };
});
vi.mock("../app/components/ui", () => ({ toast: () => undefined, clearToast: () => undefined }));
vi.mock("../app/lib/files", async (orig) => ({ ...(await orig<typeof import("../app/lib/files")>()), waitsForWifi: () => h.wait, thumbnail: async () => undefined, toBase64: async (b: Blob) => String(b.size) }));

import { alreadyKept, captionSaved, fits, kindFor, quickSave, saveGroups, undoSaved } from "../app/lib/capture";
import { db } from "../app/lib/db";
import { isIOS, kindOfFile, MB } from "../app/lib/files";
import { RelayError } from "../app/lib/relay";
import { groupFiles, visitAt } from "../app/lib/sort";
import { flush } from "../app/lib/sync";
import { takenAt, takenInfo } from "../app/lib/taken";
import type { Seed } from "../app/lib/types";

const lv = (d: number, hm: string) => Date.UTC(2027, 0, d, Number(hm.slice(0, 2)) + 8, Number(hm.slice(3)));
const online = (v: boolean) => Object.defineProperty(globalThis.navigator, "onLine", { value: v, configurable: true });
const f = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });

function movie(at: number, brand = "M4A ") {
  const b = new Uint8Array(24 + 16 + 40), v = new DataView(b.buffer), put = (p: number, s: string) => [...s].forEach((c, i) => (b[p + i] = c.charCodeAt(0)));
  v.setUint32(0, 24); put(4, "ftyp" + brand);
  v.setUint32(24, 16); put(28, "mdat");
  v.setUint32(40, 40); put(44, "moov"); v.setUint32(48, 32); put(52, "mvhd"); v.setUint32(60, at / 1000 + 2082844800);
  return b;
}
function jpeg(when: string, zone?: string) {
  const b = new Uint8Array(200), v = new DataView(b.buffer), t = 12, put = (p: number, s: string) => [...s].forEach((c, i) => (b[p + i] = c.charCodeAt(0)));
  v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 190); put(6, "Exif"); put(t, "MM"); v.setUint16(t + 2, 42); v.setUint32(t + 4, 8);
  const e = (p: number, tag: number, type: number, n: number, val: number) => { v.setUint16(t + p, tag); v.setUint16(t + p + 2, type); v.setUint32(t + p + 4, n); v.setUint32(t + p + 8, val); };
  v.setUint16(t + 8, 1); e(10, 0x8769, 4, 1, 30);
  v.setUint16(t + 30, zone ? 2 : 1); e(32, 0x9003, 2, 20, 70); put(t + 70, when);
  if (zone) { e(44, 0x9011, 2, 7, 100); put(t + 100, zone); }
  return b;
}

describe("when a file of the phone's own apps was made", () => {
  const now = lv(7, "20:00");
  it("reads the movie header of a recording and a video, not the day it was copied", async () => {
    for (const [n, t] of [["새로운 녹음.m4a", "audio/x-m4a"], ["IMG_1.MOV", "video/quicktime"], ["a.m4a", ""]])
      expect(await takenAt(new File([movie(lv(7, "10:32"))], n, { type: t, lastModified: now }), now)).toBe(lv(7, "10:32"));
  });
  it("reads a photo's time with its zone, and in the phone's own zone without one", async () => {
    expect(await takenAt(new File([jpeg("2027:01:07 10:32:00", "-08:00")], "a.jpg", { type: "image/jpeg", lastModified: now }), now)).toBe(lv(7, "10:32"));
    expect(await takenAt(new File([jpeg("2027:01:07 10:32:00")], "a.jpg", { type: "image/jpeg", lastModified: now }), now)).toBe(new Date("2027-01-07T10:32:00").getTime());
  });
  it("falls back to the file's date and never believes the future or an old date", async () => {
    expect(await takenAt(new File(["x"], "a.png", { type: "image/png", lastModified: lv(7, "11:00") }), now)).toBe(lv(7, "11:00"));
    expect(await takenAt(new File(["x"], "a.png", { type: "image/png", lastModified: lv(9, "11:00") }), now)).toBeUndefined();
    expect(await takenAt(new File(["x"], "a.png", { type: "image/png", lastModified: 0 }), now)).toBeUndefined();
    expect(await takenAt(new File([new Uint8Array([0xff, 0xd8, 0xff])], "broken.jpg", { lastModified: lv(7, "11:00") }), now)).toBe(lv(7, "11:00"));
  });
  it("finds the movie header behind other boxes, and is sure only of a time from inside the file", async () => {
    const m = movie(lv(7, "10:32")), b = new Uint8Array(m.length + 12), v = new DataView(b.buffer);
    b.set(m.slice(0, 48)); v.setUint32(40, 52); v.setUint32(48, 12); [..."udta"].forEach((c, i) => (b[52 + i] = c.charCodeAt(0))); b.set(m.slice(48), 60);
    expect(await takenInfo(new File([b], "a.mp4", { type: "video/mp4", lastModified: now }), now)).toEqual({ at: lv(7, "10:32"), sure: true });
    expect(await takenInfo(new File(["x"], "a.heic", { type: "image/heic", lastModified: lv(7, "11:00") }), now)).toEqual({ at: lv(7, "11:00"), sure: false });
    // Dated this very moment: the phone made the copy now, so nobody knows when the picture was taken.
    expect(await takenInfo(new File(["x"], "a.heic", { type: "image/heic", lastModified: now - 5000 }), now)).toEqual({ sure: false });
  });
  it("knows a recording by its name when the phone gives no or another type", () => {
    expect([f("a.m4a", "video/mp4"), f("a.M4A", ""), f("a.mov", ""), f("a.HEIC", ""), f("a.pdf", "application/pdf")].map(kindOfFile)).toEqual(["audio", "audio", "video", "photo", "doc"]);
    expect([kindFor("photo", f("a.mp4", "video/mp4")), kindFor("card", f("a.jpg", "image/jpeg"))]).toEqual(["video", "card"]);
    expect([isIOS("iPhone; CPU iPhone OS 18", 5), isIOS("Macintosh", 5), isIOS("Macintosh", 0), isIOS("Android 15", 5)]).toEqual([true, true, false, false]);
  });
});

const item = (id: string, title: string, start: string, kind = "방문", date = "1/7") => ({ id, team: "B", date, start, minutes: 30, kind, title, place: "" });
const seed = { companies: [{ id: "C1", name: "One" }, { id: "C2", name: "Two" }, { id: "C3", name: "Three" }], tourCompanies: [], members: [], schedule: [item("S1", "One", "09:45"), item("S2", "Two", "11:05"), item("S3", "Three", "13:00"), item("S4", "점심", "12:00", "식사")] } as unknown as Seed;
const at = (d: Record<string, [string, string?]>) => (id: string) => (d[id] ? { at: lv(7, d[id][0]), by: "M04", mine: true, left: d[id][1] ? lv(7, d[id][1]!) : undefined } : undefined);

describe("which booth a file belongs to", () => {
  const went = at({ S1: ["09:50", "10:20"], S2: ["11:30"] });
  const who = (hm: string) => { const v = visitAt(lv(7, hm), seed, "B", went); return v && `${v.item.id} ${v.how}`; };
  it("follows the check-ins, a few minutes around them, and the plan only where nobody checked in", () => {
    expect(["09:46", "10:00", "10:24", "10:40", "11:10", "11:27", "12:30", "13:10", "18:00"].map(who)).toEqual(["S1 arrive", "S1 arrive", "S1 arrive", undefined, "S2 plan", "S2 arrive", "S2 arrive", "S2 arrive", undefined]);
    expect(visitAt(lv(7, "13:10"), seed, "B", at({}))).toMatchObject({ item: { id: "S3" }, how: "plan" });
    expect(visitAt(lv(7, "12:10"), seed, "B", at({}))).toBeUndefined();
  });
  it("puts the files of one visit together and splits unknown ones by pauses", () => {
    const g = (hm?: string) => ({ file: f("a.jpg", "image/jpeg"), kind: "photo" as const, at: hm ? lv(7, hm) : undefined });
    const out = groupFiles([g("18:40"), g("10:00"), g(), g("18:00"), g("09:55"), g("18:05"), g()], seed, "B", went);
    expect(out.map((x) => [x.target.companyName, x.files.length])).toEqual([["One", 2], [undefined, 2], [undefined, 1], [undefined, 2]]);
  });
  it("takes the nearer of two booths, keeps unknown places apart around a visit, and marks a time it is not sure of", () => {
    const near = at({ S1: ["09:50", "10:20"], S2: ["10:27", "10:33"] });
    expect(["10:22", "10:25"].map((hm) => visitAt(lv(7, hm), seed, "B", near)?.item.id)).toEqual(["S1", "S2"]);
    const g = (hm: string, sure = true) => ({ file: f("a.jpg", "image/jpeg"), kind: "photo" as const, at: lv(7, hm), sure });
    const out = groupFiles([g("13:42"), g("13:52", false), g("14:02")], seed, "B", at({ S3: ["13:50", "13:54"] }));
    expect(out.find((x) => x.target.companyName === "Three")?.how).toBe("date");
    expect(out.filter((x) => !x.target.companyName).length).toBe(2);
  });
  it("keeps a visit whose end was pressed after midnight", () => {
    const late = (id: string) => (id === "S3" ? { at: lv(7, "20:00"), by: "M04", mine: true, left: lv(8, "00:10") } : undefined);
    expect(visitAt(lv(7, "21:00"), seed, "B", late)).toMatchObject({ item: { id: "S3" }, how: "arrive" });
  });
});

describe("keeping and sending them", () => {
  beforeEach(async () => { online(false); h.calls.length = 0; h.wait = false; h.during = undefined; await db.captures.clear(); await db.outbox.clear(); await db.kv.clear(); });
  it("files a record under the day and time it was made, and knows it when it is picked again", async () => {
    vi.useFakeTimers({ now: lv(8, "08:00"), toFake: ["Date"] });
    const a = f("a.jpg", "image/jpeg", 20);
    await saveGroups("M04", [{ key: "S1", how: "arrive", target: { companyId: "C1", companyName: "One", scheduleId: "S1" }, files: [{ file: a, kind: "photo", at: lv(7, "10:00") }] }]);
    const [c] = await db.captures.toArray();
    expect(c).toMatchObject({ createdAt: lv(7, "10:00"), scheduleId: "S1", companyId: "C1" });
    expect(c.id.slice(0, 4)).toBe("0107");
    expect([...(await alreadyKept([a, f("b.jpg", "image/jpeg", 20)]))]).toEqual([a]);
    const other = new File([new Uint8Array(20).fill(7)], "a.jpg", { type: "image/jpeg" }); // same name and size, another picture
    expect((await alreadyKept([other])).size).toBe(0);
    expect([(await alreadyKept([a], { companyId: "C1" })).size, (await alreadyKept([a], { companyId: "C2" })).size]).toEqual([1, 0]);
    // A picture from before the trip, picked during it, is not hidden as a rehearsal.
    const old = await quickSave("M04", "photo", {}, { file: f("o.jpg", "image/jpeg"), at: lv(3, "10:00") }, true);
    expect(old.createdAt).toBe(lv(8, "08:00"));
    vi.useRealTimers();
  });
  it("sends a long video after its words, goes on where it stopped and lets new records pass", async () => {
    const c = await quickSave("M04", "video", { companyId: "C1" }, { file: f("IMG_1.MOV", "video/quicktime", 22 * MB) }, true);
    let stop = true;
    h.during = async (a, d) => {
      if (a === "capture.chunk" && d.index === 3 && stop) throw new RelayError("offline");
      if (a === "capture.chunk" && d.index === 5) { h.during = undefined; await quickSave("M04", "memo", {}, { memo: "새 메모" }, true); void flush(); }
    };
    online(true);
    await flush();
    await vi.waitFor(async () => expect(h.calls.filter((x) => x.action === "capture.chunk").map((x) => x.data.index)).toEqual([0, 1, 2, 3]));
    expect(h.calls[0]).toMatchObject({ action: "capture.meta", data: { capture: { id: c.id, size: 0 } } });
    stop = false;
    await flush();
    await vi.waitFor(async () => expect((await db.captures.get(c.id))?.originalPending).toBe(false));
    const order = h.calls.slice(5).map((x) => (x.action === "capture.chunk" ? x.data.index : x.data.capture.kind));
    expect(order).toEqual([3, 4, 5, "memo", 6, 7, "video"]);
  });
  it("keeps a large file on the phone until Wi-Fi, and starts again only after a second miss", async () => {
    h.wait = true;
    const c = await quickSave("M04", "audio", { companyId: "C1" }, { file: f("회의.m4a", "audio/x-m4a", 7 * MB) }, true);
    online(true);
    await flush();
    await vi.waitFor(async () => expect((await db.captures.get(c.id))?.state).toBe("sent"));
    expect(h.calls.map((x) => x.action)).toEqual(["capture.meta"]);
    h.wait = false;
    h.during = (a, d) => { if (a === "capture.meta" && d.capture.original) throw new RelayError("missing_parts"); };
    const tries: number[] = [];
    for (let i = 0; i < 3; i++) { const n = h.calls.length; await flush(); tries.push(h.calls.slice(n).filter((x) => x.action === "capture.chunk").length); }
    expect(tries).toEqual([3, 0, 3]);
  });
  it("sends a large photo as a later original, and turns away a card too large to join", async () => {
    await quickSave("M04", "photo", { companyId: "C1" }, { file: f("pano.jpg", "image/jpeg", 21 * MB) }, true);
    online(true);
    await flush();
    await vi.waitFor(async () => expect((await db.captures.toArray())[0].originalPending).toBe(false));
    expect(h.calls[0]).toMatchObject({ action: "capture.meta", data: { capture: { size: 0 } } });
    expect(h.calls.filter((x) => x.action === "capture.chunk").every((x) => x.data.part === "original")).toBe(true);
    expect((await db.captures.toArray())[0].blob?.size).toBe(21 * MB); // the phone keeps its copy
    expect([fits("card", 21 * MB), fits("photo", 21 * MB)]).toEqual([false, true]);
  });
  it("sends the words again after a lost answer, in the order they were changed", async () => {
    const c = await quickSave("M04", "memo", { companyId: "C1" }, { memo: "A" }, true);
    h.during = (a) => { if (a === "capture.meta") throw new RelayError("timeout"); };
    online(true);
    await flush();
    online(false);
    await captionSaved([c.id], "B");
    h.during = undefined; h.calls.length = 0;
    online(true);
    await flush();
    await vi.waitFor(async () => expect(await db.outbox.count()).toBe(0));
    expect(h.calls.filter((x) => x.action === "capture.update").at(-1)?.data).toMatchObject({ id: c.id, memo: "B" });
  });
  it("takes back a record whose answer was lost, and forgets it when the relay never had it", async () => {
    for (const had of [true, false]) {
      h.during = (a) => { if (a === "capture.meta") throw new RelayError("timeout"); };
      online(false);
      const c = await quickSave("M04", "memo", {}, { memo: "x" }, true);
      online(true);
      await flush();
      await vi.waitFor(async () => expect((await db.captures.get(c.id))?.state).toBe("failed"));
      h.during = (a) => { if (a === "capture.update" && !had) throw new RelayError("not_found"); };
      h.calls.length = 0;
      await undoSaved([c.id]);
      await flush();
      await vi.waitFor(async () => expect(await db.outbox.count()).toBe(0));
      expect(h.calls.map((x) => [x.action, x.data.deleted])).toEqual([["capture.update", true]]);
    }
  });
});
