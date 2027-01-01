// Cross-border electricity flows (tools/dense_grid.mjs): the newest incomplete rows are left out, the last 24 hours are set
// against the days before, and items say what changed, never why. Fixture shaped like the Energy-Charts v2 cbpf answer
// read from GitHub's runners on 28 Dec 2026.
import { gridSummary, gridItems } from "../tools/dense_grid.mjs";
let bad = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };

const LIC = "CC BY 4.0 (creativecommons.org/licenses/by/4.0), attribution: energy-charts.info";
// 8 days of 15-minute rows: Poland and Romania usually; Poland drops to 0 and Hungary jumps in the last 24 h; 8 trailing rows are not reported yet
function answer({ lic = LIC, last = (i) => null, tail = 8 } = {}) {
  const data = [], t0 = Date.parse("2026-12-20T00:00:00+02:00"), n = 96 * 8;
  for (let i = 0; i < n; i++) {
    const v = last(i, n) || { hungary: 0.1, poland: 0.5, romania: -0.4, russia: 0, belarus: 0 };
    data.push({ timestamp: new Date(t0 + i * 9e5).toISOString().replace(".000Z", "+00:00"), values: { ...v, sum: +(v.hungary + v.poland + v.romania + v.russia + v.belarus).toFixed(3) } });
  }
  for (let k = 0; k < tail; k++) data.push({ timestamp: "2026-12-28T00:00:00+02:00", values: { hungary: 0, poland: 0, romania: 0, russia: 0, belarus: 0, sum: 0 } });
  return { series: ["belarus", "hungary", "poland", "romania", "russia", "sum"].map((id) => ({ id })), data, license: lic };
}
const shock = (i, n) => (i >= n - 96 - 24 ? { hungary: 2.4, poland: 0, romania: -0.4, russia: 0, belarus: 0 } : null);

const s = gridSummary(answer({ last: shock }));
ok(s && s.left === 8 + 24, "the trailing unreported rows and 6 hours more are left out (" + (s && s.left) + ")");
ok(s && s.net === 2 && s.net7 === 0.2 && s.days >= 6, "net over the last 24 h against the 7 days before (" + (s && [s.net, s.net7, s.days]) + ")");
const pl = s && s.links.find((l) => l.id === "poland");
ok(pl && pl.allZero && pl.before === 0.5 && pl.name === "Poland", "a link that carried power before and shows only zeros now is marked");
ok(s && s.links.find((l) => l.id === "russia").allZero, "Russia's link is zero throughout (stays at zero before too)");

const it = gridItems("ua", s, "Ukraine");
ok(it.length === 2, "one net-change item and one link-at-zero item; no item for links that were already at zero (" + it.length + ")");
ok(/^Ukraine net power flow: importing 2\.0 GW over the last 24 hours, against importing 0\.2 GW/.test(it[0].title) && /toward imports/.test(it[0].detail), "net change wording (" + it[0].title + ")");
ok(/Hungary \+2\.3 GW/.test(it[0].detail) && /Poland -0\.5 GW/.test(it[0].detail), "largest moves by neighbour");
ok(/^Ukraine to Poland: no power reported on the link for 24 hours/.test(it[1].title) && it[1].sev === 2 && /not reported/.test(it[1].detail), "link at zero, with the not-reported reading named");
ok(it.every((x) => /not a finding about its cause/.test(x.detail) && /CC BY 4\.0/.test(x.detail) && x.ccs.join() === "ua" && /energy-charts\.info/.test(x.url)), "every item: no cause claimed, licence, country, source link");

ok(gridItems("ua", gridSummary(answer()), "Ukraine").length === 0, "an ordinary day flags nothing");
// a country whose daily averages swing by about 2 GW: a 1.5 GW shift is within its usual spread and is not flagged
const swing = (i, n) => { const day = Math.floor((n - 1 - 24 - i) / 96); /* 24 h blocks counted back from the window end */ return i >= n - 96 - 24 ? { hungary: 1.6, poland: 0.5, romania: -0.4, russia: 0, belarus: 0 } : { hungary: day % 2 ? 2.1 : -1.9, poland: 0.5, romania: -0.4, russia: 0, belarus: 0 }; };
const sw = gridSummary(answer({ last: swing }));
ok(sw && sw.sd >= 1.9 && gridItems("ua", sw, "Ukraine").length === 0, "a shift inside the usual day-to-day spread is not flagged (spread " + (sw && sw.sd) + ")");
ok(gridSummary(answer({ lic: "restricted to private and internal use" })) === null, "a response not under CC BY 4.0 is not used");
ok(gridSummary({ license: LIC, series: [{ id: "sum" }], data: [] }) === null && gridSummary(null) === null, "too little data gives no summary");

if (bad) { console.error(bad + " failed"); process.exit(1); }
console.log("dense grid tests passed");
