// Feature use counts (owner 2026-12-08, "do it", to "is there a metric that shows what users actually use in OSAP?").
// Anonymous totals only: how many times a feature was opened or used each UTC day, by plan (Free, Mid, Full, Team).
// No account id, email, IP address, device id or cookie is kept or sent, and no third-party analytics is used:
//   - the page (assets/osap-usage.js) counts in memory and sends a small batch { c: { key: [opens, uses] } } now and then,
//     signed in only, to netlify/functions/osap-usage.mjs;
//   - that function checks the sign-in only to learn the plan, then writes one anonymous record { t: plan, c } under the
//     day (Blobs store "osap-usage", key d/<day>/<random>). The owner's own use is not counted;
//   - once an hour the CEO snapshot (netlify/functions/ceo-snapshot.mjs) adds a finished day's records into one daily total
//     (key "days") and deletes the records, so after a day closes only the plan-level totals remain.
// Locked features (tools/locked.mjs, the owner and named grantees only) are never named: any key that touches one is
// counted in the single bucket "locked.tools". The numbers reach only the owner's CEO Analytics page on the company site
// through /api/ceo-metrics (server token). This repository is public, so no figure lives here, only the rules.
// Pure functions, so tests run them in Node without Netlify.
import { LOCKED } from "./locked.mjs";

export const PLANS = ["free", "mid", "full", "team"];
export const STORE = "osap-usage";
export const DAYS_KEPT = 400;      // finished days kept in "days"
export const DAYS_SENT = 35;       // days handed to the CEO page (7 + 7 for the trend, 30 for the line)
export const MAX_BODY = 8192;      // bytes in one batch
export const MAX_KEYS = 60;        // keys in one batch
export const MAX_COUNT = 200;      // opens or uses of one key in one batch
export const MAX_DAY_KEYS = 300;   // distinct keys a day; the rest are added to "other.more"

// What a key may name. A key is "<group>.<id>". Groups with a fixed list take only those ids; the others take any short id
// (data sets and area tools come from many modules). Anything else is dropped, never stored.
export const TOOLS = ["today", "search", "datasets", "weather", "overlays", "basemap", "view", "measure", "route", "area", "draw",
  "plans", "medplan", "evac", "comms", "point", "watch", "mine", "layout", "full"];
export const PLAN_ITEMS = ["medplan", "hosp", "sea", "dive", "evac", "flight", "lz", "dzso", "survey", "comms", "terrain", "wxbrief", "draw"];
export const VIEW_ITEMS = ["lines", "cross", "3d", "compass", "map", "split", "list", "full"];
// "story", "trail" and "lockset" (owner 2026-12-29) are single totals: which story, trail or locked data set is never sent
// "placehist": History opened on the long-press ring (owner 2027-01-02); the place is never sent with the count
export const USES = ["ask", "basemap", "story", "trail", "lockset", "placehist"];
const FIXED = { tool: TOOLS, plans: PLAN_ITEMS, view: VIEW_ITEMS, use: USES };
const OPEN_GROUPS = ["set", "area"];
const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

// Ids that belong to locked features, as they can appear in a key (feature ids, their layers and their area tools)
export const LOCKED_IDS = new Set([...LOCKED.map((f) => f.id), "radarsite", "nisar", "lband", "jamming", "milpat", "spoof"]);
export const LOCKED_KEY = "locked.tools";

/** A key as it is counted: a known key, "locked.tools", or null (dropped). */
export function cleanKey(k) {
  const m = /^([a-z]+)\.(.+)$/.exec(String(k || ""));
  if (!m || !ID.test(m[2])) return null;
  const [, g, id] = m;
  // a locked feature is counted only as one bucket, whatever group it came in
  if ([...LOCKED_IDS].some((x) => id === x || id.startsWith(x + "-") || id.startsWith(x + "_"))) return LOCKED_KEY;
  if (FIXED[g]) return FIXED[g].includes(id) ? g + "." + id : null;
  if (OPEN_GROUPS.includes(g)) return g + "." + id;
  return null;
}

/** A batch from the page to { key: [opens, uses] }, or null when it is not a batch. Caps every number. */
export function cleanBatch(body) {
  const c = body && typeof body === "object" && body.c;
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  const out = {}; let n = 0;
  for (const [k, v] of Object.entries(c)) {
    if (n >= MAX_KEYS) break;
    const key = cleanKey(k); if (!key || !Array.isArray(v)) continue;
    const o = Math.min(MAX_COUNT, Math.max(0, Math.floor(Number(v[0]) || 0))), u = Math.min(MAX_COUNT, Math.max(0, Math.floor(Number(v[1]) || 0)));
    if (!o && !u) continue;
    const cur = out[key] || [0, 0]; if (!out[key]) n++;
    out[key] = [Math.min(MAX_COUNT, cur[0] + o), Math.min(MAX_COUNT, cur[1] + u)];
  }
  return n ? out : null;
}

/** The plan bucket of an account (planOf from tools/owner.mjs), or null for the owner (not counted) and signed out. */
export function bucketOf(user, { isOwner, planOf, seatActive }) {
  if (!user) return null;
  if (isOwner(user)) return null;
  if (seatActive(user.app_metadata || user.appMetadata || {})) return "team";
  const p = planOf(user);
  return PLANS.includes(p) ? p : "free";
}

/** Adds one record { t, c } into a day's totals { key: { plan: [opens, uses] } } (changes and returns `day`). */
export function addRecord(day, rec) {
  if (!rec || !PLANS.includes(rec.t) || !rec.c || typeof rec.c !== "object") return day;
  for (const [k0, v] of Object.entries(rec.c)) {
    let k = cleanKey(k0); if (!k || !Array.isArray(v)) continue;
    if (!day[k] && Object.keys(day).length >= MAX_DAY_KEYS) k = "other.more";
    const row = (day[k] = day[k] || {}), cur = row[rec.t] || [0, 0];
    row[rec.t] = [cur[0] + (Number(v[0]) || 0), cur[1] + (Number(v[1]) || 0)];
  }
  return day;
}

const dayOf = (key) => { const m = /^d\/(\d{4}-\d{2}-\d{2})\//.exec(key); return m ? m[1] : null; };

/**
 * One hourly pass over the store: every finished day (before `today`) is added into "days" and its records deleted; today's
 * records are added up live and not deleted. Safe to run twice: a day already in "days" is never added again, only its
 * leftover records deleted (a run that stopped between saving and deleting). Returns { days: [{ d, f }] newest last }.
 * `store` is a Netlify Blobs store (list, get, setJSON, delete).
 */
export async function rollUp(store, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const { blobs } = await store.list({ prefix: "d/" });
  const byDay = {};
  for (const b of blobs || []) { const d = dayOf(b.key); if (d) (byDay[d] = byDay[d] || []).push(b.key); }
  const days = (await store.get("days", { type: "json" })) || {};
  let changed = false;
  const closed = Object.keys(byDay).filter((d) => d < today).sort();
  for (const d of closed) {
    if (!days[d]) {
      const tot = {};
      for (const k of byDay[d]) addRecord(tot, await store.get(k, { type: "json" }).catch(() => null));
      days[d] = tot; changed = true;
    }
  }
  if (changed) {
    const keep = Object.keys(days).sort().slice(-DAYS_KEPT), kept = {};
    for (const d of keep) kept[d] = days[d];
    await store.setJSON("days", kept);
    Object.keys(days).forEach((d) => { if (!kept[d]) delete days[d]; });
  }
  // only after "days" is saved: delete the finished days' records
  for (const d of closed) for (const k of byDay[d]) await store.delete(k).catch(() => {});
  const live = {};
  for (const k of byDay[today] || []) addRecord(live, await store.get(k, { type: "json" }).catch(() => null));
  const out = Object.keys(days).filter((d) => d < today).sort().map((d) => ({ d, f: days[d] }));
  out.push({ d: today, f: live, partial: true });
  return { days: out.slice(-DAYS_SENT) };
}

// Names for the CEO page. Data sets and area tools not named here show their id.
export const NAMES = {
  "tool.today": "Today", "tool.search": "Search", "tool.datasets": "Data sets menu", "tool.weather": "Weather menu",
  "tool.overlays": "Overlays menu", "tool.basemap": "Base map menu", "tool.view": "View menu", "tool.measure": "Measure",
  "tool.route": "Route", "tool.area": "Area menu", "tool.draw": "Draw", "tool.plans": "Plans menu", "tool.medplan": "Med plan",
  "tool.evac": "Evac", "tool.comms": "Comms", "tool.point": "Point", "tool.watch": "Watch", "tool.mine": "My work",
  "tool.layout": "Layout", "tool.full": "Full screen",
  "plans.medplan": "Plans: medical plan", "plans.hosp": "Plans: hospital assessment", "plans.sea": "Plans: sea transit medevac",
  "plans.dive": "Plans: dive plan", "plans.evac": "Plans: evacuation", "plans.flight": "Plans: flight plan",
  "plans.lz": "Plans: landing zones", "plans.dzso": "Plans: drop zone (DZSO)", "plans.survey": "Plans: site survey",
  "plans.comms": "Plans: comms", "plans.terrain": "Plans: terrain analysis", "plans.wxbrief": "Plans: weather brief",
  "plans.draw": "Plans: draw graphics",
  "view.lines": "View: MGRS grid", "view.cross": "View: crosshair", "view.3d": "View: 3D terrain", "view.compass": "View: compass",
  "view.map": "Layout: map only", "view.split": "Layout: map and list", "view.list": "Layout: list", "view.full": "View: full screen",
  "use.ask": "Ask about this country (question sent)", "use.basemap": "Base map changed",
  "use.story": "Stories opened", "use.trail": "Trails opened", "use.lockset": "Locked data sets pressed", "use.placehist": "Background on a place opened",
  "use.hunt": "Easter egg hunt opened", "use.huntdone": "Easter egg hunt case solved",
  "area.sum": "Area: summarize", "area.lasso": "Area: lasso", "area.poly": "Area: polygon", "area.circle": "Area: circle",
  "area.rect": "Area: square", "area.save": "Area: save shape", "area.edit": "Area: edit shape", "area.clear": "Area: delete shape",
  [LOCKED_KEY]: "Locked tools (all, one bucket)", "other.more": "Other (over the day's key limit)",
};
export const BASIS = "Anonymous counts from OSAP itself: times a feature was opened or used each UTC day, by plan. No account, " +
  "device or IP is recorded; your own use is not counted; signed-out visits are not counted. Locked tools are one bucket.";
