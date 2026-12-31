// How the betting-market rules (bets-v1, tools/bets_lib.mjs) would have done on past markets. Run by hand when a rule changes, then
// copy the four rows into RECORD in bets_lib.mjs and the table in docs/BETTING_WATCH.md. Not part of any scheduled job.
//   node tools/bets_score.mjs <folder>
// The folder holds first.json { account: epoch of its first trade } and markets/*.json, one ended Yes/No market each:
//   { k: condition id, q: question, ev: event title, eid: event id, start: when it opened, out: "[\"1\",\"0\"]", t: [[account, side, outcome, shares, price, epoch], ...] }
// with every trade of $100 or more (public Data API, /v2/trades and /v2/activity; docs/BETTING_WATCH.md says how they were chosen).
// No look-ahead: the rules are replayed day by day, and each day sees only the seven days of trades before it. The margin is 95%,
// counted by event, because bets on one event win or lose together.
import fs from "node:fs";
import path from "node:path";
import * as L from "./bets_lib.mjs";
const dir = process.argv[2]; if (!dir) { console.error("usage: node tools/bets_score.mjs <folder>"); process.exit(1); }
const first = JSON.parse(fs.readFileSync(path.join(dir, "first.json"), "utf8")), seen = {}, MK = fs.readdirSync(path.join(dir, "markets")).map((f) => JSON.parse(fs.readFileSync(path.join(dir, "markets", f), "utf8")));
for (const m of MK) for (const x of m.t) if (!(seen[x[0]] <= x[5])) seen[x[0]] = x[5];
/* an account that was never looked up had already traded in these markets more than a week before its purchase: it is old */
const firstOf = (w) => first[w] || (seen[w] ? seen[w] - 8 * L.DAY : null), G = new Map(); let skipped = 0;
for (const m of MK) {
  if (L.SKIP.test(m.q + " " + m.ev)) { skipped++; continue; }
  const won = JSON.parse(m.out)[0] === "1" ? "Yes" : "No", tr = m.t.map((x) => ({ w: x[0], side: x[1], o: x[2], sz: x[3], px: x[4], t: x[5] })).sort((a, b) => a.t - b.t); if (!tr.length) continue;
  const end = tr[tr.length - 1].t; let flags = [], i = 0, j = 0;
  for (let d = tr[0].t + L.DAY; d < end + L.DAY; d += L.DAY) {
    while (j < tr.length && tr[j].t <= d) j++; while (i < j && tr[i].t < d - L.WINDOW_DAYS * L.DAY) i++;
    const p = L.purchases(tr.slice(i, j)); if (!p.length) continue;
    flags = L.merge(flags, L.flagsOf(p, firstOf, Math.max(d - L.WINDOW_DAYS * L.DAY, Date.parse(m.start) / 1000 || 0)).map((f) => ({ ...f, id: L.idOf(f, m.k), c: m.k, found: d })), Math.min(d, end));
    for (const f of flags) if (!G.has(f.id) || f.usd > G.get(f.id).usd) G.set(f.id, { ...f, ev: m.eid, win: +(f.o === won) });
  }
}
for (const b of ["big", "mid", "cluster", "major"]) {
  const S = [...G.values()].filter((f) => L.bandOf(f) === b); if (!S.length) { console.log(b, "none"); continue; }
  const px = S.reduce((a, f) => a + f.px, 0) / S.length, w = S.reduce((a, f) => a + f.win, 0) / S.length, by = {};
  for (const f of S) (by[f.ev] = by[f.ev] || []).push(f.win - f.px - (w - px));
  const pm = 1.96 * Math.sqrt(Object.values(by).reduce((a, v) => a + v.reduce((x, y) => x + y, 0) ** 2, 0)) / S.length;
  console.log(`${b.padEnd(8)} n ${S.length} events ${Object.keys(by).length} won ${w.toFixed(3)} px ${px.toFixed(3)} pm ${pm.toFixed(3)}`);
}
console.log(`${MK.length - skipped} markets, ${skipped} skipped`);
