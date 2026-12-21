// Headless check of Today > Signals converging (assets/osap-converge.js) on the Philippines with the stored data. Three of the
// page's own located records (security, disaster and news layers) are moved to one remote spot within three hours, as a burst of
// reports would be: the card shows one typed proposal (tagged Proposal, never a finding) with its kinds of feed and all three
// reports; "Copy proposal" gives a record with status "proposal" and every member's link; the proposal fingerprint fills in; a
// report opens in the report view; "Show on map" closes Today and draws the area; Dismiss hides the card on this device. On a
// 390 px phone nothing scrolls sideways. The page throws nothing. External hosts are blocked (the live aircraft file is then not
// read, and the card says so). Writes screenshots to SHOTS (default: none).
// Run from the repo root: node tests/converge_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "";
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); localStorage.removeItem("osap-conv-dismissed"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#ph/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_CONVERGE && window.TSAP && TSAP.records.length > 50, null, { timeout: 90000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  /* the record list is rebuilt while the news and social files arrive: plant only once it has stopped changing for 4 s */
  await p.waitForFunction(() => { const R = TSAP.records, w = window.__cvw || (window.__cvw = { R: null, n: -1, t: 0 });
    if (R !== w.R || R.length !== w.n) { w.R = R; w.n = R.length; w.t = Date.now(); return false; } return Date.now() - w.t > 4000; }, null, { timeout: 90000, polling: 500 });
  /* a burst: three real records from different kinds of feed, moved to one remote spot (the Sulu Sea) within three hours */
  const ids = await p.evaluate(() => {
    /* one article can sit in two layers (news and a topic) and then counts once, so each pick needs its own link */
    const urls = {}, pick = (re) => TSAP.records.find((r) => re.test(r.layer) && typeof r.lat === "number" && r.url && !r.__cvt && !urls[r.url]);
    const now = Date.now(), out = [];
    [[/^(insurgency|border|crime|security)$/, "Gunmen attack army detachment", 1], [/^(flood|weather|safety|transport|infra|health)$/, "Residents evacuate as fire spreads", 2],
      [/^news$/, "Explosion heard near the port", 3]].forEach(([re, t, h], i) => {
      const r = pick(re); if (!r) return; r.__cvt = 1; urls[r.url] = 1;
      const ts = new Date(now - h * 36e5).toISOString().slice(0, 16);
      Object.assign(r, { lat: 8.5 + i * 0.05, lon: 120.5, prec: "approx", place: "Testville", prov: "", ts: ts, tsLabel: ts.replace("T", " ") + "Z", title: t,
        src: Object.assign({}, r.src, { name: "Smoke source " + i }) });
      out.push(r.id);
    });
    OSAP_CONVERGE.refresh(); return out;
  });
  await p.waitForFunction(() => [...document.querySelectorAll("#td-conv .cnt")].some((e) => /Testville/.test(e.textContent)), null, { timeout: 20000 }).catch(() => {});
  return { p, ctx, errors, ids };
}
{
  const { p, ctx, errors, ids } = await open({ viewport: { width: 1500, height: 1000 }, permissions: ["clipboard-read", "clipboard-write"] });
  ok(ids.length === 3, `three records moved (${ids.join(", ")})`);
  const card = await p.evaluate(() => {
    const li = [...document.querySelectorAll("#td-conv .cnlist > li")].find((l) => /Testville/.test(l.querySelector(".cnt").textContent)); if (!li) return null;
    return { id: li.getAttribute("data-cnid"), tag: (li.querySelector(".cntag") || {}).textContent, fam: [...li.querySelectorAll(".cnfam li")].map((x) => x.textContent),
      recs: [...li.querySelectorAll(".cnsrc [data-cnrec]")].map((b) => b.getAttribute("data-cnrec")), hidden: document.getElementById("td-conv").hidden };
  });
  ok(card && !card.hidden, "the card shows on Today");
  if (!card) { console.log("FAIL no card; stopping"); process.exit(1); }
  ok(card.tag === "Proposal", `tagged as a proposal (${card.tag})`);
  ok(card.fam.length === 3 && card.fam.some((f) => /Security reporting/.test(f)) && card.fam.some((f) => /Local news/.test(f)), `three kinds of feed (${card.fam.join("; ")})`);
  ok(ids.every((id) => card.recs.includes(id)), "each of the three reports is listed and opens as a record");
  const foot = await p.evaluate(() => (document.querySelector("#td-conv .cnfoot") || {}).textContent || "");
  ok(/not findings/.test(foot) && /osap-convergence\/1/.test(foot), "the foot states the rule and that these are not findings");
  if (SHOTS) { await p.locator("#td-conv").scrollIntoViewIfNeeded(); await p.locator("#td-conv").screenshot({ path: SHOTS + "/converge-card.png" }); }
  await p.click(`#td-conv [data-cncopy="${card.id}"]`);
  const rec = await p.evaluate(() => navigator.clipboard.readText().then((t) => { try { return JSON.parse(t); } catch (e) { return null; } }));
  ok(rec && rec.status === "proposal" && rec.type === "convergence-proposal" && rec.members.length === 3 && rec.members.every((m) => /^https?:/.test(m.link)),
    "Copy proposal: a typed record with every member's link");
  await p.click(`#td-conv [data-cnsrc="${card.id}"] > summary`);
  await p.waitForFunction((id) => /[0-9a-f]{16}…/.test(document.querySelector(`#td-conv [data-cnsrc="${id}"]`).textContent), card.id, { timeout: 5000 }).catch(() => {});
  ok(await p.evaluate((id) => /fingerprint[^:]*: [0-9a-f]{16}…/.test(document.querySelector(`#td-conv [data-cnsrc="${id}"]`).textContent), card.id), "the proposal fingerprint is shown");
  await p.click(`#td-conv [data-cnsrc="${card.id}"] [data-cnrec="${ids[0]}"]`);
  await p.waitForTimeout(800);
  const rep = await p.evaluate(() => { const b = document.getElementById("tl-pkg"); return { today: window.OSAP_TODAY.isOpen(), pkg: !!b && !b.hidden && /Gunmen attack/.test(b.textContent) }; });
  ok(!rep.today && rep.pkg, "a report opens in the report view");
  await p.evaluate(() => window.OSAP_TODAY.show());
  await p.click(`#td-conv [data-cnmap="${card.id}"]`);
  await p.waitForTimeout(800);
  const mp = await p.evaluate(() => { const m = window.__asapMap, c = m.getCenter(); let circ = 0; m.eachLayer((l) => { if (l instanceof L.Circle && l.options.dashArray === "6 5") circ++; });
    return { today: window.OSAP_TODAY.isOpen(), lat: c.lat, lon: c.lng, circ }; });
  ok(!mp.today && mp.circ === 1 && Math.abs(mp.lat - 8.55) < 0.5 && Math.abs(mp.lon - 120.5) < 0.5, `Show on map closes Today and draws the area (${mp.lat.toFixed(2)}, ${mp.lon.toFixed(2)}, ${mp.circ})`);
  await p.evaluate(() => window.OSAP_TODAY.show());
  await p.click(`#td-conv [data-cndis="${card.id}"]`);
  ok(await p.evaluate((id) => !document.querySelector(`#td-conv [data-cnid="${id}"]`), card.id), "Dismiss hides the card");
  ok(await p.evaluate(() => { try { return Object.keys(JSON.parse(localStorage.getItem("osap-conv-dismissed"))).length === 1; } catch (e) { return false; } }), "the dismissal is kept on this device");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const w = await p.evaluate(() => { const c = document.getElementById("td-conv"); return { shown: !c.hidden, sw: c.scrollWidth, cw: c.clientWidth }; });
  ok(w.shown && w.sw <= w.cw + 1, `phone: the card fits the width (${w.sw} <= ${w.cw})`);
  if (SHOTS) { await p.locator("#td-conv").scrollIntoViewIfNeeded(); await p.locator("#td-conv").screenshot({ path: SHOTS + "/converge-phone.png" }); }
  ok(errors.length === 0, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} check(s) failed` : "converge smoke: all checks passed");
process.exit(fails ? 1 : 0);
