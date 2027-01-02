// Theme surfaces: a background read with var(--name, <light colour>) must name a property that is defined, either in
// index.html (the :root light / grey / dark theme blocks) or in the same file. An undefined name silently falls back to its
// light default in every theme, under the grey and dark themes' near-white text: background:var(--panel,#fff) gave white rows under the dark theme's near-white text (1.1:1) in
// Aircraft gone quiet, Dark ships, Chokepoints and Traffic, and var(--bg,#fff) did the same to GPS interference and
// evacuation inputs and the war-damage dialog (30 Nov 2026).
// Run from the repo root: node tests/theme_vars.test.mjs
import { readFileSync, readdirSync } from "node:fs";
const files = ["index.html", ...readdirSync("assets").filter((f) => /\.(js|css)$/.test(f)).map((f) => "assets/" + f)];
const defsIn = (s) => new Set([...s.matchAll(/(?:^|[{;\s"'(])(--[A-Za-z0-9_-]+)\s*:/g)].map((m) => m[1]));
const index = readFileSync("index.html", "utf8");
const global = defsIn(index);
// Names set at run time by script (style.setProperty) count as defined in that file.
const setProp = (s) => new Set([...s.matchAll(/setProperty\(\s*["'](--[A-Za-z0-9_-]+)/g)].map((m) => m[1]));
function lum(hex) {
  let h = hex.slice(1); if (h.length === 3) h = h.replace(/./g, "$&$&");
  const f = (i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(0) + 0.7152 * f(2) + 0.0722 * f(4);
}
// Known, owned elsewhere: remove an entry once its file is fixed.
const PENDING = {}; // file -> [var] to skip while a fix is in flight; keep empty otherwise
let fails = 0, uses = 0;
for (const f of files) {
  const s = readFileSync(f, "utf8"), local = defsIn(s), sp = setProp(s);
  for (const m of s.matchAll(/background(?:-color)?\s*:\s*var\(\s*(--[A-Za-z0-9_-]+)\s*,\s*(#[0-9a-fA-F]{3,6})\b/g)) {
    uses++;
    const name = m[1], fb = m[2];
    if (global.has(name) || local.has(name) || sp.has(name)) continue;
    if ((PENDING[f] || []).includes(name)) continue;
    if (lum(fb) < 0.6) continue; // only light fallbacks go wrong under the dark themes' light text
    const line = s.slice(0, m.index).split("\n").length;
    console.log("FAIL " + f + ":" + line + " var(" + name + ", " + fb.replace(/\).*$/, "") + ") is not defined in any theme: use --surface, --surface2, --ink, --muted or --line");
    fails++;
  }
}
// The app's theme is [data-map] on <html> (light, grey or dark), chosen in the app and never taken from the device. A colour that
// follows the device (prefers-color-scheme) or [data-theme] is wrong twice: pale text on the light theme when the phone is dark,
// and dark text on the app's own dark theme when it is not (31 Dec 2026, eight files, "Few words in common" at 1.5:1 in Go deeper).
// The files below draw a full-screen card with a background of its own, which may follow the device.
const OWN_CARD = new Set(["hold", "install", "leave", "safety", "vault", "wipe"].map((n) => "assets/osap-" + n + ".js"));
for (const f of files) {
  if (OWN_CARD.has(f)) continue;
  readFileSync(f, "utf8").split("\n").forEach((l, i) => {
    if (!/\[data-theme=|@media[^{]*prefers-color-scheme/.test(l)) return;
    console.log("FAIL " + f + ":" + (i + 1) + " colours follow the device or [data-theme]: use :root[data-map=grey] and :root[data-map=dark]"); fails++;
  });
}
console.log(fails ? fails + " FAILED (" + uses + " light background fallbacks checked)" : "ALL PASS (" + uses + " light background fallbacks checked)");
process.exit(fails ? 1 : 0);
