// Scorecard for the possible-explosions rules (tools/seis_lib.mjs, seis-v1): does "working hours + weekday + very shallow"
// pick out blasts better than chance? Answer key: the US regional networks that type their own blasts in USGS ComCat
// (explosion, quarry blast, mining explosion). The rule was written by hand before this check and is not fitted to it, so
// every network is held out. Writes the table to stdout as Markdown. Run: node tools/seis_score.mjs [start] [end]
import { score, FLAG, TYPED, RULES } from "./seis_lib.mjs";
const start = process.argv[2] || "2025-06-01", end = process.argv[3] || "2026-12-14";
const NETS = { uw: "Pacific Northwest", nc: "Northern California", ci: "Southern California", uu: "Utah", nn: "Nevada" };
const rows = [];
for (const [net, name] of Object.entries(NETS)) {
  const u = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${start}&endtime=${end}&catalog=${net}&minmagnitude=1&limit=20000`;
  const j = await (await fetch(u)).json();
  const ev = j.features.map((f) => ({ y: TYPED.has(String(f.properties.type).toLowerCase()), s: score(f.properties.time, f.geometry.coordinates[0], f.geometry.coordinates[2]).s }));
  const pos = ev.filter((e) => e.y).map((e) => e.s), neg = ev.filter((e) => !e.y).map((e) => e.s);
  let w = 0; for (const a of pos) for (const b of neg) w += a > b ? 1 : a === b ? 0.5 : 0;
  const auc = pos.length && neg.length ? w / (pos.length * neg.length) : NaN;
  const fl = ev.filter((e) => e.s >= FLAG), tp = fl.filter((e) => e.y).length;
  rows.push({ net, name, n: ev.length, blasts: pos.length, base: pos.length / ev.length, auc, flagged: fl.length, prec: fl.length ? tp / fl.length : 0, rec: pos.length ? tp / pos.length : 0 });
}
const f = (x, d = 2) => (isFinite(x) ? x.toFixed(d) : "n/a");
console.log(`Rules ${RULES}, events M1+ from ${start} to ${end}, flag at score ${FLAG} of 4.5. Chance = AUC 0.50; precision by chance = the blast share.\n`);
console.log("| Network | Events | Typed blasts | Blast share (chance) | AUC | Flagged | Precision | Recall |\n|---|---|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.net} ${r.name} | ${r.n} | ${r.blasts} | ${f(r.base, 3)} | ${f(r.auc)} | ${r.flagged} | ${f(r.prec)} | ${f(r.rec)} |`);
