// Push watches: shared rules for tools/push_admin.mjs (adds or stops a watch from a GitHub issue) and tools/push_watches.mjs
// (checks the watches after each refresh and sends new matches through ntfy.sh).
// A push watch is the same watch the app keeps in the browser (area, categories, severity, words) plus the ntfy channel ("topic")
// the phone subscribes to. The list is data/push/watches.json in this public repository, so nothing secret may go in it.
import { subOk } from "./webpush.mjs";
import fs from "node:fs";
import { createRequire } from "node:module";
import { tzOk } from "./push_brief.mjs";
// the app's own Boolean parser (assets/osap-boolq.js), so a push watch is read exactly as the page reads it
const BOOLQ = createRequire(import.meta.url)("../assets/osap-boolq.js");

export const FILE = "data/push/watches.json";
export const MAX_WATCHES = 25, MAX_AREA_POINTS = 150, MAX_WORDS = 20, MAX_LAYERS = 30, MAX_COUNTRIES = 20;   // MAX_COUNTRIES: as assets/osap-regions.js MAX

// The push watches now live on OSAP's server (netlify/functions/osap-push.mjs), not in this public repository. In the refresh
// job (with "permissions: id-token: write") the list is fetched with a GitHub Actions OIDC token for audience "osap-push",
// which the server checks came from this repository's main branch: no shared secret. Each watch is checked with validate()
// before use. Outside Actions (tests, a run by hand) the local file FILE is read, if there is one.
export const PUSH_API = process.env.PUSH_API || "https://osap.axiom-intelligence-systems.com/api/osap-push";
// this job's GitHub Actions OIDC token for OSAP's server (audience osap-push), kept 4 minutes (GitHub's last about 5)
let tokCache = null, tokAt = 0;
export async function actionsToken() {
  if (tokCache && Date.now() - tokAt < 240e3) return tokCache;
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL, rt = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!url || !rt) throw new Error("no Actions token");
  const t = await fetch(url + (url.includes("?") ? "&" : "?") + "audience=osap-push", { headers: { authorization: "Bearer " + rt }, signal: AbortSignal.timeout(15000) }).then((r) => r.json());
  if (!t || !t.value) throw new Error("no Actions token");
  tokCache = t.value; tokAt = Date.now();
  return tokCache;
}
export const WEBPUSH_API = process.env.WEBPUSH_API || "https://osap.axiom-intelligence-systems.com/api/osap-webpush";
// Where an alert's link opens OSAP: the company's own address. Until 2026-12-22 every alert opened the old github.io copy, which
// names a personal account in the address bar and sends the reader on through two more addresses before the story.
export const LIVE = "https://osap.axiom-intelligence-systems.com/";
/** The same link for OSAP's own notifications: relative to the installed app ("./?wopen=...#ph/timeline"). A service worker from
    before 2026-12-22 only knows the two old addresses and opens the front page for any other, but every version follows "./". */
export function appLink(u) { const s = String(u || ""); return s.startsWith(LIVE) ? "./" + s.slice(LIVE.length) : s; }
export async function fetchList() {
  // PUSH_LIST: a local test list (the flash loop's test run on a feature branch), checked like the server's; never set on main
  if (process.env.PUSH_LIST) {
    const o = JSON.parse(fs.readFileSync(process.env.PUSH_LIST, "utf8")), watches = [];
    for (const w of (o && Array.isArray(o.watches) ? o.watches : [])) { const v = validate(w); if (v.watch) watches.push(v.watch); else console.log("push: skipped a test watch that does not check:", v.error); }
    return { v: 1, watches };
  }
  if (!process.env.ACTIONS_ID_TOKEN_REQUEST_URL || !process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) return readList();
  const r = await fetch(PUSH_API, { headers: { authorization: "Bearer " + (await actionsToken()), "x-osap-caller": "actions" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("push list " + r.status);
  const o = await r.json();
  const watches = [];
  for (const w of (o && Array.isArray(o.watches) ? o.watches : [])) { const v = validate(w); if (v.watch) watches.push(v.watch); else console.log("push: skipped a watch that does not check:", v.error); }
  return { v: 1, watches };
}
export function readList() {
  try { const o = JSON.parse(fs.readFileSync(FILE, "utf8")); if (o && Array.isArray(o.watches)) return o; } catch (e) {}
  return { v: 1, watches: [] };
}
export function writeList(o) {
  o.v = 1;
  o.watches.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  fs.mkdirSync("data/push", { recursive: true });
  // one watch per line, so a change reads as one line in the history
  fs.writeFileSync(FILE, '{"v":1,"watches":[' + (o.watches.length ? "\n" + o.watches.map((w) => JSON.stringify(w)).join(",\n") + "\n" : "") + "]}\n");
}
function cleanText(s, n) { return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n); }
export function countryOk(cc) { return typeof cc === "string" && /^[a-z]{2,3}$/.test(cc) && fs.existsSync(`data/live/news/${cc}.js`); }

/** every country a watch covers, its own first */
export const countriesOf = (w) => [w.cc, ...(w.also || [])];

/** one watch's matches from its countries' pages ({ cc: [match] }) as one list, each with its country; a story filed under two of
    them (same link, or same headline) is kept once, under the first */
export function joinCountries(w, parts) {
  const out = [], from = {};
  for (const cc of countriesOf(w)) for (const m of parts[cc] || []) {
    const ks = storyKeys(m);
    if (ks.some((k) => from[k] && from[k] !== cc)) continue;
    ks.forEach((k) => { from[k] = cc; });
    out.push({ ...m, cc });
  }
  return out;
}
export const storyKeys = (m) => [m.sk && "s:" + m.sk, m.th && "t:" + m.th].filter(Boolean);

// Checks one watch as sent from the app. Returns { watch } with only the known fields, cleaned, or { error } saying what is wrong.
export function validate(w) {
  if (!w || typeof w !== "object" || Array.isArray(w)) return { error: "no watch found" };
  const id = String(w.id || "");
  if (!/^w[a-z0-9-]{3,40}$/.test(id)) return { error: "the watch id is not one the app makes" };
  const topic = String(w.topic || "");
  if (!/^osap-[a-z0-9]{16,40}$/.test(topic)) return { error: "the ntfy channel name is not one the app makes" };
  if (!countryOk(w.cc)) return { error: "unknown country" };
  // an alert over several countries: w.cc is its own, w.also the others (assets/osap-regions.js)
  const also = w.also == null ? [] : Array.isArray(w.also) ? [...new Set(w.also)].filter((c) => c !== w.cc) : null;
  if (!also || also.length >= MAX_COUNTRIES || !also.every(countryOk)) return { error: `the other countries do not check (up to ${MAX_COUNTRIES} in one alert)` };
  const name = cleanText(w.name, 60) || w.cc.toUpperCase();
  let area = null;
  if (w.area != null) {
    if (!Array.isArray(w.area) || w.area.length < 3 || w.area.length > MAX_AREA_POINTS) return { error: `the area must have 3 to ${MAX_AREA_POINTS} points` };
    area = [];
    for (const p of w.area) {
      if (!Array.isArray(p) || p.length !== 2) return { error: "an area point is not [lat, lon]" };
      const la = +p[0], lo = +p[1];
      if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 360) return { error: "an area point is out of range" };
      area.push([Math.round(la * 1e4) / 1e4, Math.round(lo * 1e4) / 1e4]);
    }
  }
  const layers = Array.isArray(w.layers) ? w.layers.filter((x) => typeof x === "string" && /^[a-z0-9_-]{1,30}$/.test(x)).slice(0, MAX_LAYERS) : [];
  const kw = Array.isArray(w.kw) ? [...new Set(w.kw.map((x) => cleanText(x, 60)).filter(Boolean))].slice(0, MAX_WORDS) : [];
  let q;
  if (w.q != null && w.q !== "") {
    const c = BOOLQ.compile(cleanText(w.q, BOOLQ.MAX_LEN + 1));
    if (!c.ok) return { error: "the Boolean words do not read: " + c.err };
    q = c.q;
  }
  const minSev = [1, 2, 3].includes(+w.minSev) ? +w.minSev : 1;
  const conf = w.conf === "ied" ? "ied" : undefined;   // Deep South IED watch: only reports confirmed by an official source or corroborated
  // the plan of the account that keeps the watch (the server says it): the push job checks a Mid watch with Mid's data only
  const plan = w.plan === "mid" ? "mid" : "full";
  // the morning brief (tools/push_brief.mjs): the phone's time zone, and brief: false when the watch is left out of it
  const tz = tzOk(w.tz) ? w.tz : undefined, brief = w.brief === false ? false : undefined;
  // flash only: send only serious events carried by an official source or two or more sources (tools/flash_lib.mjs)
  const flash = w.flash === true || w.flash === 1;
  // OSAP's own notifications (tools/webpush.mjs): this device's push subscription; ntfy: false when the ntfy app is not wanted
  const wp = w.wp != null ? subOk(w.wp) : null;
  if (w.wp != null && !wp) return { error: "the device's notification subscription does not check" };
  const ntfy = wp && w.ntfy === false ? false : undefined;
  // a team claim watch (tools/team_watches.mjs, tools/claim_watch_lib.mjs): the push job compares the ledger, no area scan.
  // Only the server's team list makes these (osap-push.mjs strips kind from a personal watch).
  const claim = w.kind === "claim" && /^ldg-[0-9a-f]{12}$/.test(String(w.ledger || "")) && /^wc[0-9a-f]{8}-[0-9a-f]{12}$/.test(id)
    ? { kind: "claim", ledger: String(w.ledger), title: cleanText(w.title, 160) } : null;
  if (w.kind === "claim" && !claim) return { error: "a claim watch the server does not make" };
  return { watch: { id, ...(claim || {}), name, cc: w.cc, ...(also.length ? { also } : {}), area, layers, kw, ...(q ? { q } : {}), minSev, ...(conf ? { conf } : {}), topic, plan, ...(tz ? { tz } : {}), ...(brief === false ? { brief } : {}), ...(flash ? { flash: true } : {}), ...(wp ? { wp } : {}), ...(ntfy === false ? { ntfy } : {}) } };
}

// SILENT ZERO for alerts (9 Dec 2026 CEO brief, nightly audit 10 Dec): a push check can run green and still check nothing (its
// list unreadable, every page failing, one country's page failing run after run), and an empty phone then reads as a quiet area.
// STALE_H: hours a watch may go unchecked before the job goes red (a run every 15 to 35 minutes, so several misses in a row).
export const STALE_H = 6;
// -> { watch id: ms since it has gone unchecked } for the watches this run could not check (no matches list), keeping the first
//    miss time; a watch checked this run, or no longer on the list, drops out
export function missedFor(list, matches, prev, now) {
  const out = {};
  for (const w of list || []) if (!(matches && matches[w.id])) out[w.id] = prev && Number.isFinite(prev[w.id]) ? prev[w.id] : now;
  return out;
}
// -> reasons (plain lines, watch ids and counts only) the run counts as a silent zero; [] when the run did its job
export function silentZero(list, scan, miss, now, h = STALE_H) {
  const why = [];
  if (!list || !list.length) return why;
  const bad = (scan.failed || 0) + (scan.empty || 0);
  if (!scan.pages && bad) why.push(`no page could be checked (${scan.failed || 0} failed, ${scan.empty || 0} held no reports)`);
  const late = Object.entries(miss || {}).filter(([, t]) => now - t >= h * 36e5).map(([id]) => id);
  if (late.length) why.push(`${late.length} watch(es) unchecked for ${h}+ h: ${late.slice(0, 8).join(", ")}${late.length > 8 ? ", ..." : ""}`);
  return why;
}
