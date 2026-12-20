// Writes the version and its one-line news to app/version.ts and public/version.json (kept in step).
import { readFileSync, writeFileSync } from "node:fs";
const [version, news] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version || "") || !news) {
  console.error("usage: node scripts/set-version.mjs 0.2.0 \"news\"");
  process.exit(1);
}
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
pkg.version = version;
writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");
writeFileSync("app/version.ts", `export const APP_VERSION = ${JSON.stringify(version)};\nexport const APP_NEWS = ${JSON.stringify(news)};\n`);
writeFileSync("public/version.json", JSON.stringify({ version, news }) + "\n");
console.log(`version ${version}`);
