// Reports are grouped into events only when something the grouping reads has changed: a redraw with every report as it was
// keeps the grouping it has (opening on Today used to group everything twice), and a change to any one field, an added report or a
// report taken out groups again. Thailand, desktop size. Run from the repo root: node tests/event_regroup_smoke.mjs
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", '"map"'); } catch (e) {} });
const p = await ctx.newPage(), errs = [];
p.on("pageerror", (e) => errs.push(e.message));
await p.goto(`http://127.0.0.1:${server.address().port}/#th/timeline`);
await p.waitForFunction(() => window.OSAP_EVENTS && window.TSAP && window.TSAP.records.length && window.ASAP_HIST && window.ASAP_HIST.th && document.getElementById("ev-on"), null, { timeout: 90000 });
await p.waitForTimeout(3000);
const r = await p.evaluate(() => {
  const E = window.OSAP_EVENTS, R = window.TSAP.records, out = { fields: {} };
  /* the switch's own change handler asks for a fresh grouping, as every redraw does; off and on again leaves the view as it was */
  const redraw = () => { const c = document.getElementById("ev-on"); for (let i = 0; i < 2; i++) { c.checked = !c.checked; c.dispatchEvent(new Event("change")); } return JSON.stringify(E.list()); };
  const first = redraw(), n0 = E.builds(), again = redraw();
  out.events = E.list().length; out.kept = E.builds() - n0; out.same = first === again;
  const ids = new Set(E.list().flatMap((e) => e.reports.map((x) => x.url))), rec = R.find((x) => x.url && ids.has(x.url) && x.lat != null && !x.untr && !x.notext);
  const to = { title: "Zebra crossing repainted", ts: "2020-01-01", issued: "2020-01-01T00:00:00Z", lat: 1.5, lon: 1.5, place: "Nowhere", prec: "province", magnitude: 5, quake: true, type: "observation", ongoing: true, own: "quite other words", notext: true, untr: true, src: { name: "Somebody else" } };
  /* the report comes from the day's news and may hold the value already (30 December 2026: its type was "observation"), which would change nothing */
  const other = (old, v) => old !== v ? v : typeof v === "boolean" ? !v : typeof v === "number" ? v + 1 : v + " 2";
  for (const k of Object.keys(to)) {
    const had = k in rec, old = rec[k], n = E.builds(); rec[k] = other(old, to[k]); redraw(); const a = E.builds() - n;
    if (had) rec[k] = old; else delete rec[k];
    const back = redraw(); out.fields[k] = [a, back === first];
  }
  let n = E.builds(); const gone = R.splice(R.indexOf(rec), 1)[0]; redraw(); out.removed = E.builds() - n;
  n = E.builds(); R.push(gone); redraw(); out.added = E.builds() - n;
  return out;
});
ok(r.events > 20, `Thailand has ${r.events} grouped events`);
ok(r.kept === 0 && r.same, `a redraw with nothing changed keeps the grouping (${r.kept} groupings, same events: ${r.same})`);
for (const [k, [n, back]] of Object.entries(r.fields)) ok(n === 1 && back, `a changed ${k} groups again (${n}), and changed back gives the first events again (${back})`);
ok(r.removed === 1 && r.added === 1, `a report taken out (${r.removed}) or added (${r.added}) groups again`);
ok(!errs.length, "no page errors " + errs.join("; "));
await browser.close(); server.close();
console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
