// Broadcast history around satellite passes over the watch areas (locked "satplanes", the Check this pass panel; Shane 16 Dec 2026).
//   node tools/satpass_adsb.mjs <prev dir> <out dir>
// Lists the Sentinel-2 (Element 84 Earth Search) and Landsat 8/9 (Microsoft Planetary Computer) passes over each watch area,
// groups the scenes of one pass, and for every pass without broadcasts yet cuts that day's adsb.lol history (globe_history,
// Open Database License, one release a day, about 3.4 GB, published 03:30-07:30Z the next day) around the pass with tools/satpass_extract.py. At most MAX_DAYS days
// are downloaded per run, newest first; a day not published yet stays "waiting" and is tried on the next run.
// Writes <out>/satpass-<area>.json per area. OWNER-ONLY: the workflow seals them (tools/seal_owner.mjs) before publishing.
// A pass with no broadcasts file is shown as "no broadcast history for this pass yet", never as "no aircraft".
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { checkRequest, addResult } from "./satpass_req.mjs";

export const RULES = "satpass-v1";
// lon0, lat0, lon1, lat1. Kept small: every extra degree is more broadcasts in a file the owner's page downloads whole.
export const AREAS = {
  tw: { name: "Taiwan Strait", bb: [117.5, 21.5, 123.5, 26.5] },
  gulf: { name: "Gulf", bb: [50, 24, 57.5, 28] },
};
const KEEP_S2_DAYS = 10, KEEP_LS_DAYS = 21, GROUP_S = 15 * 60, MAX_DAYS = +(process.env.SATPASS_MAX_DAYS || 2);
const ES = "https://earth-search.aws.element84.com/v1", PC = "https://planetarycomputer.microsoft.com/api/stac/v1";
const HIST = "adsblol/globe_history_";

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
async function json(url, opt = {}, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(url.split("?")[0] + " answered " + r.status);
      return await r.json();
    } catch (e) { if (i + 1 >= tries) throw e; await new Promise((ok) => setTimeout(ok, 3000 * (i + 1))); }
  }
}
const bbOf = (f) => Array.isArray(f.bbox) && f.bbox.length === 4 && f.bbox.every(Number.isFinite) ? f.bbox.map((x) => +x.toFixed(4)) : null;

async function sentinel2(bb, from, to) {
  const out = []; let url = ES + "/search?collections=sentinel-2-l2a&bbox=" + bb.join(",") + "&datetime=" + from + "/" + to + "&limit=100";
  for (let page = 0; url && page < 10; page++) {
    const j = await json(url);
    for (const f of j.features || []) { const t = Date.parse(f.properties && f.properties.datetime), b = bbOf(f); if (t && b) out.push({ id: String(f.id).slice(0, 80), t, bb: b, sat: String(f.properties.platform || "sentinel-2") }); }
    const nx = (j.links || []).find((l) => l.rel === "next");
    url = nx && typeof nx.href === "string" && nx.href.startsWith(ES) && (!nx.method || nx.method === "GET") ? nx.href : null;
  }
  return out;
}
async function landsat(bb, from, to) {
  const j = await json(PC + "/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    collections: ["landsat-c2-l2"], bbox: bb, datetime: from + "/" + to, limit: 200, query: { platform: { in: ["landsat-8", "landsat-9"] } } }) });
  return (j.features || []).map((f) => ({ id: String(f.id).slice(0, 80), t: Date.parse(f.properties && f.properties.datetime), bb: bbOf(f), sat: String(f.properties.platform) })).filter((x) => x.t && x.bb);
}
// scenes of one sensor and satellite within GROUP_S of each other are one pass
export function group(items, sensor) {
  const passes = [];
  for (const it of items.slice().sort((a, b) => a.t - b.t)) {
    const p = passes.find((q) => q.sat === it.sat && it.t - q.t1 <= GROUP_S * 1000);
    if (p) { if (!p.items.some((x) => x.id === it.id)) p.items.push({ id: it.id, t: it.t, bb: it.bb }); p.t1 = Math.max(p.t1, it.t); continue; }
    passes.push({ key: sensor + ":" + it.sat + ":" + new Date(it.t).toISOString().slice(0, 16), sensor, sat: it.sat, t0: it.t, t1: it.t, items: [{ id: it.id, t: it.t, bb: it.bb }] });
  }
  return passes;
}
const union = (bbs) => [Math.min(...bbs.map((b) => b[0])), Math.min(...bbs.map((b) => b[1])), Math.max(...bbs.map((b) => b[2])), Math.max(...bbs.map((b) => b[3]))];
const clip = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

const ghH = () => (process.env.GITHUB_TOKEN ? { authorization: "Bearer " + process.env.GITHUB_TOKEN } : {});
const partsOf = (j, repo) => (j.assets || []).map((a) => a.browser_download_url).filter((u) => typeof u === "string" && u.startsWith("https://github.com/" + repo + "/releases/download/") && /\.tar\.a[a-z]$/.test(u)).sort();
// the day's release files; the usual tag first, then the year's release list (older years used other tag endings)
async function dayAssets(d) {
  const repo = HIST + d.slice(0, 4), tag = "v" + d.replace(/-/g, ".") + "-planes-readsb-prod-0";
  try { const u = partsOf(await json("https://api.github.com/repos/" + repo + "/releases/tags/" + tag, { headers: ghH() }, 2), repo); if (u.length) return u; } catch (e) { /* not that tag */ }
  for (let page = 1; page <= 5; page++) {
    let list; try { list = await json("https://api.github.com/repos/" + repo + "/releases?per_page=100&page=" + page, { headers: ghH() }, 2); } catch (e) { return null; }
    if (!Array.isArray(list) || !list.length) return null;
    const hit = list.find((r) => typeof r.tag_name === "string" && r.tag_name.startsWith("v" + d.replace(/-/g, ".") + "-planes-readsb-prod"));
    if (hit) { const u = partsOf(hit, repo); return u.length ? u : null; }
  }
  return null;
}
// one day's history cut around the windows in spec -> {key: [aircraft]} or null (with the reason in err)
function cutDay(urls, spec, outDir) {
  const tmp = fs.mkdtempSync(path.join(outDir, ".x-")), sp = path.join(tmp, "spec.json"), op = path.join(tmp, "out.json");
  fs.writeFileSync(sp, JSON.stringify(spec));
  // downloaded to disk first, then read: a streamed curl | python broke once on this 3.4 GB file (aircraft thread, 15 Dec).
  // URLs come from the release listing (checked to be adsb.lol's release files); passed as arguments, never shell text
  const script = 'x="$1"; s="$2"; o="$3"; d="$4"; shift 4; set -o pipefail; i=0; for u in "$@"; do i=$((i+1)); curl -sfL --retry 3 --max-time 1500 -o "$d/part$(printf %02d $i)" "$u" || exit 7; done; cat "$d"/part* | python3 -I "$x" "$s" "$o"; r=$?; rm -f "$d"/part*; exit $r';
  const r = spawnSync("bash", ["-c", script, "satpass", path.resolve("tools/satpass_extract.py"), sp, op, tmp, ...urls], { stdio: ["ignore", "inherit", "inherit"], timeout: 40 * 60000 });
  let got = null;
  try { if (r.status === 0) got = JSON.parse(fs.readFileSync(op, "utf8")); } catch (e) { got = null; }
  fs.rmSync(tmp, { recursive: true, force: true });
  return { got, err: got ? "" : (r.status === 7 ? "downloading" : "reading") + " the day from adsb.lol failed (exit " + r.status + ")" };
}

// On demand (netlify/functions/osap-satpass.mjs -> satpass-request.yml): one pass anywhere, any day adsb.lol has published.
// SATPASS_RID and SATPASS_REQ come from the workflow inputs and are checked again here. Writes <out>/one.json, the single result;
// --merge then adds it to the newest published satpass-req.json just before the push (two jobs can run at once).
async function request(outDir) {
  const rid = String(process.env.SATPASS_RID || "");
  if (!/^[a-f0-9]{12}$/.test(rid)) throw new Error("bad request id");
  const r = checkRequest(JSON.parse(process.env.SATPASS_REQ || "null"));
  const ts = r.items.map((i) => i.t), urls = await dayAssets(r.day);
  let ac = null, why = "";
  if (!urls) why = "adsb.lol has no history file for " + r.day;
  else {
    const { got, err } = cutDay(urls, [{ key: rid, t0: Math.floor(Math.min(...ts) / 1000) - 60, t1: Math.ceil(Math.max(...ts) / 1000) + 60, bb: r.bb }], outDir);
    if (got && Array.isArray(got[rid])) ac = got[rid]; else why = err;
  }
  fs.writeFileSync(path.join(outDir, "one.json"), JSON.stringify({ rid, r, ac, why }));
  console.log("satpass request: " + (ac ? ac.length + " aircraft" : "failed: " + why));
  // the result (with why) is published first; then the job's last step turns it FAILED
  if (!ac && process.env.SATPASS_FAILED_MARK) fs.writeFileSync(process.env.SATPASS_FAILED_MARK, why);
}
// Just before a push: <out> gets the newest published files (<cur>, opened) for whatever this run did not make, and
// satpass-req.json = the published one plus this run's request result (<one>, or "-" for none).
export function mergeReq(one, curDir, outDir) {
  for (const f of ["satpass-tw.json", "satpass-gulf.json", "satpass-proof.json"]) {
    if (!fs.existsSync(path.join(outDir, f))) try { fs.copyFileSync(path.join(curDir, f), path.join(outDir, f)); } catch (e) { /* none published yet */ }
  }
  let cur = null; try { cur = JSON.parse(fs.readFileSync(path.join(curDir, "satpass-req.json"), "utf8")); } catch (e) { /* none yet */ }
  if (one && one !== "-") { const o = JSON.parse(fs.readFileSync(one, "utf8")); cur = addResult(cur, o.rid, o.r, o.ac, o.why); }
  if (cur) fs.writeFileSync(path.join(outDir, "satpass-req.json"), JSON.stringify(cur));
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--merge") return mergeReq(args[1], args[2], args[3]);
  if (args[0] === "--request") { fs.mkdirSync(args[1], { recursive: true }); return request(args[1]); }
  const [prevDir, outDir] = args;
  if (!prevDir || !outDir) { console.error("usage: node tools/satpass_adsb.mjs <prev dir> <out dir> | --request <out dir> | --merge <one.json|-> <published dir> <out dir>"); process.exit(2); }
  fs.mkdirSync(outDir, { recursive: true });
  const now = Date.now(), today = day(now), state = {};
  for (const [a, A] of Object.entries(AREAS)) {
    let prev = { passes: [] };
    try { prev = JSON.parse(fs.readFileSync(path.join(prevDir, "satpass-" + a + ".json"), "utf8")); } catch (e) { /* first run, or sealed for another key */ }
    const known = new Map((prev.passes || []).map((p) => [p.key, p]));
    const iso = (d) => new Date(now - d * 864e5).toISOString().slice(0, 19) + "Z", to = new Date(now).toISOString().slice(0, 19) + "Z";
    let listed = [];
    try { listed = listed.concat(group(await sentinel2(A.bb, iso(KEEP_S2_DAYS), to), "s2")); } catch (e) { console.log("satpass: " + a + " Sentinel-2 list failed: " + e.message); }
    try { listed = listed.concat(group(await landsat(A.bb, iso(KEEP_LS_DAYS), to), "landsat")); } catch (e) { console.log("satpass: " + a + " Landsat list failed: " + e.message); }
    // keep what we already have (a listing failure must not drop history), add what is new
    for (const p of listed) { const k = known.get(p.key); if (!k) known.set(p.key, { ...p, state: "waiting" }); else if (k.state !== "done") known.set(p.key, { ...p, state: k.state, why: k.why }); }
    const keep = [...known.values()].filter((p) => now - p.t0 <= (p.sensor === "landsat" ? KEEP_LS_DAYS : KEEP_S2_DAYS) * 864e5);
    state[a] = keep.sort((x, y) => y.t0 - x.t0);
  }
  // days still to fetch, newest first; today's file is never out yet
  const days = [...new Set(Object.values(state).flat().filter((p) => p.state !== "done" && day(p.t0) < today).map((p) => day(p.t0)))].sort().reverse();
  let fetched = 0;
  for (const d of days) {
    if (fetched >= MAX_DAYS) break;
    const urls = await dayAssets(d);
    const mine = Object.entries(state).flatMap(([a, ps]) => ps.filter((p) => p.state !== "done" && day(p.t0) === d).map((p) => ({ a, p })));
    if (!urls) { mine.forEach(({ p }) => { p.state = "waiting"; p.why = "adsb.lol has not published " + d + " yet"; }); continue; }
    fetched++;
    const spec = mine.map(({ a, p }) => ({ key: p.key, t0: Math.floor(p.t0 / 1000) - 60, t1: Math.ceil(p.t1 / 1000) + 60, bb: clip(union(p.items.map((i) => i.bb)), AREAS[a].bb) }));
    const { got, err } = cutDay(urls, spec, outDir);
    for (const { p } of mine) {
      if (got && Array.isArray(got[p.key])) { p.state = "done"; p.ac = got[p.key]; delete p.why; }
      else { p.state = "failed"; p.why = err; }
    }
  }
  for (const [a, ps] of Object.entries(state)) {
    const done = ps.filter((p) => p.state === "done");
    fs.writeFileSync(path.join(outDir, "satpass-" + a + ".json"), JSON.stringify({ rules: RULES, area: a, name: AREAS[a].name, bb: AREAS[a].bb, at: new Date(now).toISOString(),
      credit: "Aircraft positions: adsb.lol (Open Database License)", passes: ps }));
    console.log("satpass: " + a + " " + ps.length + " passes, " + done.length + " with broadcasts (" + done.reduce((n, p) => n + p.ac.length, 0) + " aircraft), " + (ps.length - done.length) + " waiting");
  }
}
if (import.meta.url === "file://" + path.resolve(process.argv[1] || "")) main().catch((e) => { console.error("satpass: " + (e && e.message || e)); process.exit(1); });
