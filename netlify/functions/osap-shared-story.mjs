// The story behind a shared link, for whoever opens it, with or without an account (rules shared-v1, tools/shared_story_lib.mjs).
//   GET /api/shared-story?cc=oki&t=<headline hash>&u=<article hash>&d=<day>
//     { found: true, story: { title, orig, outlet, date, link, state, mt } }   headline, outlet, date and the original's address only
//     { found: false, checked: true|false }   checked false: a file could not be read, so nothing is said about the story being gone
// It stores nothing and logs only counts. Looked for in the country's current news, its feed history, then the day the link names
// (the 30-day news index, or after that the sealed news archive), so a link keeps working after the story has left the feed.
// Paid mode never returns a non-commercial row, hidden areas are never returned (tools/news_archive_lib.mjs shownTo), and places
// under U.S. embargo are refused as everywhere else.
import { parseAsk, rowOf, findRow, cardOf, RULES } from "../../tools/shared_story_lib.mjs";
import { parseIndexDay, openDay, assetName, MANIFEST_DIR, COLLECTIONS } from "../../tools/news_archive_lib.mjs";
import { embargoed, embargoResponse } from "../../tools/embargo.mjs";
import hiddenAreas from "../../tools/hidden-areas.json" with { type: "json" };

const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
const ORIGIN = () => (env("OSAP_DATA_ORIGIN") || "https://01shane89-jpg.github.io/AXIOM-APSAP").replace(/\/+$/, "");
const BASE = () => (env("OSAP_ARCHIVE_BASE") || "https://github.com/" + (env("OSAP_ARCHIVE_REPO") || "01shane89-jpg/AXIOM-APSAP") + "/releases/download").replace(/\/+$/, "");
export const KEEP = 200, KEEP_MS = 10 * 60e3, BUDGET_MS = 8000;

let deps = { fetchFile: (url) => fetch(url, { signal: AbortSignal.timeout(8000), redirect: "follow" }), now: () => Date.now() };
const answers = new Map();   // the last KEEP links asked for, so one link opened by many people is looked up once
/** tests only */
export function useDeps(d) { deps = { ...deps, ...d }; answers.clear(); }

/** a file's text; null when it is not there (404); throws when it could not be read */
async function text(url) {
  const r = await deps.fetchFile(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("not readable (" + r.status + ")");
  return r.text();
}
/** the JSON a data file assigns: everything after its first "=" that opens an object or a list; null for a sealed file */
function body(t) {
  if (!t || t.startsWith("/*osap-sealed")) return null;
  const m = /=\s*(?=[{[])(?!\{\};)/.exec(t);
  return m ? JSON.parse(t.slice(m.index + m[0].length).trim().replace(/;\s*$/, "")) : null;
}
async function newsRows(cc) { const j = body(await text(ORIGIN() + "/data/live/news/" + cc + ".js")); return ((j && j.items && j.items[cc]) || []).map((i) => rowOf(i, cc)); }
async function histRows(cc) { const j = body(await text(ORIGIN() + "/data/history/" + cc + ".js")); return ((j && j.news) || []).map((i) => rowOf(i, cc)); }
async function dayRows(d) {
  const t = await text(ORIGIN() + "/data/live/news-index/" + d + ".js");
  if (t) return parseIndexDay(t).rows;
  const m = await text(ORIGIN() + "/" + MANIFEST_DIR + "/" + COLLECTIONS.osap.manifest);
  const e = m && (JSON.parse(m).days || []).find((x) => x.d === d);
  if (!e) return [];
  const r = await deps.fetchFile(BASE() + "/" + e.tag + "/" + assetName(d, "osap"));
  if (!r.ok) throw new Error("archive day not readable (" + r.status + ")");
  return openDay(Buffer.from(await r.arrayBuffer()), e.sha256).rows;
}

export default async (req, context) => {
  const banned = embargoed(context && context.geo);
  if (banned) return embargoResponse(banned, "json");
  if (req.method !== "GET") return json({ error: "GET only" }, 405);
  const ask = parseAsk(new URL(req.url).searchParams);
  if (!ask) return json({ error: "This address names no story." }, 400);
  const key = [ask.cc, ask.t, ask.u, ask.d].join("|"), t0 = deps.now(), was = answers.get(key);
  if (was && t0 - was.at < KEEP_MS) return json(was.a);
  const who = { commercial: /^(1|true|yes|on)$/i.test(String(env("OSAP_COMMERCIAL") || "").trim()), hidden: hiddenAreas.hidden || [] };
  // a link made before links named their day: the last three days of the index
  const days = ask.d ? [ask.d] : [0, 1, 2].map((n) => new Date(t0 - n * 864e5).toISOString().slice(0, 10));
  const steps = [() => newsRows(ask.cc), () => histRows(ask.cc), ...days.map((d) => () => dayRows(d))];
  let row = null, failed = 0, read = 0;
  for (const step of steps) {
    if (deps.now() - t0 > BUDGET_MS) { failed++; break; }
    try { row = findRow(await step(), ask, who); read++; } catch (e) { failed++; }
    if (row) break;
  }
  const a = row ? { rules: RULES, found: true, story: cardOf(row) } : { rules: RULES, found: false, checked: !failed };
  if (row || !failed) { if (answers.size >= KEEP) answers.delete(answers.keys().next().value); answers.set(key, { at: t0, a }); }
  console.log(`shared-story: ${row ? "found" : "not found"}, ${read} files read, ${failed} failed, ${deps.now() - t0} ms`);
  return json(a);
};
// open to anyone, so Netlify itself holds one address to 30 requests a minute
export const config = { path: "/api/shared-story", rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] } };
