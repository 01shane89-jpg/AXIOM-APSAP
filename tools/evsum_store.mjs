// Where the event summaries are kept: a small index, data/live/evsum.js (window.OSAP_EVSUM: when it ran, the scan's counts, and how
// many summaries each country has), and one file per country, data/live/evsum/<cc>.js (window.OSAP_EVSUM_CC = {cc, items}).
// Until 30 December 2026 every country's summaries were in evsum.js itself. It had grown to 99.4 MB; GitHub refuses a file of
// 100 MiB, so the hourly job would have stopped being able to save, and a reader downloaded every country to see one event.
// readStore() still reads that single file, so the job moves itself over on its first run and nothing written before is lost.
import fs from "node:fs";
import path from "node:path";

const read = (f) => { try { const s = fs.readFileSync(f, "utf8"); return JSON.parse(s.slice(s.indexOf("=") + 1).trim().replace(/;$/, "")); } catch { return null; } };
const CC = /^[a-z]{2,3}$/;
export const partsDir = (index) => index.replace(/\.js$/, "");

/* the index and every country's summaries as one object, {asof, ran, day, scan, items}, or null when there is no index */
export function readStore(index) {
  const v = read(index); if (!v) return null;
  if (!v.files) return { ...v, items: v.items || {} };
  const items = {};
  for (const cc of Object.keys(v.files)) if (CC.test(cc)) {
    const p = read(path.join(partsDir(index), cc + ".js"));
    if (!p || !p.items) { console.warn("evsum: no readable summaries for " + cc); continue; }
    for (const [id, x] of Object.entries(p.items)) if (!items[id] || x.cc === cc) items[id] = x;
  }
  return { ...v, items };
}

/* 30 December 2026: a run that was queued before the move to country files finished after it. It wrote the new index, but its older
   commit step did not know the folder, so the country files were not saved. The last single file is still in the repository's
   history: its summaries are read back once, under the newer ones, and `restored` in the index says that it was done. */
export const LAST_SINGLE = "439c78c9bf12fb12f07b0a773c06cb8a86b7328a"; // data/live/evsum.js at 381266f5, 2026-12-30 14:44Z
export async function restoreLost(old, fetchBlob) {
  if (!old || !old.files || old.restored) return old;
  try {
    const s = await fetchBlob(LAST_SINGLE), v = JSON.parse(s.slice(s.indexOf("=") + 1).trim().replace(/;$/, ""));
    const n = Object.keys(v.items || {}).length;
    if (!n) throw new Error("the older file holds no summaries");
    const items = { ...v.items, ...old.items };
    console.log(`evsum: ${n} older summaries read back from the last single file, ${Object.keys(items).length} in all`);
    return { ...old, items, restored: LAST_SINGLE.slice(0, 8) };
  } catch (e) { console.warn("evsum: the older summaries could not be read back, the next run tries again: " + e.message); return old; }
}

/* a summary is written once, for the country whose page grouped it, but the same reports can be an event on a neighbour's page
   too: `also` names the other countries where this scan found an event sharing two or more of its reports */
export function markShared(items, events) {
  const at = {};
  for (const e of events) for (const r of e.reports) (at[r.key] = at[r.key] || new Set()).add(e);
  for (const x of Object.values(items)) {
    const n = new Map(), also = new Set(x.also || []);
    for (const k of x.keys || []) for (const e of at[k] || []) if (e.cc !== x.cc) n.set(e, (n.get(e) || 0) + 1);
    for (const [e, c] of n) if (c >= 2) also.add(e.cc);
    if (also.size) x.also = [...also].sort();
  }
}

export function writeIndex(index, meta) {
  const { items, ...rest } = meta;
  fs.writeFileSync(index, "window.OSAP_EVSUM=" + JSON.stringify(rest) + ";\n");
}
/* writes the country files, then the index that names them; returns the index */
export function writeStore(index, { items, ...meta }) {
  const dir = partsDir(index), by = {};
  for (const [id, x] of Object.entries(items)) for (const cc of new Set([x.cc, ...(x.also || [])])) if (CC.test(cc)) (by[cc] = by[cc] || {})[id] = x;
  fs.mkdirSync(dir, { recursive: true });
  const files = {};
  for (const cc of Object.keys(by).sort()) {
    files[cc] = Object.keys(by[cc]).length;
    fs.writeFileSync(path.join(dir, cc + ".js"), "window.OSAP_EVSUM_CC=" + JSON.stringify({ cc, items: by[cc] }) + ";\n");
  }
  for (const f of fs.readdirSync(dir)) if (f.endsWith(".js") && !files[f.slice(0, -3)]) fs.unlinkSync(path.join(dir, f));
  const out = { ...meta, files };
  writeIndex(index, out);
  return out;
}
