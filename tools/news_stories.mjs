// Story coverage (Today > Story coverage): which outlets carried each story, who owns them, where they are based, and the
// blindspots (tools/stories_lib.mjs). Reads the news pool's search index (data/live/news-index/<day>.js, tools/news_index.mjs)
// for the last 72 hours and writes one file per country, data/live/stories/<cc>.js (window.OSAP_STORIES), and a small summary,
// data/live/stories.js (window.OSAP_STORIESIX: each country's story and blindspot counts). Only headlines and links, which the
// pool already holds; never an outlet's text (tools/outlet_text.mjs). Rebuildable at any time from the pool; holds nothing of
// its own. No network. Run after tools/news_index.mjs.
// It also writes the story threads (tools/threads_lib.mjs, "Go deeper"): data/live/threads/<cc>.js (window.OSAP_THREADS), every
// headline of one event in layers, with the names it mentions and the other headlines (any country) that name them.
// And where every other report's trail is (tools/trails_lib.mjs), for Follow the trail: data/live/trails/<cc>.js (window.OSAP_TRAILS).
// And one trail a day (tools/trail_day.mjs), asked for only by pages kept on a device from before 2026-12-30: data/live/trail-day.js (window.OSAP_TRAIL_DAY).
// And the stories breaking now (tools/breaking_lib.mjs), for Today on every plan: data/live/breaking.js (window.OSAP_BREAKING).
//   STORIES_IX (default data/live/news-index), STORIES_OUT (default data/live/stories), THREADS_OUT (default data/live/threads),
//   STORIES_HOURS (default 72), STORIES_FACTCHECKS (default data/live/factchecks.js)
import fs from "node:fs";
import { outletBook, fromRow, buildCountry, ccsOfInstitutions, SCHEMA, HOURS } from "./stories_lib.mjs";
import { nameBook, connect, TSCHEMA, stems } from "./threads_lib.mjs";
import { prepChecks, factMatch, figures } from "./factcheck_lib.mjs";
import { ccsInText } from "./geo_cc.mjs";
import { compileRelevance } from "./topics_lib.mjs";
import { WW, PER_COUNTRY, worldStories, worldNews, mostReported } from "./world_lib.mjs";
import { dayTrail } from "./trail_day.mjs";
import { breakingFirst, spreadBreaking, BRULES, BR_WORLD } from "./breaking_lib.mjs";
import { loadPics, cachedPic } from "./news_pics.mjs";
import { dropWeakCapitalPin } from "./capital_pin.mjs";
import { placeStories } from "./story_place.mjs";
import { buildTrails, likeness, TRSCHEMA, keyOf, lookup } from "./trails_lib.mjs";

const IX = process.env.STORIES_IX || "data/live/news-index", OUT = process.env.STORIES_OUT || "data/live/stories";
const FC = process.env.STORIES_FACTCHECKS || "data/live/factchecks.js";
const TOUT = process.env.THREADS_OUT || (/stories\/?$/.test(OUT) ? OUT.replace(/stories\/?$/, "threads") : OUT.replace(/\/?$/, "-threads"));
const TROUT = process.env.TRAILS_OUT || TOUT.replace(/threads$/, "trails");
const DAY = process.env.TRAIL_DAY || (/stories\/?$/.test(OUT) ? OUT.replace(/stories\/?$/, "trail-day.js") : OUT.replace(/\/?$/, "-trail-day.js"));
const BRK = /stories\/?$/.test(OUT) ? OUT.replace(/stories\/?$/, "breaking.js") : OUT.replace(/\/?$/, "-breaking.js");
const H = Number(process.env.STORIES_HOURS || HOURS), END = process.env.STORIES_END ? Date.parse(process.env.STORIES_END) : Date.now();
const stamp = new Date(END).toISOString().slice(0, 16).replace("T", " ") + "Z";
const HEAD = /^(?:window\.\w+=window\.\w+\|\|\{\};)?window\.\w+(?:\["[^"]+"\])?=/;
const readJs = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.match(HEAD)[0].length).trim().replace(/;$/, "")); };
const t0 = Date.now();

if (!fs.existsSync(IX)) { console.error("stories: no news index (run tools/news_index.mjs first)"); process.exit(1); }
const fromDay = new Date(END - H * 36e5 - 864e5).toISOString().slice(0, 10);
const reps = [];
for (const f of fs.readdirSync(IX).filter((f) => /^\d{4}-\d{2}-\d{2}\.js$/.test(f) && f.slice(0, 10) >= fromDay).sort()) {
  let day; try { day = readJs(IX + "/" + f); } catch (e) { console.error("stories: unreadable", f, e.message); continue; }
  for (const r of Array.isArray(day) ? day : []) if (Array.isArray(r) && r[0] && r[5] && r[2]) reps.push(fromRow(r));
}
// countries each headline is filed under or names (an outlet elsewhere covering this country is filed under its own)
const by = new Map(), seen = new Map();
for (const r of reps) {
  const ccs = new Set(r.ccs.filter((c) => /^[a-z]{2,3}$/.test(c)));
  for (const c of ccsInText(r.title)) ccs.add(c);
  // or names one of its national bodies (CIA, Kremlin, MI5): filed under that country too, so its coverage counts them
  for (const c of ccsOfInstitutions(r.title)) ccs.add(c);
  if (ccs.has("jp")) ccs.add("oki");
  for (const c of ccs) { if (!by.has(c)) by.set(c, []); by.get(c).push(r); }
  // where each publisher's headlines are filed: a search result's publisher is placed where nearly all of them are
  const k = r.outlet.toLowerCase();
  if (!seen.has(k)) seen.set(k, new Map());
  for (const c of r.ccs) seen.get(k).set(c, (seen.get(k).get(c) || 0) + 1);
}
const feeds = JSON.parse(fs.readFileSync("tools/news_feeds.json", "utf8")).feeds;
const owners = JSON.parse(fs.readFileSync("tools/outlet_owners.json", "utf8"));
const book = outletBook(feeds, owners, seen);
// owners and parents from Wikidata (tools/refresh_outlet_facts.mjs), for each story's separate voices (tools/voices_lib.mjs);
// without the file, outlets fold by web domain only
let facts = null;
try { facts = readJs("data/outlet-facts.js").hosts || null; } catch (e) { console.error("stories: no outlet facts:", e.message); }
// country files the page may ask for: every country with news, so a request never fails
const want = new Set(by.keys());
for (const f of fs.existsSync("data/live/news") ? fs.readdirSync("data/live/news") : []) if (/^[a-z]{2,3}\.js$/.test(f)) want.add(f.slice(0, -3));
// World is built from every country's stories below, never from headlines filed under "ww"
want.delete(WW);
fs.mkdirSync(OUT, { recursive: true });
const written = new Set(), ix = {};
let nS = 0, nB = 0, nT = 0;
// names (people, bodies, places, systems) learnt from every headline in the window, for the threads' connections
const inWin = reps.filter((r) => { const t = Date.parse(r.date.slice(0, 16) + "Z"); return isFinite(t) && t >= END - H * 36e5 && t <= END + 14 * 36e5; });
const names = nameBook(inWin.map((r) => r.title));
const built = new Map(), parts = new Map();
const METHOD = "Headlines from the outlets OSAP reads, grouped into stories by their words; reports grouped together earlier in the day stay together while their words still fit the story. Many headlines are machine translated, so a story told in other words is missed: counts are a floor, and a blindspot means no matching headline was found, not that the story went unreported.";
const WMETHOD = "The stories carried by the most outlets in every country OSAP reads, worldwide (outlets in the last 24 hours count twice), with up to " + BR_WORLD + " stories that many outlets have only just started to report put first, one a country, each under its own country: at most " + PER_COUNTRY + " a country, sport and show business left out, a story filed under two countries kept once, a story whose lead is over a day old led by a newer headline when three or more outlets have joined, and stories only state media carried or no outlet at home carried left to that country's Blindspots. " + METHOD;
const TMETHOD = "The trail joins every headline that shares an event's distinctive words within a few days, sorts each into a part by its words, and lists the names outlets write with a capital letter. All of it is word matching by machine, not AI and not an analyst: a headline can be missed or wrongly joined, and two stories naming the same person are not shown to be linked. Officials' lines are their claims.";
for (const cc of [...want].sort()) {
  // a country's own name is no connection ("United States" in every US thread)
  const skipName = (x) => ccsInText(x).some((c) => c === cc || (cc === "oki" && c === "jp"));
  const c = buildCountry(cc, by.get(cc) || [], book, ccsInText, { end: END, hours: H, names, skipName, facts, trails: (p) => parts.set(cc, { ...p, like: likeness(p.R) }) });
  const b = c.stories.filter((s) => s.b).length;
  nS += c.stories.length; nB += b; nT += c.threads.length;
  ix[cc] = [c.stories.length, b, c.threads.length];
  built.set(cc, c);
}
// a story breaking in one country leads the other countries' pages that carry the same reports (tools/breaking_lib.mjs)
console.log(`stories: ${spreadBreaking(built)} stories marked breaking from another country's reports`);
// where each story is, from the headlines of the outlets on it (tools/story_place.mjs): s.pl, only when they agree. Read for each
// country's PLACED most carried stories, which hold every story Today and World lead with (all of them would add half a minute).
// Without the place names (GeoNames unreachable, or STORIES_PLACES=0 in the tests) stories simply carry none.
const PLACED = 15;
let ownAt = {};
if (process.env.STORIES_PLACES !== "0") try {
  const t1 = Date.now(), at = [];
  for (const [cc, c] of built) for (const s of [...c.stories].sort((a, b) => b.n - a.n).slice(0, PLACED)) at.push([cc, s]);
  const r = placeStories(at.map(([cc, s]) => [cc, s.src])); let n = 0;
  ownAt = r.own; r.pl.forEach((pl, i) => { if (pl) { at[i][1].pl = pl; n++; } });
  console.log(`stories: ${n} of ${at.length} placed by the outlets on them, ${Date.now() - t1} ms`);
} catch (e) { console.error("stories: no place names, stories left unplaced:", e.message); }
// connections: every headline in the window that names one of a thread's names, in any country, newest first
const all = [], linkAt = new Map();
for (const r of inWin) { if (linkAt.has(r.link)) continue; linkAt.set(r.link, all.length); all.push({ cc: r.ccs[0] || "", title: r.title, outlet: r.outlet, link: r.link, date: r.date, ms: Date.parse(r.date.slice(0, 16) + "Z"), thread: "" }); }
const want2 = new Set();
for (const [cc, c] of built) for (const t of c.threads) { t.names.forEach(([x]) => want2.add(x)); for (const row of t.rows) { const i = linkAt.get(row[5]); if (i != null && !all[i].thread) { all[i].thread = cc + ":" + t.id; all[i].cc = cc; } } }
const nix = new Map();
all.forEach((a, i) => { for (const x of names.find(a.title)) if (want2.has(x)) { if (!nix.has(x)) nix.set(x, []); nix.get(x).push(i); } });
const tbc = new Map([...built].map(([cc, c]) => [cc, c.threads]));
connect(tbc, all, nix, Math.max(40, Math.round(all.length * 0.005)));
// Check it (tools/factcheck_lib.mjs): published fact-checks whose words overlap each thread (data/live/factchecks.js, from
// tools/refresh_factchecks.mjs; none if that file is missing), and the figures its reports give differently
let checks = [], fcBy = new Map();
try { const fc = readJs(FC); checks = prepChecks(fc.items || [], names.find); fcBy = new Map((fc.feeds || []).map((f) => [f[0], f])); } catch (e) { console.error("stories: no fact-checks:", e.message); }
// the words that go with each name in at least 40% of the pool's headlines naming it (Jensen Huang: nvidia, ceo)
const ctxCache = new Map();
function ctxOf(x) {
  if (ctxCache.has(x)) return ctxCache.get(x);
  const hits = nix.get(x) || [], c = new Map();
  for (const i of hits) for (const w of stems(all[i].title)) c.set(w, (c.get(w) || 0) + 1);
  const out = hits.length >= 5 ? [...c].filter(([, n]) => n >= hits.length * 0.4).map(([w]) => w) : [];
  ctxCache.set(x, out); return out;
}
let nFc = 0, nFig = 0;
for (const [, c] of built) for (const t of c.threads) {
  const fc = factMatch(t, checks, { skipName: (x) => ccsInText(x).length > 0 || ccsInText(x, true).length > 0, ctxOf }), fig = figures(t.rows, t.w, t.names);
  // [fact-checker, its site, date, its headline, link, its summary, its headline in English if translated, names shared]
  if (fc.length) { t.fc = fc.map(([id, ...x]) => [(fcBy.get(id) || [])[1] || id, (fcBy.get(id) || [])[2] || "", ...x]); nFc++; }
  if (fig.length) { t.fig = fig; nFig++; }
}
// the threads go in their own file per country, loaded only when a reader opens one (Today stays as light as before)
fs.mkdirSync(TOUT, { recursive: true });
const tw = new Set();
for (const [cc, c] of built) {
  const { threads, ...rest } = c;
  fs.writeFileSync(OUT + "/" + cc + ".js", "window.OSAP_STORIES=" + JSON.stringify({ schema: SCHEMA, asof: stamp, method: METHOD, ...rest }).replace(/<\//g, "<\\/") + ";\n");
  written.add(cc + ".js");
  fs.writeFileSync(TOUT + "/" + cc + ".js", "window.OSAP_THREADS=" + JSON.stringify({ schema: TSCHEMA, asof: stamp, method: TMETHOD, cc, hours: H, threads }).replace(/<\//g, "<\\/") + ";\n");
  tw.add(cc + ".js");
}
// every report's trail, in its own file per country, loaded only when a reader opens one Go deeper's file does not hold
fs.mkdirSync(TROUT, { recursive: true });
const trails = buildTrails(parts), trw = new Set();
function writeTrails(cc, t) { fs.writeFileSync(TROUT + "/" + cc + ".js", "window.OSAP_TRAILS=" + JSON.stringify({ schema: TRSCHEMA, asof: stamp, cc, hours: H, ...t }).replace(/<\//g, "<\\/") + ";\n"); trw.add(cc + ".js"); }
for (const [cc, t] of trails) writeTrails(cc, t);
// World (tools/world_lib.mjs): the most-covered stories of every country, and their lead headlines as the World news list
// (data/live/news/ww.js, beside the country files; tools/split_country.mjs keeps it)
{
  let R = null; try { R = compileRelevance(JSON.parse(fs.readFileSync("tools/relevance.json", "utf8"))); } catch (e) { console.error("stories: no relevance rules:", e.message); }
  const world = worldStories(built, { R, end: END, hours: H });
  fs.writeFileSync(OUT + "/" + WW + ".js", "window.OSAP_STORIES=" + JSON.stringify({ schema: SCHEMA, asof: stamp, method: WMETHOD, ...world }).replace(/<\//g, "<\\/") + ";\n");
  written.add(WW + ".js");
  // the stories breaking now, for World and for each country: headline, link and how many outlets, nothing the news files lack
  const brk = {}, row = (x) => { const r = x.src.find((q) => q[5] === x.u) || []; return { t: x.t, u: x.u, s: x.s, mt: r[7] ? 1 : 0, st: r[1] === "state" ? 1 : 0, n: x.br.n, d0: x.br.d0, l: x.br.l, ...(x.cc ? { cc: x.cc } : {}) }; };
  for (const [cc, list] of [[WW, world.stories], ...[...built].map(([cc, c]) => [cc, c.stories])]) {
    // World marks only the stories that lead it, already in order
    const lead = cc === WW ? list.filter((x) => x.br) : breakingFirst(list, (x) => x.br, BR_WORLD).lead;
    if (lead.length) brk[cc] = lead.map(row);
  }
  fs.writeFileSync(BRK, "window.OSAP_BREAKING=" + JSON.stringify({ schema: BRULES, asof: stamp, areas: brk }).replace(/<\//g, "<\\/") + ";\n");
  console.log(`stories: breaking in World ${(brk[WW] || []).length}, in ${Object.keys(brk).filter((c) => c !== WW).length} countries`);
  // no threads of its own (Go deeper stays on each country's): an empty file, so the page's request never fails
  fs.mkdirSync(TOUT, { recursive: true });
  fs.writeFileSync(TOUT + "/" + WW + ".js", "window.OSAP_THREADS=" + JSON.stringify({ schema: TSCHEMA, asof: stamp, method: TMETHOD, cc: WW, hours: H, threads: [] }) + ";\n");
  tw.add(WW + ".js");
  // World's stories lead to the trail each has under its own country
  const w = { n: 0, at: {}, big: {}, g: [], one: "", cite: {} }, wg = new Map();
  for (const s of world.stories) for (const q of s.src) {
    const c = built.get(s.cc), from = trails.get(s.cc), t = c.threads.find((x) => x.rows.some((r) => r[5] === q[5])), k = keyOf(q[5]), v = t ? s.cc + ":" + t.id : from.at[k];
    if (typeof v === "string") { w.at[k] = v; w.big[v] = t ? [t.n, t.t, t.u, t.r] : from.big[v]; }
    else if (v != null) { const g = from.g[v]; if (!wg.has(g)) { wg.set(g, w.g.length); w.g.push(g); } w.at[k] = wg.get(g); }
    else if (lookup(from, q[5]) === "one") { w.one += k; if (k in from.cite) w.cite[k] = from.cite[k]; }
  }
  writeTrails(WW, w);
  // one full trail a day for the Free plan: one of the threads just written, the same one until 00:00Z
  let prev = null; try { prev = readJs(DAY); } catch (e) {}
  const one = dayTrail(prev, world.stories, (cc) => (built.get(cc) || {}).threads || [], END, { asof: stamp, method: TMETHOD, hours: H });
  if (one) { fs.writeFileSync(DAY, "window.OSAP_TRAIL_DAY=" + JSON.stringify(one).replace(/<\//g, "<\\/") + ";\n"); console.log(`stories: trail of the day ${one.day} ${one.cc}:${one.threads[0].id}, ${one.threads[0].r} reports`); }
  const NEWS = process.env.STORIES_NEWS || "data/live/news";
  // each country's most reported stories go in its news file ("most"), which every plan loads, for Today's Top stories
  let nMost = 0;
  for (const [cc, c] of built) {
    const f = NEWS + "/" + cc + ".js"; if (!fs.existsSync(f)) continue;
    try { const j = readJs(f); j.most = mostReported(c, { R, end: END }); nMost += j.most.length; fs.writeFileSync(f, "window.ASAP_NEWS=" + JSON.stringify(j).replace(/<\//g, "<\\/") + ";\n"); }
    catch (e) { console.error("stories: most reported not added to", f, e.message); }
  }
  console.log(`stories: ${nMost} most reported stories added to the country news files`);
  const newsOf = (cc) => { try { return (readJs(NEWS + "/" + cc + ".js").items || {})[cc] || []; } catch (e) { return []; } };
  // a lead headline that has left its country's snapshot keeps the outlet's picture from the picture cache or the history
  const cache = loadPics(), hist = new Map();
  const histOf = (cc, u) => {
    if (!hist.has(cc)) { const m = new Map(); try { for (const i of readJs("data/history/" + cc + ".js").news || []) m.set(i.link, i); } catch (e) {} hist.set(cc, m); }
    return hist.get(cc).get(u) || null;
  };
  const picOf = (u) => {
    const c = cachedPic(cache, u); if (c) return c;
    const s0 = world.stories.find((x) => x.u === u); if (!s0) return "";
    return (histOf(s0.cc, u) || {}).img || "";
  };
  // the place the news job gave this headline (kept in the history), else one it names itself, else the one the other outlets name
  const placeOf = (s) => {
    const own = { title: s.t, title_en: s.t, geo: (ownAt[s.cc] || {})[s.u] || null };
    return (histOf(s.cc, s.u) || {}).geo || dropWeakCapitalPin(s.cc, own).geo || s.pl || null;
  };
  if (fs.existsSync(NEWS)) fs.writeFileSync(NEWS + "/" + WW + ".js", "window.ASAP_NEWS=" + JSON.stringify(worldNews(world, newsOf, stamp, picOf, placeOf)).replace(/<\//g, "<\\/") + ";\n");
  console.log(`stories: World ${world.stories.length} stories from ${world.countries} countries`);
}
for (const f of fs.readdirSync(TOUT)) if (/\.js$/.test(f) && !tw.has(f)) fs.rmSync(TOUT + "/" + f);
for (const f of fs.readdirSync(TROUT)) if (/\.js$/.test(f) && !trw.has(f)) fs.rmSync(TROUT + "/" + f);
for (const f of fs.readdirSync(OUT)) if (/\.js$/.test(f) && !written.has(f)) fs.rmSync(OUT + "/" + f);
fs.writeFileSync(OUT.replace(/\/?$/, "") + ".js", "window.OSAP_STORIESIX=" + JSON.stringify({ schema: SCHEMA, asof: stamp, hours: H, countries: ix }) + ";\n");
console.log(`stories: ${nS} stories (${nB} blindspots), ${nT} threads (${names.size} names, ${nFc} with fact-checks from ${checks.length}, ${nFig} with differing figures) for ${written.size} countries from ${reps.length} headlines, last ${H} h, ${Date.now() - t0} ms`);
