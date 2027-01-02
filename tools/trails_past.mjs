// The trails of older reports: the Timeline, the map and the lists show a country's reports for days or weeks (data/history/<cc>.js),
// and Story coverage and Go deeper group only the last 72 hours. For each of those reports older than NEAR_H this works out, from the
// headlines OSAP still holds (data/live/news-index, about 30 days), who else carried it: headlines grouped by
// their words as Story coverage does, over windows of a few days, each report taken from the window it sits in the middle of.
// A newer one is the news job's, unless the index has it under other countries only or not at all: then it is done here too.
// A report older than that, or that the index never held, is compared from the page's own copy with the others of its country.
// Writes data/live/trails-past/<cc>.js (window.OSAP_TRAILS, hours = how far back it reaches). Rebuilt whole every 6 hours by
// .github/workflows/refresh-trails-past.yml: a day that is over hardly changes. No network. Logs carry counts and times only.
//   PAST_IX (default data/live/news-index), PAST_HIST (data/history), PAST_OUT (data/live/trails-past), PAST_END (now), PAST_WORKERS, PAST_NEAR (48, hours)
import fs from "node:fs";
import os from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fromRow, outletBook, group, ccsOfInstitutions } from "./stories_lib.mjs";
import { ccsInText } from "./geo_cc.mjs";
import { buildTrails, likeness, TRSCHEMA } from "./trails_lib.mjs";
import { COMMERCIAL } from "./nc_strip.mjs";

const IX = process.env.PAST_IX || "data/live/news-index", HIST = process.env.PAST_HIST || "data/history", OUT = process.env.PAST_OUT || "data/live/trails-past";
// CORE days are answered from a window with PAD days more on each side; reports newer than NEAR_H are the news job's (data/live/trails),
// with a day to spare so that none falls between the two while this waits for its next run
const CORE = 3, PAD = 1, MAX_D = 400, NEAR_H = process.env.PAST_NEAR ? +process.env.PAST_NEAR : 48, DAY = 864e5;
const iso = (t) => new Date(t).toISOString().slice(0, 10), ms = (d) => Date.parse(String(d).slice(0, 16) + "Z");
const HEAD = /^(?:window\.\w+=window\.\w+\|\|\{\};)?window\.\w+(?:\["[^"]+"\])?=/;
const readJs = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.match(HEAD)[0].length).trim().replace(/;$/, "")); };

/** the countries a report is filed under or names, as the news job has it, and those whose page shows it all the same */
function ccsOf(r) {
  const ccs = r.only ? new Set([r.only]) : new Set([...r.ccs, ...ccsInText(r.title), ...ccsOfInstitutions(r.title)].filter((c) => /^[a-z]{2,3}$/.test(c)));
  if (ccs.has("jp")) ccs.add("oki"); for (const c of r.also || []) ccs.add(c);
  return ccs;
}

/** one window: { from, to } the days it answers for; want: Map cc -> Set of links on the page; held: Map cc -> [row] the page's own copies,
 *  for a report the index no longer holds or never did. -> [[cc, trails]] */
function windowTrails({ from, to }, want, held, cut) {
  const reps = [];
  for (let t = from - PAD * DAY; t <= to + PAD * DAY; t += DAY) {
    const f = IX + "/" + iso(t) + ".js"; if (!fs.existsSync(f)) continue;
    for (const r of readJs(f)) if (Array.isArray(r) && r[0] && r[2] && r[5] && !(COMMERCIAL && /n/.test(String(r[7] || "")))) { const x = fromRow(r); x.ms = ms(x.date); if (isFinite(x.ms)) reps.push(x); }
  }
  const by = new Map(), seen = new Map(), known = new Map(reps.map((r) => [r.link, r])), gap = new Set();
  for (const [cc, l] of held) for (const r of l) {
    const t = ms(r[1]); if (!(t >= from - PAD * DAY && t < to + (PAD + 1) * DAY)) continue;
    // indexed, but only under other countries than this page's (1 Jan 2027: a Costa Rica report on Panama's page): it is this page's too
    const k = known.get(r[5]); if (k) { if (!ccsOf(k).has(cc)) { (k.also = k.also || []).push(cc); gap.add(cc + " " + r[5]); } continue; }
    const x = fromRow([cc, ...r.slice(1)]); x.ms = t; x.only = cc; reps.push(x); gap.add(cc + " " + r[5]);
  }
  for (const r of reps) {
    const ccs = ccsOf(r);
    for (const c of ccs) { if (!want.has(c)) continue; if (!by.has(c)) by.set(c, []); by.get(c).push(r); }
    const k = r.outlet.toLowerCase(); if (!seen.has(k)) seen.set(k, new Map()); for (const c of r.ccs) seen.get(k).set(c, (seen.get(k).get(c) || 0) + 1);
  }
  const book = outletBook(JSON.parse(fs.readFileSync("tools/news_feeds.json", "utf8")).feeds, JSON.parse(fs.readFileSync("tools/outlet_owners.json", "utf8")), seen);
  const when = new Map(reps.map((r) => [r.link, r.ms])), core = new Set(reps.filter((r) => r.ms >= from && r.ms < to + DAY).map((r) => r.link)), built = new Map();
  for (const [cc, l] of by) {
    const links = want.get(cc); if (!l.some((r) => core.has(r.link) && links.has(r.link))) continue;
    const had = new Set(), R = [];
    for (const r of l.sort((a, b) => a.ms - b.ms)) {
      if (had.has(r.link)) continue; had.add(r.link);
      const o = book.of(r.outlet); R.push({ ...r, kind: /g/.test(r.flags) ? "state" : o.kind, occ: o.cc, how: o.how, home: !o.cc ? "unk" : o.cc === cc ? "dom" : "out" });
    }
    built.set(cc, { R, threads: [], rest: group(R).map((g) => g.items), like: likeness(R) });
  }
  return [...buildTrails(built, (cc, u) => core.has(u) && want.get(cc).has(u) && (when.get(u) < cut || gap.has(cc + " " + u)))];
}

/** windows' trails of one country put into one file */
export function merge(list) {
  const out = { n: 0, at: {}, big: {}, g: [], one: "", cite: {} };
  for (const t of list) { const k = out.g.length; for (const x in t.at) out.at[x] = t.at[x] + k; out.g.push(...t.g); out.n += t.n; out.one += t.one; Object.assign(out.cite, t.cite); }
  return out;
}

if (!isMainThread) {
  const held = new Map(workerData.want), want = new Map(workerData.want.map(([c, l]) => [c, new Set(l.map((r) => r[5]))]));
  parentPort.on("message", (w) => { if (!w) process.exit(0); parentPort.postMessage(windowTrails(w, want, held, workerData.cut)); });
} else if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  const t0 = Date.now(), END = process.env.PAST_END ? Date.parse(process.env.PAST_END) : t0, cut = END - NEAR_H * 36e5;
  const days = fs.readdirSync(IX).filter((f) => /^\d{4}-\d\d-\d\d\.js$/.test(f)).map((f) => f.slice(0, 10)).sort();
  if (!days.length) { console.error("trails past: no news index"); process.exit(1); }
  const want = []; let nWant = 0, old = Infinity;
  for (const f of fs.readdirSync(HIST).filter((f) => /^[a-z]{2,3}\.js$/.test(f)).sort()) {
    let h; try { h = readJs(HIST + "/" + f); } catch (e) { console.error("trails past: unreadable", f); continue; }
    const l = (h.news || []).filter((i) => i && i.link && ms(i.date) >= END - MAX_D * DAY && !(COMMERCIAL && i.nc)).map((i) => ["", i.date, i.title_en || i.title || "", "", i.outlet || i.source || "", i.link, "", (i.state ? "g" : "") + (i.mt && i.mt !== "untranslated" ? "m" : "")]);
    for (const r of l) old = Math.min(old, ms(r[1]));
    want.push([f.slice(0, -3), l]); nWant += l.length;
  }
  const wins = [], first = Date.parse(iso(Math.min(old, cut)) + "T00:00Z");
  for (let to = Date.parse(iso(Math.max(cut, END + DAY)) + "T00:00Z"); to >= first; to -= CORE * DAY) wins.push({ from: Math.max(first, to - (CORE - 1) * DAY), to });
  const got = new Map(want.map(([c]) => [c, []])), k = Math.min(wins.length, +process.env.PAST_WORKERS || Math.min(4, os.cpus().length));
  await Promise.all(Array.from({ length: k }, () => new Promise((ok, bad) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { want, cut } });
    const next = () => { const x = wins.shift(); w.postMessage(x || null); };
    w.on("message", (r) => { for (const [cc, t] of r) got.get(cc).push(t); next(); }); w.on("error", bad); w.on("exit", (c) => (c ? bad(new Error("a worker stopped")) : ok())); next();
  })));
  fs.mkdirSync(OUT, { recursive: true });
  const stamp = new Date(END).toISOString().slice(0, 16).replace("T", " ") + "Z", hours = Math.round((END - first) / 36e5), keep = new Set(); let nAt = 0, nOne = 0;
  for (const [cc, l] of got) {
    const t = merge(l); nAt += Object.keys(t.at).length; nOne += t.one.length / 8; keep.add(cc + ".js");
    fs.writeFileSync(OUT + "/" + cc + ".js", "window.OSAP_TRAILS=" + JSON.stringify({ schema: TRSCHEMA, asof: stamp, cc, hours, ...t }).replace(/<\//g, "<\\/") + ";\n");
  }
  for (const f of fs.readdirSync(OUT)) if (/\.js$/.test(f) && !keep.has(f)) fs.rmSync(OUT + "/" + f);
  console.log(`trails past: ${nWant} reports on ${want.length} countries' pages back to ${iso(first)}: ${nAt} in a story, ${nOne} alone, ${Math.max(0, nWant - nAt - nOne)} left to the news job; ${Date.now() - t0} ms, ${k} workers`);
}
