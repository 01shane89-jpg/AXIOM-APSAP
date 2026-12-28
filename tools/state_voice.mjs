// Which government is behind a state outlet, so state media of one government count as one source
// wherever OSAP counts sources to decide something (flash alerts, the daily summary's "corroborated" line).
// Used by the jobs from here and by the page from assets/osap-statevoice.js, which this file writes; tests/statevoice.test.mjs keeps
// the two alike. From tools/outlet_owners.json (state, apart), the state flag in tools/news_feeds.json and the "state media" accounts in
// tools/social_accounts.json. Run after changing any of them: node tools/state_voice.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// the same as outletName in tools/stories_lib.mjs, which cannot be imported here (it imports tools/voices_lib.mjs, which imports this)
const outletName = (o) => String(o || "").replace(/\s*\(via [^)]*\)\s*$/i, "").replace(/\s+on MSN$/i, "").trim();
const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
export function table(owners = read("./outlet_owners.json"), feeds = read("./news_feeds.json").feeds, social = read("./social_accounts.json")) {
  const apart = new Set(owners.apart || []), pats = owners.state.filter(([, cc]) => !apart.has(cc)), rx = pats.map(([p]) => new RegExp(p, "u"));
  const by = new Map(), add = (name, cc) => { const k = outletName(name).toLowerCase(); if (!k || !/^[a-z]{2}$/.test(cc || "") || rx.some((r) => r.test(k))) return; if (!by.has(k)) by.set(k, new Set()); by.get(k).add(cc); };
  for (const f of feeds) if (f.state && !f.search) add(f.outlet, f.cc);
  const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (o.kind === "state media") add(o.name || o.account, o.cc); Object.values(o).forEach(walk); } };
  walk(social);
  const names = {};
  // a name used in two countries says nothing about its government; separate governments in one country are not one source
  for (const [k, v] of [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { const cc = [...v][0]; if (v.size === 1 && !apart.has(cc)) (names[cc] = names[cc] || []).push(k); }
  return { pats, names };
}
const T = table(), RX = T.pats.map(([p, cc]) => [new RegExp(p, "u"), cc]), NAMES = new Map(Object.entries(T.names).flatMap(([cc, l]) => l.map((k) => [k, cc])));
/** the country whose government is behind an outlet, or "" */
export function govOf(name) { const k = outletName(name).toLowerCase(), r = RX.find(([x]) => x.test(k)); return r ? r[1] : NAMES.get(k) || ""; }
/** separate sources in a list of outlet names: state media of one government count once between them */
export const count = (names) => new Set((names || []).map((x) => { const g = govOf(x); return g ? "g:" + g : "o:" + x; })).size;
export const APART = new Set(read("./outlet_owners.json").apart || []);
export const source = (t) => `/* Which government is behind a state outlet. Written by tools/state_voice.mjs from OSAP's outlet lists; do not edit by hand.
   count(names): how many separate sources a list of outlet names holds, with state media of one government counted once between them.
   It says who owns an outlet, never whether a report is true. */
(function () {
  "use strict";
  var P = ${JSON.stringify(t.pats)},
    N = ${JSON.stringify(t.names)};
  var R = P.map(function (p) { return [new RegExp(p[0], "u"), p[1]]; }), M = Object.create(null);
  Object.keys(N).forEach(function (cc) { N[cc].forEach(function (k) { M[k] = cc; }); });
  function govOf(name) {
    var k = String(name || "").replace(/\\s*\\(via [^)]*\\)\\s*$/i, "").replace(/\\s+on MSN$/i, "").trim().toLowerCase();
    for (var i = 0; i < R.length; i++) if (R[i][0].test(k)) return R[i][1];
    return M[k] || "";
  }
  function count(names) {
    var seen = {}, n = 0;
    (names || []).forEach(function (x) { var g = govOf(x), k = g ? "g:" + g : "o:" + x; if (!seen[k]) { seen[k] = 1; n++; } });
    return n;
  }
  var A = { govOf: govOf, count: count };
  if (typeof module === "object" && module.exports) module.exports = A;
  if (typeof window !== "undefined") window.OSAP_STATEVOICE = A;
})();
`;
if (process.argv[1] === fileURLToPath(import.meta.url)) { writeFileSync(new URL("../assets/osap-statevoice.js", import.meta.url), source(table())); console.log("wrote assets/osap-statevoice.js"); }
