// data/basemap/regions.js from tools/regions.txt (regions and security ties, each with its reason and source) and the country
// outlines (land borders). Run from the repo root after changing tools/regions.txt: node tools/build_regions.mjs
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const KINDS = ["war", "dispute", "treaty", "sea"];
const js = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;\s*$/, "")); };

/** every country in OSAP's country menu: { id: name on the outlines } */
export function countries() {
  const out = {};
  for (const m of fs.readFileSync("index.html", "utf8").matchAll(/\{ id: "([a-z]+)", name: "[^"]+", region: "[^"]+", ne: (?:"([^"]+)"|null)/g)) if (m[1] !== "ww") out[m[1]] = m[2] || "";
  for (const w of js("data/basemap/world-countries.js")) if (!(w.id in out)) out[w.id] = w.ne || "";
  return out;
}

export function parse(text, known) {
  const o = { v: 1, checked: "", regions: {}, ties: [] }, seen = {}, bad = [];
  text.split("\n").forEach((line, i) => {
    if (!line.trim() || line[0] === "#") return;
    const f = line.split("|").map((x) => x.trim()), at = `line ${i + 1}: `, list = (s) => String(s || "").split(/[\s,]+/).filter(Boolean);
    const check = (ids) => ids.forEach((c) => { if (!(c in known)) bad.push(at + "unknown country " + c); });
    if (f[0] === "checked") { o.checked = f[1]; return; }
    if (f[0] === "region") {
      const ids = list(f[2]); check(ids);
      ids.forEach((c) => { if (seen[c]) bad.push(at + c + " is already in " + seen[c]); seen[c] = f[1]; });
      o.regions[f[1]] = ids; return;
    }
    if (!KINDS.includes(f[0]) || f.length !== 5 || !f[3] || f[3].length > 120 || !/^https:\/\/\S+$/.test(f[4])) { bad.push(at + "not a tie: " + line.slice(0, 60)); return; }
    check(list(f[1])); check(list(f[2]));
    o.ties.push([f[0], list(f[1]).join(" "), list(f[2]).join(" "), f[3], f[4]]);
  });
  for (const c in known) if (!seen[c]) bad.push(c + " is in no region");
  if (!/^\d{4}-\d\d-\d\d$/.test(o.checked)) bad.push("no checked date");
  if (bad.length) throw new Error(bad.join("\n"));
  return o;
}

/** land borders: countries whose outlines share points (to about 10 km) */
export function borders(known) {
  const byName = {}, at = new Map(), n = {}, out = {};
  for (const c in known) if (known[c] && c !== "oki") byName[known[c]] = c;
  for (const f of ["data/basemap/world-outlines.js", "data/basemap/country-outlines.js"]) for (const ft of js(f).features) {
    const c = byName[ft.properties.n]; if (!c) continue;
    (function walk(x) {
      if (typeof x[0] !== "number") { x.forEach(walk); return; }
      const k = x[0].toFixed(1) + "," + x[1].toFixed(1); if (!at.has(k)) at.set(k, new Set()); at.get(k).add(c);
    })(ft.geometry.coordinates);
  }
  for (const s of at.values()) for (const a of s) for (const b of s) if (a !== b) n[a + " " + b] = (n[a + " " + b] || 0) + 1;
  // France touches Brazil and Suriname only through French Guiana, which is not a place of its own in the country menu
  for (const k of Object.keys(n).sort()) { const [a, b] = k.split(" "); if (n[k] >= 2 && !/^(fr (br|sr)|(br|sr) fr)$/.test(k)) out[a] = (out[a] ? out[a] + " " : "") + b; }
  return out;
}

export function build() {
  const known = countries(), o = parse(fs.readFileSync("tools/regions.txt", "utf8"), known);
  o.borders = borders(known);
  return "/* made by tools/build_regions.mjs from tools/regions.txt: change that file, not this one */\nwindow.OSAP_REGION_LIST = " +
    JSON.stringify(o).replace(/\],\[/g, "],\n[").replace(/"(regions|ties|borders)":/g, '\n"$1":') + ";\n";
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const t = build(); fs.writeFileSync("data/basemap/regions.js", t); console.log("data/basemap/regions.js", t.length, "bytes"); }
