// Local stand-in for the Apps Script relay, used only by `npm run dev` and the tests.
// It runs the same relay core as Apps Script (../gas/core.js on the admin PC, outside this repository)
// with an in-memory store, and reads the private seed from ../private/seed.json.
import { readFileSync, existsSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import vm from "node:vm";

export function loadCoreModule(root = process.cwd()) {
  const ctx = { module: { exports: {} }, Date, Math, JSON, Number, String, isFinite };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(root, "..", "gas", "core.js"), "utf8"), ctx);
  return ctx.module.exports;
}
export const loadCore = (root) => loadCoreModule(root).createRelay;

// Same as the relay's pack_(): the file's content and the fingerprint build-seed.mjs puts in the seed.
function pack(path, empty) {
  if (!existsSync(path)) return { data: empty, v: "" };
  const buf = readFileSync(path);
  return { data: JSON.parse(buf.toString("utf8")), v: createHash("sha1").update(buf).digest("hex").slice(0, 12) };
}

export function memoryStore(seedPath) {
  const sessions = new Map();
  const seen = new Set();
  const notices = [];
  const receipts = [];
  const checkins = new Map();
  const edits = [];
  const consent = new Map();
  const locations = new Map();
  const sos = {};
  const chunks = new Map();
  const captures = new Map();
  const tiro = [];
  const evals = new Map();
  const picks = new Map();
  const papers = new Map();
  const paperKey = (what, practice) => (practice ? "practice:" : "") + what;
  const seed = () => JSON.parse(readFileSync(seedPath, "utf8"));
  return {
    _captures: captures,
    members: () => seed().members,
    seed,
    photos: () => pack(join(dirname(seedPath), "photos.json"), {}),
    maps: () => pack(join(dirname(seedPath), "maps.json"), []),
    exhibitors: () => pack(join(dirname(seedPath), "exhibitors.json"), { rows: [] }),
    doc: (id) => pack(join(dirname(seedPath), `doc_${id}.json`), null),
    docFile: (id, type) => {
      const p = join(dirname(seedPath), `doc_${id}.${type}`);
      return existsSync(p) ? { data: readFileSync(p).toString("base64") } : null;
    },
    hash: (s) => createHash("sha256").update(s).digest("hex"),
    newToken: () => randomUUID() + randomUUID(),
    getSession: (h) => sessions.get(h) ?? null,
    putSession: (h, v) => sessions.set(h, v),
    purgeSessions: (now) => {
      for (const [k, v] of sessions) if (v.expires < now) sessions.delete(k);
    },
    seen: (k) => seen.has(k),
    markSeen: (k) => seen.add(k),
    notices: () => notices,
    addNotice: (n) => notices.push(n),
    sosPositions: () => sos,
    putSos: (id, pos) => (sos[id] = pos),
    receipts: () => receipts,
    addReceipt: (r) => {
      if (!receipts.some((x) => x.notice === r.notice && x.member === r.member)) receipts.push(r);
    },
    checkins: () => [...checkins.values()],
    evals: () => [...evals.values()],
    putEval: (e) => evals.set(e.team + ":" + e.company, e),
    picks: () => [...picks.values()],
    putPick: (p) => picks.set(p.team + ":" + p.company, p),
    edits: () => edits.slice(),
    addEdit: (e) => edits.push(e),
    putCheckin: (c) => {
      const k = c.member + ":" + c.schedule;
      if (c.kind === "undo") return checkins.delete(k);
      const at = c.kind === "arrive" && (c.title || c.place) ? { title: c.title || undefined, place: c.place || undefined } : {};
      checkins.set(k, { ...(checkins.get(k) || { member: c.member, schedule: c.schedule }), [c.kind]: c.at, ...at });
    },
    getConsent: (id) => consent.get(id) ?? null,
    putConsent: (id, v) => consent.set(id, v),
    locations: () => [...locations.values()],
    putLocation: (l) => locations.set(l.id, l),
    deleteLocation: (id) => locations.delete(id),
    putChunk: (me, id, part, idx, total, mime, data) => {
      const k = me.id + "/" + id + ":" + part;
      const c = chunks.get(k) || new Map();
      c.set(idx, { total, data });
      chunks.set(k, c);
    },
    finishCapture: (me, c) => {
      const existing = captures.get(c.id);
      const part = c.original ? "original" : c.part || "main";
      const needsFile = !!c.original || Number(c.size) > 0;
      if (c.original && !existing) return "not_found";
      if (!c.original && existing) return true;
      let bytes = 0;
      let lastFile = Buffer.alloc(0);
      if (needsFile) {
        const got = chunks.get(me.id + "/" + c.id + ":" + part);
        if (!got || !got.size) return "missing_parts";
        const total = Number(c.chunks) || [...got.values()][0].total;
        const parts = [];
        for (let i = 0; i < total; i++) {
          const p = got.get(i);
          if (!p || p.total !== total) return "missing_parts";
          parts.push(Buffer.from(p.data, "base64"));
        }
        lastFile = Buffer.concat(parts);
        bytes = lastFile.length;
        if (c.bytes && bytes !== Number(c.bytes)) return "bad_size";
        chunks.delete(me.id + "/" + c.id + ":" + part);
      }
      if (c.original) captures.set(c.id, { ...existing, originalBytes: bytes, fileId: existing.fileId || "dev-" + c.id, _data: existing._data || `data:${c.mime || "image/jpeg"};base64,` + lastFile.toString("base64") });
      else captures.set(c.id, { ...c, member: me.id, bytes, fileId: needsFile ? "dev-" + c.id : "", _data: needsFile ? `data:${c.mime || "image/jpeg"};base64,` + Buffer.from(lastFile).toString("base64") : "" });
      return true;
    },
    captures: () => [...captures.values()],
    captureFile: (c) => ({ data: c.kind === "photo" || c.kind === "audio" ? c._data : c.thumb || "", view: "" }),
    updateCapture: (me, id, patch) => {
      const c = captures.get(id);
      if (!c || c.member !== me.id) return false;
      captures.set(id, { ...c, ...patch });
      return true;
    },
    addTiro: (t) => tiro.push(t),
    _papers: papers, // tests and demos put finished files here, as the admin PC would
    closeDay: (what, practice, mark) => papers.set(paperKey(what, practice), { files: {}, ...papers.get(paperKey(what, practice)), close: mark }),
    dayPapers: (what, practice) => {
      const p = papers.get(paperKey(what, practice));
      return { close: p?.close ?? null, state: p?.state ?? null, files: Object.keys(p?.files ?? {}) };
    },
    dayPaper: (what, practice, name) => {
      const data = papers.get(paperKey(what, practice))?.files[name];
      return data === undefined ? null : { data };
    },
  };
}

export function devRelay() {
  const root = process.cwd();
  // CES_SEED: another seed file, e.g. the invented one the tutorial video is recorded with.
  const seedPath = process.env.CES_SEED || join(root, "..", "private", "seed.json");
  let relay = null;
  const get = () => {
    if (!relay) relay = loadCore(root)(memoryStore(seedPath), { dev: true });
    return relay;
  };
  return {
    name: "ces2027-dev-relay",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__relay", (req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          let out;
          try {
            out = existsSync(seedPath) ? get().handle(JSON.parse(body || "{}")) : { ok: false, error: "no_seed" };
          } catch {
            out = { ok: false, error: "bad_request" };
          }
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify(out));
        });
      });
    },
  };
}
