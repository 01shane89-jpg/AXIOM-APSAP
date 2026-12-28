// Test only: asks the Energy-Charts API (Fraunhofer ISE) for cross-border physical flows of several countries over the last 8 days
// and prints status, licence, series and simple sums, so tools/dense_grid.mjs can be shaped from GitHub's runners. Writes nothing.
import { get, err, sleep } from "./dense_lib.mjs";
const end = new Date().toISOString().slice(0, 10), start = new Date(Date.now() - 8 * 864e5).toISOString().slice(0, 10);
for (const cc of ["de", "fr", "pl", "ua", "it", "es", "nl", "ch"]) {
  const url = "https://api.energy-charts.info/v2/cbpf?country=" + cc + "&start=" + start + "&end=" + end;
  try {
    const j = await get(url, "json", { timeout: 60000 });
    const d = j.data || [], sum = d.map((r) => r.values && r.values.sum).filter((v) => typeof v === "number");
    const avg = (a) => a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(2) : "-";
    console.log("== " + cc + " OK " + d.length + " rows " + j.resolution + " " + j.unit + " licence=" + JSON.stringify(j.license) + " series=" + (j.series || []).map((s) => s.id).join(","));
    console.log("   first " + JSON.stringify(d[0]).slice(0, 400));
    console.log("   last  " + JSON.stringify(d[d.length - 1]).slice(0, 400));
    console.log("   avg sum all " + avg(sum) + " last 24h " + avg(sum.slice(-96)) + " min " + Math.min(...sum).toFixed(2) + " max " + Math.max(...sum).toFixed(2) + " keys " + Object.keys(j).join(","));
  } catch (e) { console.log("== " + cc + " FAIL " + err(e) + " " + url); }
  await sleep(31000);
}
