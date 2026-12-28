// Cross-border electricity flows between European grids, registered into the dense open-data run. Added 28 Dec 2026 (the owner picked
// it from the Public APIs list). OSAP maps power lines (Overlays > Power grid) but not what moves on them; a country that suddenly
// imports far more than usual, or a link that stops carrying power, can follow damage to plants or lines (Ukraine), but weather,
// prices, maintenance and late reporting move these numbers far more often. An item says what changed, never why.
//   grid-flows  Energy-Charts (Fraunhofer ISE) cross-border physical flows, 15-minute values in GW, positive = import, per
//               neighbour; data from the transmission operators via ENTSO-E. Keyless; 2 requests a minute per IP, so countries
//               are asked one at a time 31 s apart, every 6 hours. Licence CC BY 4.0, attribution energy-charts.info, as each
//               response's own `license` field says; a response that says anything else is not used.
// Checked from GitHub's runners on 28 Dec 2026: de, fr, pl, ua, it, es, nl and ch answered with 845 rows for 8 days.
import { feed, run, sleep } from "./dense_lib.mjs";

export const GRID_CC = ["ua", "pl", "de", "fr", "it", "es", "nl", "at", "ch", "cz"];
const LAG = 24;   // 15-minute rows: 6 hours
const NAME = (id) => String(id || "").replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const r1 = (v) => (v == null ? null : Math.round(v * 100) / 100);
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const gw = (v) => (v >= 0 ? "importing " : "exporting ") + Math.abs(v).toFixed(1) + " GW";

/** One Energy-Charts cbpf answer -> the last 24 hours of complete rows against the 7 days before, net and per neighbour.
 *  The newest rows come in before every operator has reported and show missing links as 0: rows at the end with two or more exact
 *  zeros above what is usual for this country are left out, and then 6 hours more. Returns null when there is too little data or the licence is not CC BY. */
export function gridSummary(j) {
  if (!j || !/CC BY 4\.0/.test(String(j.license || ""))) return null;
  const ids = (j.series || []).map((s) => s.id).filter((id) => id !== "sum");
  const rows = (j.data || []).filter((r) => r && r.timestamp && r.values && typeof r.values.sum === "number");
  if (!ids.length || rows.length < 96 * 3) return null;
  const zeros = rows.map((r) => ids.filter((id) => r.values[id] === 0).length), usual = median(zeros);
  // rows at the end with two or more zeros above the usual are not reported yet; then 6 hours more are left out, since operators
  // fill in some links late (one link at zero alone is kept: that may be the link itself)
  let end = rows.length - 1;
  while (end > 0 && zeros[end] >= usual + 2) end--;
  end -= LAG;
  const A = rows.slice(Math.max(0, end - 95), end + 1), B = rows.slice(Math.max(0, end - 95 - 96 * 7), Math.max(0, end - 95));
  if (A.length < 96 || B.length < 96 * 3) return null;
  const side = (R, id) => avg(R.map((r) => r.values[id]).filter((v) => typeof v === "number"));
  const links = ids.map((id) => ({ id, name: NAME(id), now: r1(side(A, id)), before: r1(side(B, id)),
    allZero: A.every((r) => r.values[id] === 0) })).filter((l) => l.now != null && l.before != null);
  // how much a 24-hour average usually moves here: the spread of the daily averages of the days before
  const daily = []; for (let k = B.length; k >= 96; k -= 96) daily.push(side(B.slice(k - 96, k), "sum"));
  const m = avg(daily), sd = Math.sqrt(avg(daily.map((v) => (v - m) ** 2)));
  return { from: A[0].timestamp, to: A[A.length - 1].timestamp, left: rows.length - 1 - end, net: r1(side(A, "sum")), net7: r1(side(B, "sum")), sd: r1(sd), days: Math.round(B.length / 96), links };
}

/** A summary -> items: one when the net flow moved a lot, one per link that carried power before and shows none now. */
export function gridItems(cc, s, cname) {
  if (!s) return [];
  const out = [], where = cname || cc.toUpperCase(), url = "https://energy-charts.info/charts/import_export/chart.htm?l=en&c=" + cc.toUpperCase() + "&interval=week";
  const caveat = " Weather, prices, maintenance and late reporting move these flows far more often than damage does; this is a change in the numbers, not a finding about its cause. 15-minute physical flows from the transmission operators via ENTSO-E. Source: energy-charts.info (Fraunhofer ISE), CC BY 4.0.";
  // flagged only when the shift is at least 1 GW and three times the usual day-to-day spread of this country's daily averages
  // (28 Dec 2026 run: a flat 1 GW rule flagged 5 of 10 countries on an ordinary holiday weekend)
  const d = s.net - s.net7, big = Math.abs(d) >= Math.max(1, 3 * (s.sd || 0));
  if (big) {
    const moved = s.links.map((l) => ({ ...l, ch: l.now - l.before })).sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch)).slice(0, 3)
      .map((l) => l.name + " " + (l.ch >= 0 ? "+" : "") + l.ch.toFixed(1) + " GW").join(", ");
    out.push({ title: where + " net power flow: " + gw(s.net) + " over the last 24 hours, against " + gw(s.net7) + " on average the " + s.days + " days before",
      detail: "A shift of " + Math.abs(d).toFixed(1) + " GW toward " + (d >= 0 ? "imports" : "exports") + ", against a usual day-to-day spread of " + (s.sd || 0).toFixed(1) + " GW. Largest moves by neighbour: " + moved + ". Window " + s.from.slice(0, 16) + " to " + s.to.slice(0, 16) + " local time." + caveat,
      date: s.to, url, sev: 1, kind: "Cross-border power flow change" , ccs: [cc] });
  }
  for (const l of s.links) if (l.allZero && Math.abs(l.before) >= 0.3)
    out.push({ title: where + " to " + l.name + ": no power reported on the link for 24 hours (it averaged " + Math.abs(l.before).toFixed(1) + " GW " + (l.before >= 0 ? "of imports" : "of exports") + " the " + s.days + " days before)",
      detail: "Every 15-minute value from " + s.from.slice(0, 16) + " to " + s.to.slice(0, 16) + " is zero. A zero can mean the link carried nothing (an outage, a fault, maintenance or a market choice) or that the value was not reported." + caveat,
      date: s.to, url, sev: 2, kind: "Cross-border power link at zero", ccs: [cc] });
  return out;
}

feed("grid-flows", { name: "Cross-border electricity flows (Energy-Charts, Fraunhofer ISE)", org: "Fraunhofer ISE, Energy-Charts; transmission operators via ENTSO-E", cat: "Infrastructure",
  lic: "CC BY 4.0, attribution energy-charts.info", url: "https://energy-charts.info/charts/import_export/chart.htm?l=en", everyHours: 6 });
run("grid-flows", async (g) => {
  const end = new Date().toISOString().slice(0, 10), start = new Date(Date.now() - 9 * 864e5).toISOString().slice(0, 10);
  const items = [], figures = {}, fails = [];
  const NAMES = { ua: "Ukraine", pl: "Poland", de: "Germany", fr: "France", it: "Italy", es: "Spain", nl: "Netherlands", at: "Austria", ch: "Switzerland", cz: "Czech Republic" };
  for (let i = 0; i < GRID_CC.length; i++) {
    const cc = GRID_CC[i];
    if (i) await sleep(31000);   // the API allows 2 requests a minute per IP
    try {
      const s = gridSummary(await g("https://api.energy-charts.info/v2/cbpf?country=" + cc + "&start=" + start + "&end=" + end, "json", { timeout: 60000 }));
      if (!s) { fails.push(cc + " (too little data or not CC BY)"); continue; }
      figures[cc] = { net24: s.net, net7: s.net7, days: s.days, to: s.to, links: s.links.map((l) => [l.name, l.now, l.before]) };
      items.push(...gridItems(cc, s, NAMES[cc]));
    } catch (e) { fails.push(cc + " (" + String(e.message || e).slice(0, 40) + ")"); }
  }
  if (!Object.keys(figures).length) throw new Error("no country answered: " + fails.join(", "));
  return { items, figures, note: Object.keys(figures).length + " of " + GRID_CC.length + " countries read; " + items.length + " changes flagged" + (fails.length ? "; not read: " + fails.join(", ") : "") };
});
