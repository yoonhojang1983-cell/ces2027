// Permission rules of the relay core (design 15, test 18 "접근 차단"). Runs on the admin PC only:
// it needs ../gas/core.js and ../private/seed.json, which are not in the public repository.
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { existsSync } from "node:fs";
// @ts-expect-error plain JS module
import { loadCore, loadCoreModule, memoryStore } from "../scripts/dev-relay.mjs";

const root = process.cwd();
const seedPath = join(root, "..", "private", "seed.json");
const has = existsSync(seedPath) && existsSync(join(root, "..", "gas", "core.js"));
const IN_TRIP = Date.UTC(2027, 0, 7, 18);
const VEGAS = { lat: 36.13, lng: -115.15, since: 1 };
let k = 0;
const key = () => "k" + ++k;

function setup(now = IN_TRIP) {
  const store = memoryStore(seedPath);
  const relay = loadCore(root)(store, { dev: true, now: () => now, verifyIdToken: (t: string) => (t === "good-M04" ? { email: "m04@example.com" } : null) });
  const login = (id: string) => relay.handle({ action: "login", devMember: id }).token as string;
  const as = (token: string) => (action: string, data: Record<string, unknown> = {}) => relay.handle({ action, token, ...data });
  return { relay, store, login, as };
}

describe.skipIf(!has)("relay core", () => {
  it("rejects requests without a valid session", () => {
    const { relay } = setup();
    expect(relay.handle({ action: "seed" })).toEqual({ ok: false, error: "auth" });
    expect(relay.handle({ action: "seed", token: "forged" })).toEqual({ ok: false, error: "auth" });
  });

  it("gives company photos only to a signed-in member", () => {
    const { relay, login, as } = setup();
    expect(relay.handle({ action: "photos" })).toEqual({ ok: false, error: "auth" });
    const r = as(login("M04"))("photos");
    expect(r.ok).toBe(true);
    expect(typeof r.photos).toBe("object");
  });

  it("gives the official campus maps only to a signed-in member", () => {
    const { relay, login, as } = setup();
    expect(relay.handle({ action: "maps" })).toEqual({ ok: false, error: "auth" });
    const r = as(login("M04"))("maps");
    expect(r.ok).toBe(true);
    expect(Array.isArray(r.maps)).toBe(true);
    // The fingerprint the phone compares with the seed's: same file, same value.
    const seed = as(login("M04"))("seed").seed as { mapsV?: string; photosV?: string };
    if (seed.mapsV) expect(r.v).toBe(seed.mapsV);
    const p = as(login("M04"))("photos");
    if (seed.photosV) expect(p.v).toBe(seed.photosV);
  });

  it("rejects a Google account that is not registered", () => {
    const { relay } = setup();
    expect(relay.handle({ action: "login", idToken: "bad" }).error).toBe("bad_token");
    expect(relay.handle({ action: "login", idToken: "good-M04" }).error).toBe("not_member"); // no email registered in the seed
  });

  it("ends the session on logout", () => {
    const { login, as } = setup();
    const t = login("M04");
    expect(as(t)("logout").ok).toBe(true);
    expect(as(t)("seed").error).toBe("auth");
  });

  it("shows locations only between consenting members", () => {
    const { login, as } = setup();
    const a = as(login("M01"));
    const b = as(login("M04"));
    const c = as(login("M05"));
    expect(a("location.set", VEGAS).ok).toBe(true);
    expect(b("location.set", { ...VEGAS, lat: 36.14 }).ok).toBe(true);
    expect(b("news").locations.map((l: { id: string }) => l.id)).toEqual(["M01"]);
    expect(c("news").locations).toEqual([]); // not sharing: sees nobody
    expect(b("location.off", { at: 100 }).ok).toBe(true);
    expect(a("news").locations).toEqual([]); // switched off: disappears for others
    expect(b("news").locations).toEqual([]);
  });

  it("does not let a late position switch sharing back on", () => {
    const { login, as } = setup();
    const b = as(login("M04"));
    b("location.set", { ...VEGAS, since: 50 });
    b("location.off", { at: 100 });
    expect(b("location.set", { ...VEGAS, since: 50 }).error).toBe("off"); // sent before the switch-off
    expect(b("location.set", { ...VEGAS, since: 150 }).ok).toBe(true); // switched on again later
  });

  it("stops location sharing outside the US and outside trip dates", () => {
    const s = setup();
    const a = s.as(s.login("M01"));
    expect(a("location.set", { lat: 37.56, lng: 126.97, since: 1 }).error).toBe("outside");
    const before = setup(Date.UTC(2026, 11, 30));
    expect(before.as(before.login("M01"))("location.set", VEGAS).error).toBe("outside");
    const after = setup(Date.UTC(2027, 0, 10, 9)); // 1/10 01:00 Las Vegas
    expect(after.as(after.login("M01"))("location.set", VEGAS).error).toBe("outside");
  });

  it("shares schedule changes within the team that made them", () => {
    const { login, as } = setup();
    const a1 = as(login("M01"));
    const a2 = as(login("M02"));
    const b = as(login("M04"));
    const edit = { schedule: "S028", date: "1/7", start: "09:15", minutes: 45, kind: "필수", title: "K-water관 전원 방문", place: "Venetian Hall G 62939", note: "조 메모" };
    expect(a2("plan.edit", { ...edit, id: "e1", key: key() }).ok).toBe(true);
    expect(a1("news").edits.map((e: { schedule: string; start: string; by: string }) => [e.schedule, e.start, e.by])).toEqual([["S028", "09:15", "M02"]]);
    expect(b("news").edits).toEqual([]); // the other team keeps its own schedule
    // … and can look at this one, but never reads its memos.
    expect(b("news").otherEdits).toMatchObject([{ schedule: "S028", scope: "A", start: "09:15", by: "M02" }]);
    expect(JSON.stringify(b("news"))).not.toContain("조 메모");
    expect(a1("news").otherEdits).toEqual([]);
    expect(a2("plan.edit", { ...edit, start: "25:00", id: "e2", key: key() }).error).toBe("bad_request");
    expect(a2("plan.edit", { ...edit, kind: "파티", id: "e3", key: key() }).error).toBe("bad_request");
    expect(a2("plan.edit", { schedule: "S028", reset: true, id: "e4", key: key() }).ok).toBe(true);
    expect(a2("plan.edit", { ...edit, id: "e5" }).error).toBe("bad_request"); // a write needs its resend key
    expect(a2("plan.edit", { ...edit, schedule: "S013", id: "e6", key: key() }).error).toBe("forbidden"); // a B team item
    expect(a2("plan.edit", { ...edit, id: "e1", key: key() }).duplicate).toBe(true); // same change again
  });

  it("keeps the building a member checked in at, for the other team's map", () => {
    const { login, as } = setup();
    const a2 = as(login("M02"));
    const b = as(login("M04"));
    expect(a2("checkin", { schedule: "X1abc", kind: "arrive", at: IN_TRIP, title: "현장 추가 방문", place: "LVCC West 4200", key: key() }).ok).toBe(true);
    expect(b("news").checkins).toContainEqual(expect.objectContaining({ member: "M02", schedule: "X1abc", arrive: IN_TRIP, place: "LVCC West 4200" }));
  });

  it("lets only lead, collector and admin post notices; scope limits who sees them", () => {
    const { login, as } = setup();
    const lead = as(login("M01"));
    const member = as(login("M05"));
    const a3 = as(login("M03"));
    expect(member("notice.send", { id: "n0", scope: "all", body: "x", key: key() }).error).toBe("forbidden");
    expect(lead("notice.send", { id: "n1", scope: "B", body: "B조만", key: key() }).ok).toBe(true);
    expect(member("news").notices.map((n: { id: string }) => n.id)).toEqual(["n1"]);
    expect(a3("news").notices).toEqual([]); // A team does not see a B notice
    expect(a3("notice.ack", { id: "n1", key: key() }).error).toBe("not_found");
  });

  it("shows who confirmed a notice only to leaders and the sender", () => {
    const { login, as } = setup();
    const lead = as(login("M01"));
    const m4 = as(login("M04"));
    lead("notice.send", { id: "n2", scope: "all", body: "집결 변경", key: key() });
    m4("notice.ack", { id: "n2", key: key() });
    expect(lead("news").notices[0].readers).toEqual(["M04"]);
    expect(m4("news").notices[0].readers).toBeUndefined();
    expect(m4("news").notices[0].acked).toBe(true);
  });

  it("treats a repeated key or notice id as one request, and requires a key for writes", () => {
    const { login, as } = setup();
    const lead = as(login("M01"));
    expect(lead("notice.send", { id: "n3", scope: "all", body: "키 없음" }).error).toBe("bad_request");
    lead("notice.send", { id: "n3", scope: "all", body: "한 번만", key: "k1" });
    expect(lead("notice.send", { id: "n3", scope: "all", body: "한 번만", key: "k1" }).duplicate).toBe(true);
    expect(lead("notice.send", { id: "n3", scope: "all", body: "한 번만", key: "k2" }).duplicate).toBe(true);
    expect(lead("news").notices.length).toBe(1);
  });

  it("keeps an SOS position out of the notice text", () => {
    const { login, as, store } = setup();
    const m4 = as(login("M04"));
    expect(m4("sos", { id: "s1", key: key(), lat: 36.1, lng: -115.1 }).located).toBe(true);
    const n = store.notices()[0];
    expect(n.body).not.toMatch(/36\.1/);
    expect(m4("news").notices[0].pos.lat).toBe(36.1);
    expect(m4("sos", { id: "s2", key: key() }).located).toBe(false);
  });

  it("accepts upload parts only for the member's own records, and only when complete", () => {
    const { login, as, store } = setup();
    const m4 = as(login("M04"));
    const other = "0107-M05-abc-0001";
    const mine = "0107-M04-abc-0001";
    expect(m4("capture.chunk", { id: other, part: "main", index: 0, total: 1, data: "AAAA" }).error).toBe("forbidden");
    expect(m4("capture.meta", { key: key(), capture: { id: other, kind: "memo" } }).error).toBe("forbidden");
    m4("capture.chunk", { id: mine, part: "main", index: 0, total: 2, mime: "image/jpeg", data: "AAAA" });
    expect(m4("capture.meta", { key: key(), capture: { id: mine, kind: "photo", part: "main", size: 6, bytes: 6, chunks: 2 } }).error).toBe("missing_parts");
    expect(m4("capture.meta", { key: key(), capture: { id: mine, kind: "photo", part: "small", size: 6, bytes: 6, chunks: 2 } }).error).toBe("missing_parts");
    m4("capture.chunk", { id: mine, part: "main", index: 1, total: 2, mime: "image/jpeg", data: "BBBB" });
    expect(m4("capture.meta", { key: key(), capture: { id: mine, kind: "photo", part: "main", size: 6, bytes: 6, chunks: 2 } }).ok).toBe(true);
    expect(store._captures.get(mine).bytes).toBe(6);
    expect(m4("capture.update", { id: mine, key: key(), companyId: "C001", companyName: "x" }).ok).toBe(true);
    expect(store._captures.get(mine).companyId).toBe("C001");
    const m5 = as(login("M05"));
    expect(m5("capture.update", { id: mine, key: key(), companyId: "C002" }).error).toBe("forbidden");
  });

  it("shows the day's records of both teams in the briefing, never cards or receipts", () => {
    const { login, as } = setup();
    const m4 = as(login("M04"));
    const m1 = as(login("M01"));
    const thumb = "data:image/jpeg;base64,AAAA";
    m4("capture.chunk", { id: "0107-M04-abc-0010", part: "main", index: 0, total: 1, mime: "image/jpeg", data: "AAAA" });
    expect(m4("capture.meta", { key: key(), capture: { id: "0107-M04-abc-0010", kind: "photo", part: "main", size: 3, bytes: 3, chunks: 1, companyId: "C001", thumb } }).ok).toBe(true);
    m4("capture.meta", { key: key(), capture: { id: "0107-M04-abc-0011", kind: "memo", memo: "부스 상담", companyId: "C001" } });
    m4("capture.meta", { key: key(), capture: { id: "0107-M04-abc-0012", kind: "card", memo: "명함" } });
    m4("capture.meta", { key: key(), capture: { id: "0107-M04-abc-0013", kind: "receipt", memo: "영수증" } });
    m4("capture.meta", { key: key(), capture: { id: "0108-M04-abc-0014", kind: "memo", memo: "다음 날" } });
    // A preview that is not a small image is dropped, the record is still kept.
    expect(m4("capture.meta", { key: key(), capture: { id: "0107-M04-abc-0015", kind: "memo", memo: "x", thumb: "javascript:alert(1)" } }).ok).toBe(true);
    const r = m1("review", { date: "1/7" });
    expect(r.ok).toBe(true);
    const ids = r.captures.map((c: { id: string }) => c.id).sort();
    expect(ids).toEqual(["0107-M04-abc-0010", "0107-M04-abc-0011", "0107-M04-abc-0015"]);
    const photo = r.captures.find((c: { id: string }) => c.id === "0107-M04-abc-0010");
    expect(photo).toMatchObject({ member: "M04", kind: "photo", companyId: "C001", thumb, file: true });
    expect(photo.fileId).toBeUndefined();
    expect(r.captures.find((c: { id: string }) => c.id === "0107-M04-abc-0015").thumb).toBeUndefined();
    expect(m1("review", { date: "7" }).error).toBe("bad_request");
    // A visit the other team added on site reaches the meeting tablet with the briefing (news only carries one's own team).
    expect(m4("plan.edit", { key: key(), id: "e9", schedule: "Xadd1", date: "1/7", start: "13:00", minutes: 20, kind: "방문", title: "Test Booth", place: "" }).ok).toBe(true);
    expect(m1("news", {}).edits.some((e: { schedule: string }) => e.schedule === "Xadd1")).toBe(false);
    expect(m4("plan.edit", { key: key(), id: "e10", schedule: "Xadd2", date: "1/7", start: "14:00", minutes: 20, kind: "방문", title: "Test Booth Two", place: "", note: "own team only" }).ok).toBe(true);
    const shared = m1("review", { date: "1/7" }).edits;
    expect(shared.map((e: { schedule: string }) => e.schedule)).toEqual(["Xadd1", "Xadd2"]);
    expect(shared[0]).toMatchObject({ scope: "B", title: "Test Booth" });
    expect(shared.some((e: { note?: string }) => e.note !== undefined)).toBe(false);
    // A preview the phone already keeps is not sent again.
    const again = m1("review", { date: "1/7", have: ["0107-M04-abc-0010"] });
    expect(again.captures.find((c: { id: string }) => c.id === "0107-M04-abc-0010")).toMatchObject({ hasThumb: true, thumb: undefined });
    // A larger picture: any member; the link to the Drive file only for the admin.
    expect(m1("review.file", { id: "0107-M04-abc-0010" }).data).toMatch(/^data:image\/jpeg;base64,/);
    expect(m1("review.file", { id: "0107-M04-abc-0010" }).view).toBeUndefined();
    expect(m1("review.file", { id: "0107-M04-abc-0012" }).error).toBe("not_found");
    expect(m1("review.file", { id: "0107-M04-abc-0011" }).error).toBe("not_found");
  });

  it("lets every member play a voice memo, and takes a video whose file follows on Wi-Fi", () => {
    const { login, as } = setup();
    const m4 = as(login("M04"));
    const m1 = as(login("M01"));
    const voice = "0107-M04-abc-0020";
    m4("capture.chunk", { id: voice, part: "main", index: 0, total: 1, mime: "audio/mp4", data: "AAAA" });
    expect(m4("capture.meta", { key: key(), capture: { id: voice, kind: "audio", part: "main", size: 3, bytes: 3, chunks: 1, mime: "audio/mp4", fileName: "음성_12초.m4a", companyId: "C001" } }).ok).toBe(true);
    const clip = "0107-M04-abc-0021";
    expect(m4("capture.meta", { key: key(), capture: { id: clip, kind: "video", size: 0, mime: "video/mp4", fileName: "영상_20초.mp4", companyId: "C001", thumb: "data:image/jpeg;base64,AAAA" } }).ok).toBe(true);
    const seen = () => m1("review", { date: "1/7" }).captures as { id: string; kind: string; file: boolean }[];
    expect(seen().find((c) => c.id === voice)).toMatchObject({ kind: "audio", file: true });
    expect(seen().find((c) => c.id === clip)).toMatchObject({ kind: "video", file: false });
    expect(m1("review.file", { id: voice }).data).toBe("data:audio/mp4;base64,AAAA");
    m4("capture.chunk", { id: clip, part: "original", index: 0, total: 1, mime: "video/mp4", data: "AAAA" });
    expect(m4("capture.meta", { key: key(), capture: { id: clip, original: true, kind: "video", mime: "video/mp4", bytes: 3, chunks: 1 } }).ok).toBe(true);
    expect(seen().find((c) => c.id === clip)).toMatchObject({ file: true });
  });

  it("shows a record in the briefing of the visit it was made for, whenever it was made", () => {
    const at = Date.UTC(2026, 11, 29, 20); // a rehearsal a week before the trip
    const { login, as, store } = setup(at);
    const m3 = as(login("M03"));
    const plan = store.seed().schedule as { id: string; date: string; team: string; kind: string; title: string }[];
    const visit = plan.find((s) => s.team === "A" && s.kind === "방문" && s.date === "1/6")!;
    const other = plan.find((s) => s.team === "A" && s.kind === "방문" && s.date === "1/8")!;
    const co = store.seed().companies.find((c: { name: string }) => c.name === other.title);
    const send = (id: string, more: object) => expect(m3("capture.meta", { key: key(), capture: { id, kind: "memo", memo: "x", createdAt: at, ...more } }).ok).toBe(true);
    send("1229-M03-abc-0001", { scheduleId: visit.id });
    send("1229-M03-abc-0002", { companyId: co.id });
    send("1229-M03-abc-0003", {});
    const ids = (r: { captures: { id: string }[] }) => r.captures.map((c) => c.id.slice(-1)).join("");
    expect(ids(m3("review", { date: "1/6" }))).toBe("13");
    expect(ids(m3("review", { date: "1/7" }))).toBe("");
    expect(ids(m3("review", { date: "1/8" }))).toBe("2");
    // The visit moved to another day on site takes its records along.
    expect(m3("plan.edit", { key: key(), id: "mv1", schedule: visit.id, date: "1/7", start: "13:00", minutes: 20, kind: "방문", title: visit.title, place: "" }).ok).toBe(true);
    expect(ids(m3("review", { date: "1/6" }))).toBe("3");
    expect(ids(m3("review", { date: "1/7" }))).toBe("1");
  });

  it("forgets what was tried out before the trip once the trip starts", () => {
    let t = Date.UTC(2026, 11, 29, 20);
    const store = memoryStore(seedPath);
    const relay = loadCore(root)(store, { dev: true, now: () => t });
    const token = relay.handle({ action: "login", devMember: "M03" }).token;
    const m3 = (action: string, data: Record<string, unknown> = {}) => relay.handle({ action, token, ...data });
    m3("checkin", { schedule: "S003", kind: "arrive", at: t, key: key() });
    m3("capture.meta", { key: key(), capture: { id: "1229-M03-abc-0001", kind: "memo", memo: "x", createdAt: t, scheduleId: "S003" } });
    expect(m3("news").checkins.length).toBe(1);
    expect(m3("review", { date: "1/6" }).captures.length).toBe(1);
    t = Date.UTC(2027, 0, 6, 18);
    expect(m3("news").checkins.length).toBe(0);
    expect(m3("review", { date: "1/6" }).captures.length).toBe(0);
    m3("checkin", { schedule: "S003", kind: "arrive", at: t, key: key() });
    expect(m3("news").checkins.length).toBe(1);
  });

  it("names one Drive folder per company", () => {
    const { companyFolder } = loadCoreModule(root);
    const seed = { companies: [{ id: "C1", name: "Test Co" }], tourCompanies: [{ id: "T1", name: "Tour/Co: X." }], schedule: [{ id: "S1", kind: "식사", title: "점심" }, { id: "S2", kind: "투어", title: "투어 ①" }] };
    expect(companyFolder({ companyId: "C1", companyName: "old name" }, seed)).toBe("Test Co");
    expect(companyFolder({ companyId: "T1" }, seed)).toBe("Tour Co X");
    expect(companyFolder({ companyName: " test  co " }, seed)).toBe("Test Co");
    expect(companyFolder({ companyName: "On Site Inc" }, seed)).toBe("On Site Inc");
    expect(companyFolder({ companyName: "점심", scheduleId: "S1" }, seed)).toBe("");
    expect(companyFolder({ companyName: "투어 ①", scheduleId: "S2" }, seed)).toBe("투어 ①");
    expect(companyFolder({ companyName: ".." }, seed)).toBe("");
    expect(companyFolder({}, seed)).toBe("");
    // Lunch added on site is no company either.
    const edits = [{ id: "e1", schedule: "X1", scope: "A", at: 1, date: "1/7", kind: "식사", title: "Snack" }];
    expect(companyFolder({ companyName: "Snack", scheduleId: "X1" }, seed, edits)).toBe("");
    expect(companyFolder({ companyName: "Snack", scheduleId: "X1" }, seed)).toBe("Snack");
  });

  it("follows a visit moved on site when a record made after the trip names only the company", () => {
    const { recordOnDay, dayContext } = loadCoreModule(root);
    const seed = { members: [{ id: "M01", team: "A" }], companies: [{ id: "C1", name: "Test Co" }], schedule: [{ id: "S1", date: "1/7", team: "A", kind: "방문", title: "Test Co" }, { id: "S2", date: "1/8", team: "A", kind: "정리", title: "Meeting" }] };
    const c = { id: "0110-M01-abc-0001", member: "M01", companyId: "C1" };
    const days = (edits: object[]) => ["1/7", "1/8"].filter((d) => recordOnDay(c, d, dayContext(seed, edits)));
    expect(days([])).toEqual(["1/7"]);
    expect(days([{ id: "e", schedule: "S1", scope: "A", at: 1, date: "1/8", title: "Test Co", kind: "방문" }])).toEqual(["1/8"]);
    expect(days([{ id: "e", schedule: "S1", scope: "B", at: 1, date: "1/8", title: "Test Co", kind: "방문" }])).toEqual(["1/7"]);
  });

  it("refuses a file record whose parts never arrived", () => {
    const { login, as } = setup();
    const m4 = as(login("M04"));
    expect(m4("capture.meta", { key: key(), capture: { id: "0107-M04-abc-0002", kind: "photo", part: "main", size: 10 } }).error).toBe("missing_parts");
    expect(m4("capture.meta", { key: key(), capture: { id: "0107-M04-abc-0003", kind: "memo", memo: "x" } }).ok).toBe(true);
  });

  it("keeps one 'see again' choice per team and company, only for companies without a score", () => {
    const { login, as } = setup();
    const b = as(login("M04"));
    const pick = { company: "T2-1", name: "Test Tour Co", date: "1/7", on: true };
    expect(b("pick.set", { ...pick, key: key() }).ok).toBe(true);
    expect(b("pick.set", { ...pick, company: "N-test booth", key: key() }).ok).toBe(true);
    // Not a plan company (they are scored), not an unknown id, not another team (unless a leader), trip dates only.
    expect(b("pick.set", { ...pick, company: "C059", key: key() }).error).toBe("bad_request");
    expect(b("pick.set", { ...pick, company: "T9-9", key: key() }).error).toBe("bad_request");
    expect(b("pick.set", { ...pick, team: "A", key: key() }).error).toBe("forbidden");
    expect(b("pick.set", { ...pick, date: "2027-01-07", key: key() }).error).toBe("bad_request");
    expect(b("pick.set", pick).error).toBe("bad_request"); // a write needs its key
    expect(b("pick.set", { ...pick, company: "N-  ", key: key() }).error).toBe("bad_request");
    expect(b("pick.set", { ...pick, on: "yes", key: key() }).error).toBe("bad_request");
    expect(b("pick.set", { ...pick, on: undefined, key: key() }).error).toBe("bad_request");
    // A member may change their own choice; someone else needs the choice it was made from.
    expect(b("pick.set", { ...pick, key: key() }).ok).toBe(true);
    const lead = as(login("M01"));
    const revOf = () => (as(login("M05"))("news").picks as { company: string; rev: string }[]).find((p) => p.company === "T2-1")!.rev;
    expect(lead("pick.set", { ...pick, team: "B", on: false, key: key() }).error).toBe("conflict");
    expect(lead("pick.set", { ...pick, team: "B", on: false, base: "old", key: key() }).error).toBe("conflict");
    const k = key();
    expect(lead("pick.set", { ...pick, team: "B", on: false, base: revOf(), key: k }).ok).toBe(true);
    // The latest choice wins, both teams see it, and it keeps its request key.
    const seen = as(login("M02"))("news").picks as { team: string; company: string; on: boolean; by: string; rev: string }[];
    expect(seen.find((p) => p.company === "T2-1")).toMatchObject({ team: "B", on: false, by: "M01", rev: k });
    expect(seen.find((p) => p.company === "N-test booth")).toMatchObject({ team: "B", on: true, by: "M04" });
  });

  it("keeps one agreed re-score per team and company", () => {
    const { login, as } = setup();
    const b = as(login("M04")); // a B team member
    const score = { company: "C059", name: "Test Co", date: "1/7", f: [4, 3, 4, 4, 5], note: "실증 사례 확인" };
    expect(b("eval.save", { ...score, key: key() })).toEqual({ ok: true, total: 80 });
    // A member cannot score for the other team; a leader can (one tablet at the meeting).
    expect(b("eval.save", { ...score, team: "A", key: key() }).error).toBe("forbidden");
    const lead = as(login("M01"));
    const revOf = () => (as(login("M05"))("news").evals as { company: string; rev: string }[]).find((e) => e.company === "C059")!.rev;
    // Replacing someone else's score needs the score it was made from.
    expect(lead("eval.save", { ...score, team: "B", f: [5, 3, 4, 4, 5], key: key() }).error).toBe("conflict");
    expect(lead("eval.save", { ...score, team: "B", f: [5, 3, 4, 4, 5], base: revOf(), key: key() }).total).toBe(84);
    // Scores are whole points from 1 to 5, five of them.
    expect(b("eval.save", { ...score, f: [4, 3, 4, 4], key: key() }).error).toBe("bad_request");
    expect(b("eval.save", { ...score, f: [4, 3, 4, 4, 3.5], key: key() }).error).toBe("bad_request");
    expect(b("eval.save", { ...score, f: [0, 3, 4, 4, 5], key: key() }).error).toBe("bad_request");
    expect(b("eval.save", { ...score, f: ["4", 3, 4, 4, 5], key: key() }).error).toBe("bad_request");
    expect(b("eval.save", { ...score, f: [true, 3, 4, 4, 5], key: key() }).error).toBe("bad_request");
    // Only plan companies, trip dates and teams A or B.
    expect(b("eval.save", { ...score, company: "C999", key: key() }).error).toBe("bad_request");
    expect(b("eval.save", { ...score, date: "2027-01-07", key: key() }).error).toBe("bad_request");
    expect(lead("eval.save", { ...score, team: "C", key: key() }).error).toBe("bad_request");
    // The latest save wins, and both teams see it.
    const seen = as(login("M02"))("news").evals as { team: string; company: string; total: number; by: string }[];
    expect(seen.filter((e) => e.company === "C059")).toEqual([expect.objectContaining({ team: "B", total: 84, by: "M01" })]);
    // A save made from an older score than the current one (here the leader's) is refused.
    expect(b("eval.save", { ...score, base: "old", key: key() }).error).toBe("conflict");
    // Made from the current one it goes in, and keeps its request key as its id.
    const k = key();
    expect(b("eval.save", { ...score, base: revOf(), key: k }).ok).toBe(true);
    expect(revOf()).toBe(k);
    // Replacing one's own save needs no base.
    const k2 = key();
    expect(b("eval.save", { ...score, key: k2 }).ok).toBe(true);
    expect(revOf()).toBe(k2);
  });

  it("lets a leader close the day and everyone read the finished papers", () => {
    const { login, as, store } = setup();
    const lead = as(login("M03"));
    const b = as(login("M05"));
    expect(b("day.papers", { what: "1/7" })).toEqual({ ok: true, close: undefined, state: undefined, files: [] });
    expect(b("day.close", { what: "1/7", key: key() }).error).toBe("forbidden");
    expect(lead("day.close", { what: "1/7" }).error).toBe("bad_request"); // no key
    for (const what of ["2/7", "1/70", "../x", "", undefined]) expect(lead("day.close", { what, key: key() }).error).toBe("bad_request");
    expect(lead("day.close", { what: "1/7", tiro: "javascript:alert(1)", key: key() }).error).toBe("bad_request");
    const rev = key();
    expect(lead("day.close", { what: "1/7", tiro: "https://tiro.example/n/1", key: rev }).ok).toBe(true);
    expect(b("day.papers", { what: "1/7" }).close).toEqual({ at: IN_TRIP, by: "M03" }); // the link and the note go to leaders only
    expect(lead("day.papers", { what: "1/7" }).close).toEqual({ at: IN_TRIP, by: "M03", tiro: "https://tiro.example/n/1", note: "" });
    // The state and the files come from the admin PC; a state about an older closing is not shown.
    const p = store._papers.get("1/7");
    p.state = { rev: "older", state: "done", at: 1 };
    expect(b("day.papers", { what: "1/7" }).state).toBeUndefined();
    p.state = { rev, state: "done", at: 1, note: "녹음 없음" };
    p.files = { "일지_0107_v1.pdf": "AAAA", "일지_0107_v2.hwpx": "BBBB", "일지_0107_v2.pdf": "CCCC", "journal.json": "x" };
    const r = b("day.papers", { what: "1/7" });
    expect(r.state).toEqual({ state: "done", at: 1, note: "녹음 없음" });
    expect(r.files.map((f: { name: string }) => f.name)).toEqual(["일지_0107_v2.pdf", "일지_0107_v2.hwpx"]);
    expect(b("day.paper", { what: "1/7", name: "일지_0107_v2.pdf" }).data).toBe("CCCC");
    expect(b("day.paper", { what: "1/7", name: "journal.json" }).error).toBe("bad_request");
    // A rehearsal before the trip is kept apart from the real day.
    expect(setup(Date.UTC(2026, 11, 30)).as("x")("day.papers", { what: "1/7" }).error).toBe("auth");
    expect(lead("day.close", { what: "report", key: key() }).ok).toBe(true);
  });
});
