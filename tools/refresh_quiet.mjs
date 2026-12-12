// "Nobody's reporting this" (tools/quiet_lib.mjs has the rules, quiet-v1). Run by .github/workflows/refresh-quiet.yml every
// 3 hours, or by hand with Node 20+ from the repo root:  node tools/refresh_quiet.mjs <out dir>
// Reads (all public, no key):
//   NASA FIRMS VIIRS open active-fire files (last 24 h from three satellites; the 7-day file from NOAA-20 for standing heat)
//   data/live/gnss/latest.json and the daily files before it (GPS interference, on main)
//   live-rfi/rfi.json, live-ais/darkships.json, live-air/dark.json (OSAP's own published layers, raw.githubusercontent.com)
//   data/live/quakes.js (USGS), data/live/outages.js (IODA), data/live/news-index/<day>.js (the last QUIET_DAYS days of headlines)
//   GeoNames cities15000 + admin1CodesASCII (CC BY 4.0), for the town and region names round each place
//   [prev dir]/heat-days.json.gz (this job's own state from its last run: which 0.1-degree cells had heat on which day, 30 days)
// Writes <out>/quiet.json (fetched by assets/osap-quiet.js) and <out>/heat-days.json.gz. Rebuildable at any time: without the
// state, a run seeds it from the FIRMS 7-day file.
// Logs carry counts only, never a headline. A source that fails is listed in "sources" with its error and the build goes on
// without it (fewer signals can only mean fewer listings, never a wrong one).
// Usage: node tools/refresh_quiet.mjs <out dir> [prev dir]
// Env: QUIET_RAW (base for the live branches), QUIET_NOW (ISO time, for tests), QUIET_DAYS (4), QUIET_FIXTURES (dir with
//   firms-24h.csv, firms-7d.csv, rfi.json, darkships.json, dark.json, cities.txt, admin1.txt instead of the network, for tests)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import os from "node:os";
import zlib from "node:zlib";
import { parseFirms } from "./sensor_lib.mjs";
import { level } from "./gnss.mjs";
import { ccsAt, ccFromA2, COUNTRIES } from "./geo_cc.mjs";
import * as Q from "./quiet_lib.mjs";
import { isSealed, open as openSealed } from "./seal_lib.mjs";
import { loadOwnerPriv, OWNER_PUB } from "./seal_owner.mjs";

const OUT = process.argv[2] || "/tmp/quiet";
const RAW = process.env.QUIET_RAW || "https://raw.githubusercontent.com/01shane89-jpg/axiom-apsap";
const NOW = process.env.QUIET_NOW ? Date.parse(process.env.QUIET_NOW) : Date.now();
const DAYS = Math.max(1, +(process.env.QUIET_DAYS || 4));
const FX = process.env.QUIET_FIXTURES || "";
const UA = "AXIOM-OSAP/1.0 (situational awareness; quiet-v1)";
const FIRMS = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/";
const sources = [];

async function get(url, ms = 120000) {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return Buffer.from(await r.arrayBuffer());
}
// The inputs are owner-only (tools/locked.mjs): their jobs seal them, so a sealed file is opened with the OSAP_OWNER_KEY secret.
// Without the key a sealed input counts as missing (never read as ciphertext). The key is never printed.
const PRIV = await loadOwnerPriv(process.env.OSAP_OWNER_KEY).catch(() => null);
async function plain(buf) {
  if (!buf || !isSealed(buf.subarray(0, 32).toString("latin1"))) return buf;
  if (!PRIV) throw new Error("sealed for the owner; OSAP_OWNER_KEY not set");
  return Buffer.from(await openSealed(buf.toString("utf8"), PRIV, OWNER_PUB));
}
async function src(name, fn, fx) {
  try {
    const v = await plain(FX && fx ? fs.readFileSync(path.join(FX, fx)) : await fn());
    sources.push({ name, ok: true }); return v;
  } catch (e) { sources.push({ name, ok: false, error: String(e.message || e).slice(0, 120) }); return null; }
}
const json = (b) => (b ? JSON.parse(b.toString("utf8")) : null);
// window.X = {...}; or window.X = window.X || {}; window.X["key"] = [...];
const HEAD = /^(?:window\.\w+\s*=\s*window\.\w+\s*\|\|\s*\{\};?\s*)?window\.\w+(?:\["[^"]+"\])?\s*=\s*/;
const readJs = (f) => { try { const t = fs.readFileSync(f, "utf8"), m = t.match(HEAD); return JSON.parse(t.slice(m ? m[0].length : t.indexOf("=") + 1).trim().replace(/;\s*$/, "")); } catch (e) { return null; } };

// --- signals
// heat history (the job's own state, from the previous run on the live branch; a first run seeds it from the 7-day file)
const PREV = process.argv[3] || "";
let hist = {};
try { hist = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(PREV, "heat-days.json.gz"))).toString("utf8")).days || {}; } catch (e) { hist = {}; }
let fresh = [], older = [];
for (const [sat, dir, code] of [["NOAA-21", "noaa-21-viirs-c2", "J2"], ["NOAA-20", "noaa-20-viirs-c2", "J1"], ["Suomi NPP", "suomi-npp-viirs-c2", "SUOMI"]]) {
  const b = await src("FIRMS " + sat + " 24 h", () => get(FIRMS + dir + "/csv/" + code + "_VIIRS_C2_Global_24h.csv"), sat === "NOAA-20" ? "firms-24h.csv" : null);
  if (b) fresh = fresh.concat(parseFirms(b.toString("utf8"), sat));
}
if (Object.keys(hist).length < 3) {
  const b = await src("FIRMS NOAA-20 7 days (first run: standing heat)", () => get(FIRMS + "noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_7d.csv", 240000), "firms-7d.csv");
  if (b) older = parseFirms(b.toString("utf8"), "NOAA-20");
}
Q.addHeatHistory(hist, older.concat(fresh), NOW);
const gdir = "data/live/gnss";
const gread = async (f) => { try { return JSON.parse((await plain(fs.readFileSync(path.join(gdir, f)))).toString("utf8")); } catch (e) { return null; } };
const glatest = await gread("latest.json");
const gdays = [];
if (fs.existsSync(gdir)) for (const f of fs.readdirSync(gdir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse()
  .filter((f) => !glatest || f.slice(0, 10) < String(glatest.from || "").slice(0, 10)).slice(0, 7)) { const g = await gread(f); if (g) gdays.push(g); }
sources.push({ name: "GPS interference (OSAP gnss)", ok: !!glatest, days: gdays.length });
const rfi = json(await src("Possible radar emitters (OSAP rfi-v1)", () => get(RAW + "/live-rfi/rfi.json"), "rfi.json"));
const ships = json(await src("Dark ships (OSAP dark-v1, Open Waters AIS)", () => get(RAW + "/live-ais/darkships.json"), "darkships.json"));
// the ships layer is off in the sold version (darkships.json "off"): it answered, but it watched nothing, so it is not a working sensor
const shipsOff = !!(ships && ships.off);
if (shipsOff) { const s = sources.find((x) => /^Dark ships/.test(x.name)); if (s) Object.assign(s, { ok: false, off: ships.off.why || "off" }); }
const planes = json(await src("Aircraft gone quiet (OSAP airdark-v1)", () => get(RAW + "/live-air/dark.json"), "dark.json"));
const quakes = readJs("data/live/quakes.js"), ioda = readJs("data/live/outages.js");
sources.push({ name: "USGS seismic events", ok: !!quakes }, { name: "IODA internet outages", ok: !!ioda });

// --- towns and regions (GeoNames)
async function unzipText(buf, member) {
  const tmp = path.join(os.tmpdir(), "osap-quiet-" + member + ".zip"); fs.writeFileSync(tmp, buf);
  const r = spawnSync("unzip", ["-p", tmp, member], { maxBuffer: 128e6 });
  if (!r.stdout || !r.stdout.length) throw new Error("unzip failed"); return r.stdout.toString("utf8");
}
const citiesTxt = FX ? fs.readFileSync(path.join(FX, "cities.txt"), "utf8")
  : await unzipText(await get("https://download.geonames.org/export/dump/cities15000.zip"), "cities15000.txt");
const admTxt = FX ? fs.readFileSync(path.join(FX, "admin1.txt"), "utf8") : (await get("https://download.geonames.org/export/dump/admin1CodesASCII.txt")).toString("utf8");
const towns = [], rsum = {};
// other spellings: only words of letters (any script) of 3+ characters, not all-capital codes (airport and post codes), at most 25
const altOk = (s) => s.length >= 3 && s.length <= 40 && /^[\p{L}][\p{L}\p{M}' .-]*$/u.test(s) && !/^[A-Z]{2,5}$/.test(s);
for (const line of citiesTxt.split("\n")) {
  const f = line.split("\t"); if (f.length < 15) continue;
  const t = { name: f[1], lat: +f[4], lon: +f[5], pop: +f[14] || 0, a1: f[10] ? f[8] + "." + f[10] : "",
    alt: [...new Set([f[2], ...String(f[3] || "").split(",")])].filter((s) => s && s !== f[1] && altOk(s)).slice(0, 25) };
  towns.push(t);
  if (t.a1) { const g = (rsum[t.a1] = rsum[t.a1] || { w: 0, la: 0, lo: 0 }), w = Math.max(t.pop, 1); g.w += w; g.la += t.lat * w; g.lo += t.lon * w; }
}
const regions = new Map(), regByCc = {};
const fold = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+(province|region|governorate|state|oblast|district|division|prefecture|department|county|krai|kray|republic of|republic)$/, "").trim();
for (const line of admTxt.split("\n")) {
  const f = line.split("\t"); if (f.length < 3) continue;
  const g = rsum[f[0]]; regions.set(f[0], { name: f[1] });
  const cc = ccFromA2(f[0].split(".")[0]); if (!cc || !g) continue;
  const p = { la: g.la / g.w, lo: g.lo / g.w };
  (regByCc[cc] = regByCc[cc] || new Map()).set(fold(f[1]), p).set(fold(f[2]), p);
}
const regionAt = (cc, name) => regByCc[cc]?.get(fold(name)) || null;
const countryName = (cc) => COUNTRIES.find((c) => c.id === cc)?.name || "";

const sigs = [
  ...Q.heatSignals(fresh, hist, NOW),
  ...Q.gpsSignals(glatest, gdays, level),
  ...Q.emitterSignals(rfi, NOW),
  ...Q.shipSignals(ships, NOW),
  ...Q.planeSignals(planes, NOW),
  ...Q.blastSignals(quakes, NOW),
  ...Q.outageSignals(ioda, NOW, regionAt, countryName),
];

// --- headlines (the pool's rows over the last DAYS days)
const ixDir = "data/live/news-index", headlines = [];
for (let d = 0; d < DAYS; d++) {
  const day = new Date(NOW - d * 864e5).toISOString().slice(0, 10), rows = readJs(path.join(ixDir, day + ".js"));
  if (Array.isArray(rows)) for (const r of rows) if (Array.isArray(r)) headlines.push(r);
}

const countryNames = new Set(COUNTRIES.flatMap((c) => [c.name, c.ne]).filter(Boolean).map((n) => n.toLowerCase()));
const body = Q.build({ sigs, towns, regions, headlines, countryNames, ccAt: (la, lo) => ccsAt(la, lo, 0.5), now: NOW,
  sources: sources.concat([{ name: "GeoNames towns (CC BY 4.0)", ok: towns.length > 1000, rows: towns.length }]) });
body.credit = "Signals: NASA FIRMS (VIIRS), USGS, IODA, " + (shipsOff ? "" : "Open Waters AIS, ") + "adsb.fi / adsb.lol, Contains modified Copernicus Sentinel data. Places: GeoNames (CC BY 4.0).";
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "quiet.json"), JSON.stringify(body));
fs.writeFileSync(path.join(OUT, "heat-days.json.gz"), zlib.gzipSync(JSON.stringify({ schema: "osap-quiet-heat/1", days: hist })));
console.log("quiet-v1: signals " + JSON.stringify(body.signals) + "; headlines " + headlines.length + "; listed " + body.items.length +
  " (" + body.unreported + " with no headline naming the area); sources ok " + sources.filter((s) => s.ok).length + "/" + sources.length);
