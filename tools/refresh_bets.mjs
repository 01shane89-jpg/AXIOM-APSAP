// Betting-market watch (rules bets-v1, tools/bets_lib.mjs, docs/BETTING_WATCH.md): every 2 hours, reads the public trades on
// Polymarket's world-events markets, marks large long-shot bets from new accounts, bursts of new accounts and very large bets, and
// sets each beside the reports OSAP already held before and after it. Writes:
//   data/live/bets/flags.js  window.OSAP_BETS: the marked bets, their market, price and reports. Paid (Full), sealed for the tier
//                            key before it is committed (tools/tiers.mjs TIER_SEALED); the next run opens it to keep 90 days.
//   data/live/bets.js        window.OSAP_BETS_IX: time and counts. Plain, for health and empty screens.
// Reads only: no account, no key, no wallet, and nothing is ever bet. Profile names are never read into the file: an account is its
// address. Stops without writing when the planted bets are not found, when the markets or the trades could not be read, or when the
// earlier file is sealed and this run has no key.
//   BETS_DIR (data/live), BETS_FRESH=1 (start without the earlier file), BETS_DAYS (7: how far back to read trades)
import fs from "node:fs";
import path from "node:path";
import { clientFor } from "./client_name.mjs";
import { COUNTRIES } from "./geo_cc.mjs";
import { unreadable, readPaid } from "./tier_read.mjs";
import * as L from "./bets_lib.mjs";
import { planted } from "./bets_planted.mjs";

const DIR = process.env.BETS_DIR || "data/live", OUT = path.join(DIR, "bets/flags.js"), IX = path.join(DIR, "bets.js"), DAYS = Math.max(2, Math.min(30, +process.env.BETS_DAYS || L.WINDOW_DAYS));
const NOW = Math.floor(Date.now() / 1000), SINCE = NOW - DAYS * L.DAY, GAMMA = "https://gamma-api.polymarket.com", DATA = "https://data-api.polymarket.com/v2";
const stop = (m) => { console.error("bets: " + m + "; nothing written"); process.exit(1); };
const parse = (t) => JSON.parse(t.slice(t.indexOf("=") + 1).trim().replace(/;$/, "")), arr = (s) => { try { return JSON.parse(s) || []; } catch (e) { return []; } };

const bad = planted(); if (bad.length) stop("planted bets not found (" + bad.join("; ") + ")");
if (!process.env.BETS_FRESH && unreadable(path.join(DIR, "bets")).length) stop("the earlier file is sealed and this step cannot open it (is OSAP_TIER_KEY set?)");
let old = null; if (!process.env.BETS_FRESH && fs.existsSync(OUT)) try { old = parse(readPaid(OUT)); } catch (e) { stop("the earlier file could not be read (" + e.message + ")"); }
if (old && old.rules !== L.RULES) old = { flags: old.flags || [], first: old.first || {} };

/* one request, waiting as long as the service asks when it is busy */
async function get(url) {
  for (let i = 0; ; i++) {
    let r = null; try { r = await fetch(url, { headers: { "user-agent": clientFor(url), accept: "application/json" }, signal: AbortSignal.timeout(45000) }); } catch (e) { if (i >= 3) throw e; }
    if (r && r.ok) return r.json();
    if (r && ![429, 500, 502, 503, 504].includes(r.status)) throw new Error("HTTP " + r.status); if (i >= 4) throw new Error("HTTP " + (r ? r.status : "none"));
    await new Promise((s) => setTimeout(s, Math.min(20, +(r && r.headers.get("retry-after")) || 2 * (i + 1)) * 1000));
  }
}
async function pool(list, n, fn) { const q = list.slice(), one = async () => { for (let x; (x = q.shift()) !== undefined;) await fn(x); }; await Promise.all(Array.from({ length: n }, one)); }

/* ---------- open world-events markets, and the ones that closed inside the window ---------- */
const places = L.placer(COUNTRIES), M = new Map();
async function events(closed) {
  for (let off = 0; off < 3000; off += 50) {
    const r = await get(`${GAMMA}/events?tag_slug=geopolitics&closed=${closed}&limit=50&offset=${off}&order=${closed ? "closedTime&ascending=false" : "volume&ascending=false"}`);
    for (const e of r) for (const m of e.markets || []) {
      const ended = m.closedTime ? Date.parse(m.closedTime.replace(" ", "T").replace(/\+00$/, "Z")) / 1000 : 0;
      if (!m.conditionId || L.SKIP.test(e.title + " " + m.question) || (m.closed && ended && ended < SINCE)) continue;
      const text = m.question + " " + e.title;
      M.set(m.conditionId, { c: m.conditionId, q: m.question, ev: e.id, et: e.title, slug: e.slug, outs: arr(m.outcomes), px: arr(m.outcomePrices).map(Number), tok: arr(m.clobTokenIds), closed: !!m.closed, ended, start: Date.parse(m.startDate || m.createdAt || e.startDate) / 1000 || 0, cc: places(text), acts: L.actsOf(text) });
    }
    if (r.length < 50 || (closed && Date.parse(r[r.length - 1].closedTime || r[r.length - 1].endDate) / 1000 < SINCE)) break;
  }
}
try { await events(false); await events(true); } catch (e) { stop("the market list could not be read (" + e.message + ")"); }
if (M.size < 200) stop("only " + M.size + " markets came back");

/* ---------- trades ---------- */
const T = new Map(), evs = [...new Set([...M.values()].map((m) => m.ev))], groups = []; for (let i = 0; i < evs.length; i += 20) groups.push(evs.slice(i, i + 20));
let nT = 0, failed = 0;
await pool(groups, 4, async (g) => {
  const base = `${DATA}/trades?event_id=${g.join(",")}&filter_type=CASH&filter_amount=${L.FLOOR}&taker_only=false`; let u = base + "&limit=1000";
  try { for (let p = 0; p < 400; p++) {
    const r = await get(u); let past = false;
    for (const x of r.data) { if (x.timestamp < SINCE) { past = true; continue; } if (!M.has(x.condition_id)) continue; nT++; (T.get(x.condition_id) || T.set(x.condition_id, []).get(x.condition_id)).push({ w: x.proxy_wallet, side: x.side, o: x.outcome, sz: x.size, px: x.price, t: x.timestamp }); }
    const c = r.pagination && r.pagination.next_cursor; if (past || !c) break; u = base + "&cursor=" + encodeURIComponent(c);
  } } catch (e) { failed++; console.log("bets: a group of markets was not read (" + e.message + ")"); }
});
if (failed > groups.length / 10 || !nT) stop(`${failed} of ${groups.length} groups of markets could not be read`);

/* ---------- when each account first traded: asked once, then kept while the account is in the window ---------- */
const P = new Map(); for (const [c, tr] of T) { const p = L.purchases(tr); if (p.length) P.set(c, p); }
const ask = new Set([...P.values()].flat().map((p) => p.w)), first = {}; let unknown = 0;
for (const w of ask) if (old && old.first && old.first[w]) first[w] = old.first[w];
await pool([...ask].filter((w) => !first[w]), 8, async (w) => { try { const r = await get(`${DATA}/activity?user=${w}&limit=1&sort_direction=ASC&start=1&type=TRADE`); if (r.data && r.data[0]) first[w] = r.data[0].timestamp; else unknown++; } catch (e) { unknown++; } });
if (unknown > ask.size / 5) stop(`the first trade of ${unknown} of ${ask.size} accounts could not be read`);

/* ---------- marks ---------- */
const now = [];
for (const [c, p] of P) { const m = M.get(c); for (const f of L.flagsOf(p, (w) => first[w] || null, Math.max(SINCE, m.start))) now.push({ id: L.idOf(f, c), c, q: m.q, et: m.et, slug: m.slug, cc: m.cc, acts: m.acts, tok: m.tok[m.outs.indexOf(f.o)] || "", ...f, found: NOW, st: "open" }); }
const flags = L.merge(old && old.flags, now, NOW);

/* how each market stands: open price, or how it ended */
const gone = [...new Set(flags.filter((f) => f.st === "open" && !M.has(f.c)).map((f) => f.c))];
await pool(gone, 4, async (c) => { try { const m = (await get(`${GAMMA}/markets?condition_ids=${c}&closed=true`))[0]; if (m) M.set(c, { outs: arr(m.outcomes), px: arr(m.outcomePrices).map(Number), closed: true, ended: Date.parse(String(m.closedTime || "").replace(" ", "T").replace(/\+00$/, "Z")) / 1000 || 0 }); } catch (e) { console.log("bets: one ended market was not read"); } });
for (const f of flags) { const m = M.get(f.c); if (!m) continue; const p = m.px[m.outs.indexOf(f.o)]; if (p == null || isNaN(p)) continue; f.now = p; if (m.closed && (p === 1 || p === 0)) { f.st = p ? "won" : "lost"; f.end = m.ended || f.end || 0; } }

/* the price around the bets, and the reports OSAP held: worked out again while either can still change */
const live = flags.filter((f) => !f.ser || NOW - f.t1 < 5 * L.DAY), dir = path.join(DIR, "news-index"), rows = [];
if (live.length && fs.existsSync(dir)) {
  const lo = Math.min(...live.map((f) => f.t0)) - (L.NEWS_H + 24) * L.H, hi = Math.max(...live.map((f) => f.t1)) + (L.NEWS_H + 24) * L.H;
  for (const n of fs.readdirSync(dir).filter((x) => /^\d{4}-\d\d-\d\d\.js$/.test(x))) { const t = Date.parse(n.slice(0, 10)) / 1000; if (t < lo || t > hi) continue; const s = fs.readFileSync(path.join(dir, n), "utf8"), a = s.indexOf("]="); if (a < 0) continue; try { for (const r of JSON.parse(s.slice(a + 2).trim().replace(/;$/, ""))) rows.push(r); } catch (e) { console.log("bets: " + n + " could not be read"); } }
}
await pool(live, 6, async (f) => {
  if (f.tok) try { const a = Math.max(f.t0 - 3 * L.DAY, 1), b = Math.min(NOW, f.t1 + 3 * L.DAY), r = await get(`${DATA}/prices-history?token_id=${f.tok}&start=${a}&end=${b}&bucket_seconds=1800`); f.ser = r.data.map((x) => [x.timestamp, Math.round(x.price * 1000) / 1000]); f.move = L.priceMove(f.ser, f); if (f.ser.length > 160) { const k = Math.ceil(f.ser.length / 160); f.ser = f.ser.filter((x, i) => i % k === 0 || i === r.data.length - 1); } } catch (e) { console.log("bets: one price history was not read"); }
});
if (rows.length) for (const f of live) { const n = L.reportsNear(f, f, rows, places); if (n) f.news = n; else delete f.news; }

const asof = new Date(NOW * 1000).toISOString().slice(0, 16).replace("T", " ") + "Z", safe = (o) => JSON.stringify(o).replace(/<\//g, "<\\/");
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, "window.OSAP_BETS=" + safe({ schema: L.SCHEMA, rules: L.RULES, asof, days: L.KEEP_DAYS, news: rows.length ? 1 : 0, markets: M.size, trades: nT, read: DAYS, unread: failed, unknown, record: L.RECORD, tally: L.tally(flags), flags, first }) + ";\n");
const n = {}; for (const f of flags) n[f.k] = (n[f.k] || 0) + 1;
fs.writeFileSync(IX, "window.OSAP_BETS_IX=" + safe({ schema: L.SCHEMA, rules: L.RULES, asof, markets: M.size, trades: nT, kinds: n, items: flags.length }) + ";\n");
console.log(`bets: ${flags.length} marks (${Object.entries(n).map(([k, v]) => v + " " + k).join(", ")}) from ${nT} trades on ${M.size} markets; ${ask.size} accounts, ${unknown} of unknown age; ${rows.length} headlines`);
