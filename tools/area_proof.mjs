// Planted case for area change alerts (a push watch on a drawn area or "Around a city or place", checked by
// tools/push_watches.mjs through window.OSAP_WATCH.matches): proves that today's page and rule still catch a new report inside a
// watched area, and still leave out one outside it. CEO rules 16 Dec 2026, item 1: every detector gets a known positive replayed
// through the REAL rule on a schedule, and no flag means the job goes red, because a quiet area cannot be told from a broken
// area check otherwise.
//
// What is replayed (tools/area_proof_case.json): constructed reports, dated a few minutes before the run (one 9 days old), are
// laid into the country's news file inside a headless copy of the page, opened exactly as the push check opens it
// (index.html?watchscan=1, network cut off; tools/flash_proof.mjs runPage). Two watches are then asked on that one page:
//   - a whole-country watch, which must match the inside and the outside report (so the page did load them), and
//   - the area watch (a 64-point circle, as the Watch dialog draws a place), which must match the inside report, must NOT match
//     the outside one, and must NOT match the 9-day-old inside one (a watch only looks at the last 7 days).
// The negatives keep the proof honest the other way: an area check that lets everything through would also "fire".
//
// Area alerts are not a locked feature; the case and the result are public and name no real person. Nothing is sent and nothing
// is written to data/ except the result file: the planted items exist only inside the headless page.
//
//   node tools/area_proof.mjs [case.json] [out.json]
//     prints one line per check, writes the result to out.json when given (keeping that file's last_ok when this run fails),
//     exits 1 when the case did not fire as it should.
// Result (osap-area-proof/1): { schema, at, case, ok, last_ok, checks: [{ ok, what }], ms }. .github/workflows/proof-area.yml
// runs it every day and commits it as data/live/area-proof.json; the Push to phone panel of an area watch (assets/osap-push.js)
// shows "Area alerts last proved able to fire on <day>", or in red that the self-test failed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { plantItem, runPage, lastOk as lastOkOf } from "./flash_proof.mjs";

export const SCHEMA = "osap-area-proof/1", CASE_SCHEMA = "osap-area-proof-case/1";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const okLL = (g) => g && isFinite(g.la) && isFinite(g.lo) && Math.abs(g.la) <= 90 && Math.abs(g.lo) <= 180;

/** The case file, checked. Throws when it is not one. */
export function readCase(fx) {
  if (!fx || fx.schema !== CASE_SCHEMA || !/^[a-z]{2}$/.test(fx.cc || "")) throw new Error("not an area planted case file");
  const a = fx.area;
  if (!a || !Array.isArray(a.c) || !okLL({ la: a.c[0], lo: a.c[1] }) || !(a.km > 0 && a.km <= 100)) throw new Error("the case needs an area: c [lat, lon] and km (2 to 100)");
  for (const k of ["inside", "outside", "stale"]) {
    if (!Array.isArray(fx[k]) || !fx[k].length) throw new Error(`the case needs at least one ${k} report`);
    if (!fx[k].every((p) => p.title && okLL(p.geo))) throw new Error(`every ${k} report needs a title and a geo (la, lo)`);
  }
  const P = circle(a.c, a.km);
  if (!fx.inside.every((p) => inPoly(p.geo.la, p.geo.lo, P)) || !fx.stale.every((p) => inPoly(p.geo.la, p.geo.lo, P))) throw new Error("an inside or stale report lies outside the area");
  if (fx.outside.some((p) => inPoly(p.geo.la, p.geo.lo, P))) throw new Error("an outside report lies inside the area");
  if (!fx.stale.every((p) => p.ago > 8 * 1440)) throw new Error("a stale report must be more than 8 days old (the watch looks at 7)");
  if (!fx.inside.concat(fx.outside).every((p) => p.ago == null || p.ago < 600)) throw new Error("inside and outside reports must be new (under 10 hours)");
  return fx;
}

/** The area as the Watch dialog stores a place: a 64-point circle of [lat, lon], km round c */
export function circle(c, km, n = 64) {
  const out = [], la = c[0] * Math.PI / 180, d = km / 6371.0088;
  for (let i = 0; i < n; i++) {
    const b = (2 * Math.PI * i) / n, la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    const lo2 = c[1] * Math.PI / 180 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    out.push([Math.round(la2 * 180 / Math.PI * 1e5) / 1e5, Math.round(((lo2 * 180 / Math.PI + 540) % 360 - 180) * 1e5) / 1e5]);
  }
  return out;
}
/** the page's own point-in-polygon rule (index.html inPoly), for checking the case file */
export function inPoly(lat, lon, P) {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const yi = P[i][0], xi = P[i][1], yj = P[j][0], xj = P[j][1];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The news items to lay into the country's file, by kind */
export function plantedItems(fx, now = Date.now()) {
  const kind = (k) => fx[k].map((p, i) => plantItem(p, `area-${k}/${i}`, null, now));
  return { inside: kind("inside"), outside: kind("outside"), stale: kind("stale") };
}
/** the two watches asked on the page: [whole country, the area] */
export function watchesFor(fx) {
  return [{ layers: [], kw: [], minSev: 1 }, { area: circle(fx.area.c, fx.area.km), layers: [], kw: [], minSev: 1 }];
}

/** Judge what the page matched. lists: [whole-country matches, area matches]; planted: plantedItems(). Returns { ok, checks } */
export function judge(lists, planted) {
  const checks = [], add = (ok, what) => checks.push({ ok: !!ok, what });
  const [all, area] = (lists || []).map((l) => new Set((l || []).map((m) => m.url)));
  const has = (set, items) => items.filter((it) => set && set.has(it.link)).length;
  const { inside, outside, stale } = planted;
  add(has(all, inside) === inside.length && has(all, outside) === outside.length,
    `the page loaded the planted reports: a whole-country watch matched ${has(all, inside) + has(all, outside)} of ${inside.length + outside.length}`);
  add(has(area, inside) === inside.length, `the area watch caught the new report inside the area (${has(area, inside)} of ${inside.length})`);
  add(has(area, outside) === 0, `the area watch left out the report outside the area (${has(area, outside)} let through)`);
  add(has(area, stale) === 0, `the area watch left out the report older than its 7 days (${has(area, stale)} let through)`);
  return { ok: checks.every((c) => c.ok), checks };
}

export const lastOk = (res, prev) => lastOkOf(res, prev && prev.schema === SCHEMA ? { ...prev, schema: "osap-flash-proof/1" } : null);

const safeJson = (t) => { try { return JSON.parse(t); } catch (e) { return null; } };
async function main() {
  const [casePath = path.join(HERE, "area_proof_case.json"), outPath] = process.argv.slice(2);
  const t0 = Date.now(), res = { schema: SCHEMA, at: new Date().toISOString(), case: null, ok: false, checks: [] };
  try {
    const fx = readCase(JSON.parse(fs.readFileSync(casePath, "utf8")));
    res.case = fx.id;
    const pl = plantedItems(fx);
    // one page, the planted items laid in as positives (runPage lays every item in the same way)
    const lists = await runPage(fx, { pos: pl.inside.concat(pl.outside, pl.stale), neg: [] }, undefined, watchesFor(fx));
    Object.assign(res, judge(lists, pl));
  } catch (e) { res.checks.push({ ok: false, what: "could not run the case: " + String(e.message || e).split("\n")[0] }); }
  res.ms = Date.now() - t0;
  res.last_ok = lastOk(res, outPath && fs.existsSync(outPath) ? safeJson(fs.readFileSync(outPath, "utf8")) : null);
  if (outPath) fs.writeFileSync(outPath, JSON.stringify(res, null, 1) + "\n");
  for (const c of res.checks) console.log(`area proof: ${c.ok ? "ok  " : "FAIL"} ${c.what}`);
  console.log(`area proof: ${res.ok ? "FIRED" : "DID NOT FIRE as it should"} (${res.case || "no case"}, ${(res.ms / 1000).toFixed(1)} s); last proved able to fire ${res.last_ok || "never"}`);
  process.exit(res.ok ? 0 : 1);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
