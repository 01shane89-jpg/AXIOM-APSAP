// Checks that a built desktop program carries only the small wrapper and nothing else.
// The program is a window onto the live site; every feature, including the locked ones, is served (and refused) by
// the server. So the package must never hold site code or data. Allowed: the wrapper files below, plus the npm
// packages that package-lock.json lists as runtime (non-dev) dependencies (the self-updater). Anything else fails.
// Usage (from desktop/): node package-check.mjs dist/linux-unpacked/resources/app.asar
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const asar = require("@electron/asar");

const ALLOWED = new Set(["/main.js", "/update.js", "/sam.js", "/sam-preload.js", "/sam-map.js", "/sandbox.js", "/sandbox.html", "/sam-map-preload.js", "/sam.html", "/offline.html", "/package.json", "/build", "/build/icon.png", "/node_modules"]);
const lock = JSON.parse(fs.readFileSync(new URL("./package-lock.json", import.meta.url), "utf8"));
// By package name: electron-builder may hoist a nested package (x/node_modules/semver -> /node_modules/semver).
const NAMES = [...new Set(Object.entries(lock.packages).filter(([k, v]) => k && !v.dev).map(([k]) => k.split("node_modules/").pop()))];
const RUNTIME = NAMES.map((n) => "/node_modules/" + n);
const okPath = (p) => ALLOWED.has(p) || RUNTIME.some((r) => p === r || p.startsWith(r + "/"));

const file = process.argv[2];
if (!file) { console.error("usage: node package-check.mjs <app.asar>"); process.exit(2); }
const listed = asar.listPackage(file).map((p) => p.replace(/\\/g, "/"));
const extra = listed.filter((p) => !okPath(p));
for (const p of listed.filter((x) => !x.startsWith("/node_modules/"))) console.log(`${okPath(p) ? "ok   " : "EXTRA"} ${p}`);
console.log(`(${listed.filter((x) => x.startsWith("/node_modules/")).length} entries from runtime npm packages: ${RUNTIME.map((r) => r.replace(/^\/node_modules\//, "")).join(", ")})`);
if (extra.length) { console.error(`FAIL package holds ${extra.length} file(s) outside the wrapper: ${extra.slice(0, 20).join(", ")}`); process.exit(1); }
console.log(`PASS package holds only the wrapper and its updater (${listed.length} entries)`);
