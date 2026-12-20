// Checks that a built desktop program carries only the small wrapper and nothing else.
// The program is a window onto the live site; every feature, including the locked ones, is served (and refused) by
// the server. So the package must never hold site code or data. Any file outside the list below fails the build.
// Usage (from desktop/): node package-check.mjs dist/linux-unpacked/resources/app.asar
import { createRequire } from "node:module";
const asar = createRequire(import.meta.url)("@electron/asar");

const ALLOWED = new Set(["/main.js", "/offline.html", "/package.json", "/build", "/build/icon.png"]);
const file = process.argv[2];
if (!file) { console.error("usage: node package-check.mjs <app.asar>"); process.exit(2); }
const listed = asar.listPackage(file).map((p) => p.replace(/\\/g, "/"));
const extra = listed.filter((p) => !ALLOWED.has(p));
for (const p of listed) console.log(`${ALLOWED.has(p) ? "ok   " : "EXTRA"} ${p}`);
if (extra.length) { console.error(`FAIL package holds ${extra.length} file(s) outside the wrapper: ${extra.join(", ")}`); process.exit(1); }
console.log(`PASS package holds only the wrapper (${listed.length} entries)`);
