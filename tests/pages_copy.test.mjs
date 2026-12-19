// The GitHub Pages copy serves only what the live site and the old address need (_config.yml): /data/ and /source/ for
// netlify.toml's redirects, and index.html, assets/ and sw.js for the old address's carry to the new site. This checks that the
// repo's docs, tools, tests and functions and every owner-only app file (tools/locked.mjs LOCKED_ASSETS) are left out, and
// that nothing the live site reads from the copy is.
// Run from the repo root: node tests/pages_copy.test.mjs
import { readFileSync } from "node:fs";
import { LOCKED_ASSETS } from "../tools/locked.mjs";

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log("FAIL", m); } };

const cfg = readFileSync("_config.yml", "utf8");
const ex = [];
let inEx = false;
for (const line of cfg.split("\n")) {
  if (/^exclude:\s*$/.test(line)) { inEx = true; continue; }
  if (inEx && /^\S/.test(line)) inEx = false;
  const m = inEx && /^\s+-\s+(\S+)\s*$/.exec(line);
  if (m) ex.push(m[1]);
}
const out = (p) => ex.some((e) => p === e || p.startsWith(e + "/"));

for (const d of ["docs", "tools", "tests", "netlify"]) ok(out(d + "/x"), d + "/ is left out of the Pages copy");
for (const a of LOCKED_ASSETS) ok(out(a), "owner-only " + a + " is left out of the Pages copy");
for (const keep of ["data/live/daily.js", "source/hospitals/th/x.json", "index.html", "assets/osap-carry.js", "sw.js"]) ok(!out(keep), keep + " stays in the Pages copy");
// everything the live site reads from the copy (netlify.toml redirects to github.io) is still there
const toml = readFileSync("netlify.toml", "utf8");
for (const m of toml.matchAll(/github\.io\/AXIOM-APSAP\/([a-z0-9_-]+)\//g)) ok(!out(m[1] + "/x"), m[1] + "/ (netlify.toml) stays in the Pages copy");

if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("pages_copy: ok (" + ex.length + " left out)");
