// Public repository check (design 16.4). Stops a push or deploy when anything private would go public.
// It prints only the file and the rule, never the matched text.
//   node scripts/public-check.mjs          working tree + full git history + dist/
//   node scripts/public-check.mjs --ci     same, without the private name list (GitHub Actions)
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const ci = process.argv.includes("--ci");
const problems = [];

const ALLOWED = [/^app\//, /^public\//, /^scripts\//, /^tests\//, /^\.github\//, /^(package(-lock)?\.json|tsconfig\.json|vite\.config\.ts|README\.md|LICENSE|\.gitignore|\.gitattributes|업데이트올리기\.cmd|되돌리기\.cmd)$/];
const BAD_FILES = [/\.pem$/i, /(^|\/)\.env/i, /\.keys?$/i, /api_key/i, /seed\.json$/i, /\.map$/i, /(^|\/)gas\//, /(^|\/)private\//];
const RULES = [
  { name: "private key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  // Allowed: izs.me (npm deprecation notice in package-lock.json), GitHub noreply author
  // addresses and the Claude co-author line in commit messages. None of these is a member.
  { name: "email address", re: /[A-Za-z0-9._%+-]+@(?!example\.com|izs\.me|users\.noreply\.github\.com|anthropic\.com)[A-Za-z0-9-]+\.[A-Za-z.]{2,}/ },
  { name: "phone number (KR mobile)", re: /01[016789][-\s]?\d{3,4}[-\s]?\d{4}/ },
  { name: "Google API key", re: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "sourcemap reference", re: /sourceMappingURL=/ },
];

// Names and visit list exist only on the admin PC (../private/seed.json); CI cannot see them.
if (!ci) {
  const seedPath = join(root, "..", "private", "seed.json");
  if (!existsSync(seedPath)) {
    console.error("public-check: ../private/seed.json not found (run on the admin PC)");
    process.exit(2);
  }
  const seed = JSON.parse(readFileSync(seedPath, "utf8"));
  for (const m of seed.members) RULES.push({ name: "member name", re: new RegExp(m.name) });
  const visits = seed.companies.filter((c) => c.status === "방문").map((c) => c.name).filter((n) => n.length >= 5);
  for (const n of visits) RULES.push({ name: "visit list company", re: new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
  RULES.push({ name: "internal score words", re: /채점|사전 점수|5요인 점수/ });
}

function checkText(where, text) {
  // Workbox content hashes (revision:"<32 hex>") are random and can look like a phone number.
  text = text.replace(/revision:"[0-9a-f]{32}"/g, 'revision:""');
  for (const r of RULES) if (r.re.test(text)) problems.push(`${where}: ${r.name}`);
}

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const isText = (p) => /\.(js|mjs|ts|tsx|json|html|css|md|txt|yml|yaml|svg|webmanifest|cmd)$/i.test(p);

// 1) Tracked files
let tracked = [];
try {
  tracked = execSync("git ls-files -z", { cwd: root }).toString().split("\0").filter(Boolean);
} catch {
  console.error("public-check: not a git repository");
  process.exit(2);
}
for (const f of tracked) {
  if (!ALLOWED.some((r) => r.test(f))) problems.push(`${f}: not on the allow list`);
  if (BAD_FILES.some((r) => r.test(f))) problems.push(`${f}: forbidden file type`);
  // The checker and its tests name the rules themselves; skip their text.
  if (isText(f) && !/^scripts\/public-check\.mjs$|^tests\//.test(f) && f !== "public/map/base.json") checkText(f, readFileSync(join(root, f), "utf8"));
}

// 2) Every commit in history (a secret removed later is still public in history)
let hasCommits = true;
try {
  execSync("git rev-parse --verify HEAD", { cwd: root, stdio: "ignore" });
} catch {
  hasCommits = false; // a new repository: nothing in history yet
}
if (hasCommits) try {
  const log = execFileSync("git", ["log", "--all", "-p", "--no-color", "--", ".", ":(exclude)scripts/public-check.mjs", ":(exclude)tests", ":(exclude)public/map/base.json"], { cwd: root, maxBuffer: 1 << 30 }).toString();
  const before = problems.length;
  checkText("git history", log);
  const names = execSync("git log --all --name-only --pretty=format:", { cwd: root }).toString().split("\n").filter(Boolean);
  for (const f of new Set(names)) if (BAD_FILES.some((r) => r.test(f))) problems.push(`git history: forbidden file ${f}`);
  if (problems.length > before) problems.push("git history: rewrite or recreate the repository before pushing");
} catch {
  problems.push("git history: could not be read (treated as a failure)");
}

// 3) Build output
const dist = join(root, "dist");
if (existsSync(dist)) {
  for (const p of walk(dist)) {
    const f = relative(root, p).replace(/\\/g, "/");
    if (/\.map$/.test(f)) problems.push(`${f}: sourcemap in build`);
    if (isText(f) && !f.endsWith("map/base.json")) checkText(f, readFileSync(p, "utf8"));
  }
}

if (problems.length) {
  console.error("public-check: STOP\n" + [...new Set(problems)].map((p) => "  - " + p).join("\n"));
  process.exit(1);
}
console.log(`public-check: ok (${tracked.length} files${existsSync(dist) ? " + dist" : ""}${ci ? ", ci mode" : ""})`);
