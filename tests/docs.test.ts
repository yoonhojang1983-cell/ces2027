import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TripDoc } from "../app/lib/types";

const call = vi.hoisted(() => vi.fn());
vi.mock("../app/lib/relay", () => ({ call }));
import { db } from "../app/lib/db";
import { docDate, docWhole, keptDocs, readDoc, syncDocs } from "../app/lib/docs";

const doc = (id: string, v: string, pages = 2): TripDoc => ({ id, title: id, date: "2027-01-02", pages, size: 1000, v, sections: [], file: { name: id + ".pdf", type: "pdf", size: 1 } });
const page = { w: 10, h: 14, src: "data:image/webp;base64,AA" };
const answer = (v: string, n = 2) => ({ doc: { pages: Array(n).fill(page) }, v });
const run = async (list: TripDoc[], gone = () => false) => {
  const said: string[] = [];
  await syncDocs(list, (id, s) => said.push(`${id}:${s}`), gone);
  return said;
};

describe("trip documents on the device", () => {
  beforeEach(async () => {
    await db.kv.clear();
    call.mockReset();
  });

  it("fetches each document once per version and reads it back without the relay", async () => {
    call.mockImplementation(async (_a, { id }) => answer(id === "a" ? "1" : "2"));
    expect(await run([doc("a", "1"), doc("b", "2")])).toEqual(["a:busy", "a:null", "b:busy", "b:null"]);
    await run([doc("a", "1"), doc("b", "2")]);
    expect(call).toHaveBeenCalledTimes(2);
    expect((await readDoc("a"))?.pages).toHaveLength(2);
    expect(Object.keys(await keptDocs())).toEqual(["a", "b"]);
  });

  it("keeps the earlier copy, with its own description, until the new one is whole", async () => {
    call.mockResolvedValueOnce(answer("1"));
    await run([doc("a", "1")]);
    for (const bad of [answer("1", 3), answer("2", 2)]) {
      call.mockResolvedValueOnce(bad); // not there yet, then cut short
      expect(await run([doc("a", "2", 3)])).toEqual(["a:busy", "a:failed"]);
      expect((await keptDocs()).a.v).toBe("1");
      expect((await readDoc("a"))?.doc.pages).toBe(2);
    }
    call.mockResolvedValueOnce(answer("2", 3));
    await run([doc("a", "2", 3)]);
    expect((await readDoc("a"))?.doc.v).toBe("2");
  });

  it("goes on with the next document when one fails, and drops one taken off the list", async () => {
    call.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(answer("1"));
    expect(await run([doc("a", "1"), doc("b", "1")])).toEqual(["a:busy", "a:failed", "b:busy", "b:null"]);
    await run([]);
    expect(await keptDocs()).toEqual({});
    expect(await readDoc("b")).toBeNull();
  });

  it("left and opened again during a download: finishes it, never starts it twice", async () => {
    let stop = false;
    let arrive = () => {};
    call.mockImplementationOnce(() => new Promise((y) => (arrive = () => y(answer("1"))))).mockResolvedValue(answer("1"));
    const first = run([doc("a", "1"), doc("b", "1")], () => stop);
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    stop = true;
    const second = run([doc("a", "1"), doc("b", "1")]);
    arrive();
    expect(await first).toEqual(["a:busy", "a:null"]);
    expect(await second).toEqual(["a:null", "b:busy", "b:null"]);
    expect(call.mock.calls.map((c) => c[1].id)).toEqual(["a", "b"]);
  });

  it("checks the pages and writes dates the Korean way", () => {
    expect(docWhole(doc("a", "1"), [page, { ...page, src: "http://x" }])).toBe(false);
    expect(docDate("2027-01-02")).toBe("2027. 1. 2.");
  });
});
