import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  };
  return { calls: [] as { action: string; data: Record<string, any> }[], mobile: false, during: undefined as undefined | ((action: string, data: Record<string, any>) => unknown) };
});
vi.mock("../app/lib/relay", () => ({
  RelayError: class extends Error {},
  call: async (action: string, data: Record<string, unknown>) => {
    sent.calls.push({ action, data });
    await sent.during?.(action, data);
    return { ok: true };
  },
}));
vi.mock("../app/components/ui", () => ({ toast: () => undefined, clearToast: () => undefined }));
vi.mock("../app/lib/files", async (orig) => ({ ...(await orig<typeof import("../app/lib/files")>()), onMobileData: () => sent.mobile, waitsForWifi: (n: number) => sent.mobile && n > 1.5 * 1024 * 1024, thumbnail: async () => undefined }));

import { fits, undoSaved, keepDraft, openSheet, quickSave, readDraft, captionSaved } from "../app/lib/capture";
import { db } from "../app/lib/db";
import { flush } from "../app/lib/sync";
import { addHead, memoOf, tidyMemo } from "../app/lib/memo";
import { clockText, pickType, recName } from "../app/lib/recorder";
import { hasWords, markAsked, visitToAsk } from "../app/components/VisitEnd";

const file = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });
const metas = () => sent.calls.filter((c) => c.action === "capture.meta").map((c) => c.data.capture);
const settle = async () => {
  await new Promise((r) => setTimeout(r, 30));
  await flush();
};

beforeEach(async () => {
  Object.defineProperty(globalThis.navigator, "onLine", { value: false, configurable: true });
  await db.captures.clear();
  sent.calls.length = 0;
  sent.mobile = false;
  sent.during = undefined;
  await db.outbox.clear();
});
const goOnline = () => Object.defineProperty(globalThis.navigator, "onLine", { value: true, configurable: true });

describe("sending what was recorded", () => {
  it("sends the memo and the voice before the video, whatever was first", async () => {
    await quickSave("M04", "video", { companyId: "C1" }, { file: file("영상_20초.mp4", "video/mp4", 2_000_000) }, true);
    await quickSave("M04", "audio", { companyId: "C1" }, { file: file("음성_5초.m4a", "audio/mp4", 1000) }, true);
    await quickSave("M04", "memo", { companyId: "C1" }, { memo: "x" }, true);
    goOnline();
    await settle();
    expect(metas().map((m) => m.kind)).toEqual(["audio", "memo", "video"]);
    expect((await db.captures.toArray()).every((c) => c.state === "sent")).toBe(true);
  });

  it("on mobile data sends a video's words at once and the file itself on Wi-Fi", async () => {
    sent.mobile = true;
    await quickSave("M04", "video", { companyId: "C1" }, { file: file("영상_20초.mp4", "video/mp4", 2_000_000), memo: "시연" }, true);
    goOnline();
    await settle();
    expect(sent.calls.map((c) => c.action)).toEqual(["capture.meta"]);
    expect(metas()[0]).toMatchObject({ kind: "video", size: 0, memo: "시연" });
    expect((await db.captures.toArray())[0]).toMatchObject({ state: "sent", originalPending: true });
    sent.mobile = false;
    await flush();
    expect(sent.calls.filter((c) => c.action === "capture.chunk").map((c) => c.data.part)).toEqual(["original"]);
    expect(metas()[1]).toMatchObject({ original: true, bytes: 2_000_000 });
    expect((await db.captures.toArray())[0].originalPending).toBe(false);
  });

  it("writes one caption on every photo of the pick and keeps their company", async () => {
    const a = await quickSave("M04", "photo", { companyId: "C1", companyName: "Test" }, { file: file("a.jpg", "image/jpeg", 10) }, true);
    const b = await quickSave("M04", "photo", { companyId: "C1", companyName: "Test" }, { file: file("b.jpg", "image/jpeg", 10) }, true);
    await captionSaved([a.id, b.id], " 센서 화면 ");
    expect((await db.captures.bulkGet([a.id, b.id])).map((c) => [c?.memo, c?.companyId])).toEqual([["센서 화면", "C1"], ["센서 화면", "C1"]]);
  });

  it("does not lose a caption written while the photo is on its way", async () => {
    const a = await quickSave("M04", "photo", { companyId: "C1" }, { file: file("a.jpg", "image/jpeg", 10) }, true);
    const b = await quickSave("M04", "photo", { companyId: "C1" }, { file: file("b.jpg", "image/jpeg", 10) }, true);
    sent.during = async (action, data) => {
      if (action === "capture.chunk" && data.id === a.id) await captionSaved([a.id], "파일 전송 중");
      if (action === "capture.meta" && data.capture.id === b.id) await captionSaved([b.id], "마지막 순간");
    };
    goOnline();
    await settle();
    await settle();
    expect(metas().find((m) => m.id === a.id)?.memo).toBe("파일 전송 중");
    expect(sent.calls.filter((c) => c.action === "capture.update").map((c) => [c.data.id, c.data.memo])).toEqual([[b.id, "마지막 순간"]]);
  });

  it("takes a record back everywhere, and never sends one taken back before it left", async () => {
    const a = await quickSave("M04", "photo", { companyId: "C1" }, { file: file("a.jpg", "image/jpeg", 10) }, true);
    await undoSaved([a.id]);
    goOnline();
    await settle();
    expect(sent.calls).toEqual([]);
    const b = await quickSave("M04", "memo", { companyId: "C1" }, { memo: "x" }, true);
    await settle();
    await undoSaved([b.id]);
    await settle();
    expect(sent.calls.at(-1)).toMatchObject({ action: "capture.update", data: { id: b.id, deleted: true } });
  });

  it("goes on with the next original when one is refused", async () => {
    sent.mobile = true;
    for (const n of ["a", "b"]) await quickSave("M04", "video", { companyId: "C1" }, { file: file(n + ".mp4", "video/mp4", 2_000_000) }, true);
    goOnline();
    await settle();
    sent.mobile = false;
    sent.during = (action, data) => {
      if (action === "capture.chunk" && data.id.endsWith((globalThis as any).firstId)) throw new Error("bad_size");
    };
    const list = await db.captures.orderBy("createdAt").toArray();
    (globalThis as any).firstId = list[0].id;
    await flush();
    expect((await db.captures.bulkGet(list.map((c) => c.id))).map((c) => c?.originalPending)).toEqual([true, false]);
  });

  it("turns away only files the relay cannot take", () => {
    expect(fits("video", 201 * 1024 * 1024)).toBe(false);
    expect(fits("doc", 21 * 1024 * 1024)).toBe(false);
    expect(fits("video", 199 * 1024 * 1024)).toBe(true);
    expect(fits("photo", 21 * 1024 * 1024)).toBe(true);
  });
});

describe("memo", () => {
  it("adds a heading on its own line, once, and drops headings left empty", () => {
    const one = addHead("첫 줄", "가격·조건");
    expect(one).toBe("첫 줄\n가격·조건: ");
    expect(addHead(one, "가격·조건")).toBe(one);
    expect(tidyMemo(`${addHead("", "핵심 기술")}\n후속 연락: 자료 요청`)).toBe("후속 연락: 자료 요청");
    expect(tidyMemo("핵심 기술: ")).toBe("");
  });
  it("keeps a draft per booth until it is saved", () => {
    keepDraft({ scheduleId: "S1", companyId: "C1" }, "쓰던 글");
    expect(readDraft({ scheduleId: "S1", companyId: "C1" })).toBe("쓰던 글");
    expect(readDraft({ companyId: "C1" })).toBe("쓰던 글"); // the same booth opened from "기록"
    expect(readDraft({ scheduleId: "S1", companyId: "C2" })).toBe("");
    openSheet("memo", { scheduleId: "S1", companyId: "C1" });
    keepDraft({ scheduleId: "S1", companyId: "C1" }, " ");
    expect(readDraft({ scheduleId: "S1", companyId: "C1" })).toBe("");
  });
  it("shows a visit's note as a memo, not the directions of a move", () => {
    expect(memoOf({ kind: "방문", note: " 시간 변경 " })).toBe("시간 변경");
    expect(memoOf({ kind: "이동", note: "셔틀" })).toBeUndefined();
    expect(memoOf({ kind: "방문", note: "" })).toBeUndefined();
  });
});

describe("recorder", () => {
  it("names a recording by its length and type", () => {
    expect(recName("audio", 65, "audio/mp4")).toBe("음성_1분05초.m4a");
    expect(recName("audio", 0.2, "audio/webm")).toBe("음성_1초.webm");
    expect(recName("video", 24.4, "video/mp4")).toBe("영상_24초.mp4");
    expect(clockText(65.9)).toBe("1:05");
  });
  it("prefers MP4 and falls back to what the browser has", () => {
    expect(pickType("audio", () => true)).toMatch(/^audio\/mp4/);
    expect(pickType("video", (t) => t.includes("webm"))).toMatch(/^video\/webm/);
    expect(pickType("audio", () => false)).toBe("");
  });
});

describe("the end of a visit", () => {
  it("asks each phone once for the files of the team's latest finished booth, for two hours", () => {
    const H = 3600_000, now = 10 * H, left: Record<string, number | undefined> = { S1: 8.5 * H, S2: 9.5 * H, S3: undefined, T1: 9.9 * H };
    const items = [{ id: "S1", kind: "방문" }, { id: "S2", kind: "방문" }, { id: "S3", kind: "방문" }, { id: "T1", kind: "투어" }];
    const arrival = (id: string) => (id in left ? { left: left[id] } : undefined);
    expect(visitToAsk(items, arrival, now)?.id).toBe("S2");
    expect(visitToAsk(items, arrival, now + 2 * H)).toBeUndefined();
    markAsked("S2", left.S2);
    expect(visitToAsk(items, arrival, now)?.id).toBe("S1"); // two booths in a row: the older one is not forgotten
    markAsked("S1", left.S1);
    expect(visitToAsk(items, arrival, now)).toBeUndefined();
    left.S2 = 9.8 * H; // the end was taken back and pressed again later
    expect(visitToAsk(items, arrival, now)?.id).toBe("S2");
  });
  it("asks for a line only when the booth has nothing in words", () => {
    expect(hasWords([])).toBe(false);
    expect(hasWords([{ kind: "photo" }, { kind: "card" }])).toBe(false);
    expect(hasWords([{ kind: "photo", memo: "시연 화면" }])).toBe(true);
    expect(hasWords([{ kind: "audio" }])).toBe(true);
    expect(hasWords([{ kind: "photo" }])).toBe(false);
  });
});
