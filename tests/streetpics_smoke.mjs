// Street pictures on the map (assets/osap-streetpics.js; asked for by a daily geolocator, 29 Dec 2026), on a computer and a phone, with
// stand-in answers from each source:
// - off by default and nothing is asked; on, it asks only at street level, and the switch's note says what is on the map
// - each picture is a dot; tapped, it shows the picture, the day, the direction and who made it, and stays open when the map moves
// - Mapillary is asked only when the site has its token, and the token never reaches the page's text or links
// - a source that does not answer is named, never shown as "no pictures"; off clears the map
// Run from the repo root: node tests/streetpics_smoke.mjs   (needs playwright + Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
const root = process.cwd();
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  try { const body = await readFile(join(root, path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "ok   " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };


const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const C = [13.7455, 100.534], TOK = "MLY|123456|abcdef0123456789";
const SOLD_JS = (await readFile("assets/osap-sold.js", "utf8")).replace("window.OSAP_SOLD_HOSTS = {};", "window.OSAP_SOLD_HOSTS = " + JSON.stringify({ mapillary: TOK }) + ";");
for (const phone of [false, true]) {
  const at = phone ? "phone, with a Mapillary token: " : "computer: ", calls = { kv: 0, px: 0, ml: 0 }; let kvDown = false;
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: phone ? { width: 390, height: 844 } : { width: 1400, height: 900 }, hasTouch: phone, isMobile: phone });
  if (phone) await ctx.route(/\/assets\/osap-sold\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: SOLD_JS }));
  const p = await ctx.newPage(), errs = []; p.on("pageerror", (e) => errs.push(String(e)));
  await p.addInitScript(() => { localStorage.setItem("osap-home", "map"); localStorage.setItem("asap-map-layers", '{"base":"sat"}'); });
  const J = (r, o) => r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(o) });
  await p.route((u) => u.hostname !== "127.0.0.1", (r) => {
    const u = new URL(r.request().url()), near = (la, lo) => Math.abs(la - C[0]) < 0.0045 && Math.abs(lo - C[1]) < 0.0045;
    if (u.hostname === "api.kartaview.org") {
      calls.kv++; if (kvDown) return r.abort();
      const la = +u.searchParams.get("lat"), lo = +u.searchParams.get("lng");
      return J(r, { status: { httpCode: 200 }, result: { data: near(la, lo) ? [
        { id: "1", sequenceId: "77", sequenceIndex: "3", visibility: "public", lat: String(C[0]), lng: String(C[1]), heading: "0", headers: "92.4", shotDate: "2024-05-03 09:00:00.000", projection: "PLANE", imageLthUrl: "https://cdn.kartaview.org/pr:sharp/bHRo", imageProcUrl: "https://cdn.kartaview.org/pr:sharp/cHJvYw" },
        { id: "2", sequenceId: "77", sequenceIndex: "4", visibility: "public", lat: String(C[0] + 0.0004), lng: String(C[1]), heading: "10", headers: "0", shotDate: "2024-05-03 09:00:05.000", projection: "PLANE", imageLthUrl: "javascript:alert(1)", imageProcUrl: "http://evil.example/x.jpg" }] : [] } });
    }
    if (u.hostname === "api.panoramax.xyz") { calls.px++; return J(r, { type: "FeatureCollection", features: [{ id: "aaaaaaaa-1111", collection: "c1", geometry: { type: "Point", coordinates: [C[1] + 0.0008, C[0] + 0.0004] }, properties: { datetime: "2025-01-02T03:04:05Z", "pers:interior_orientation": { field_of_view: 360 } }, assets: { sd: { href: "https://px.example/sd.jpg" } }, links: [] }] }); }
    if (u.hostname === "graph.mapillary.com") { calls.ml++; if (u.searchParams.get("access_token") !== TOK) return r.fulfill({ status: 401, body: "{}" });
      return J(r, { data: [{ id: "555", computed_geometry: { type: "Point", coordinates: [C[1], C[0] - 0.0006] }, captured_at: Date.UTC(2023, 6, 8), computed_compass_angle: 181, is_pano: false, sequence: "s1", thumb_1024_url: "https://ml.example/t.jpg", creator: { username: "<b>someone</b>" } }] }); }
    if (/cdn\.kartaview|\.jpg$/.test(u.href)) return r.fulfill({ status: 200, contentType: "image/png", body: PNG });
    return r.abort();
  });
  await p.goto(`http://127.0.0.1:${server.address().port}/#th/timeline`, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.__asapMap && window.OSAP_DISPLAY && document.querySelector('#ml-disp input[data-disp="street"]'), null, { timeout: 60000 });
  const view = (z) => p.evaluate(([c, z]) => { window.__asapMap.setView(c, z, { animate: false }); }, [C, z]);
  const note = () => p.evaluate(() => document.querySelector("#ml-disp [data-streetmsg]").textContent);
  const says = (re) => p.waitForFunction((s) => new RegExp(s).test(document.querySelector("#ml-disp [data-streetmsg]").textContent), re, { timeout: 15000 }).then(() => true, () => false);
  const tap = async (la, lo) => { const xy = await p.evaluate(([la, lo]) => { const m = window.__asapMap, r = m.getContainer().getBoundingClientRect(), q = m.latLngToContainerPoint([la, lo]); return [r.left + q.x, r.top + q.y]; }, [la, lo]); if (phone) await p.touchscreen.tap(xy[0], xy[1]); else await p.mouse.click(xy[0], xy[1]); };
  const box = () => p.evaluate(() => { const e = [...document.querySelectorAll(".osap-stp")].find((x) => x.getClientRects().length); return e ? { t: e.textContent, img: e.querySelector("img").src, html: e.innerHTML } : null; });
  await view(17); await p.waitForTimeout(500);
  ok(calls.kv + calls.px + calls.ml === 0 && await p.evaluate(() => !window.OSAP_STREETPICS), at + "off by default: nothing asked, nothing loaded");
  await view(13); await p.evaluate(() => window.OSAP_DISPLAY.set("street", true));
  ok(await says("^Zoom in to street level") && calls.kv === 0, at + "zoomed out it says to zoom in and asks nothing", await note());
  await view(17);
  const n = phone ? 3 : 2;
  ok(await says("^" + n + " street pictures in view\\.$"), at + "at street level the pictures show, the one with an unsafe address left out", await note());
  ok(calls.kv > 0 && calls.px > 0 && (phone ? calls.ml > 0 : calls.ml === 0), at + (phone ? "all three sources asked" : "without a token Mapillary is not asked"), calls);
  const k0 = calls.kv; await p.evaluate(() => { window.__asapMap.panBy([4, 0], { animate: false }); }); await p.waitForTimeout(1200);
  ok(calls.kv === k0, at + "a small move asks nothing again");
  await tap(C[0], C[1]); await p.waitForTimeout(1500);
  let b = await box();
  ok(b && /3 May 2024 \(\d+ (months|years) ago\)/.test(b.t) && /east \(92°\)/.test(b.t) && /KartaView contributors, CC BY-SA/.test(b.t) && /^https:\/\/cdn\.kartaview\.org\//.test(b.img), at + "a tapped dot shows its picture, day, direction and maker, and stays open", b && b.t);
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + (phone ? "-phone" : "-desk") + ".png" });
  await p.evaluate(() => window.__asapMap.closePopup());
  if (phone) {
    /* the phone shows the box as a sheet over the map: its own close button */
    await p.evaluate(() => { const b = [...document.querySelectorAll("button")].filter((x) => x.getClientRects().length && /^(✕|×|✖)?$/.test(x.textContent.trim()) && /close/i.test((x.getAttribute("aria-label") || "") + x.title)); b.forEach((x) => x.click()); });
    await view(17); await p.waitForTimeout(900); await tap(C[0] - 0.0006, C[1]); await p.waitForTimeout(1500); b = await box();
    ok(b && /© Mapillary, picture by <b>someone<\/b>/.test(b.t) && /8 Jul 2023/.test(b.t) && /south \(181°\)/.test(b.t) && /mapillary\.com\/app\/\?pKey=555/.test(b.html) && !b.html.includes("abcdef0123456789"), at + "a Mapillary picture is credited, linked, and never carries the token", b && b.t);
    await p.evaluate(() => window.__asapMap.closePopup());
  }
  kvDown = true; await p.evaluate(() => { window.__asapMap.setView([14.2, 101.1], 17, { animate: false }); });
  ok(await says("KartaView did not answer") && !/KartaView (and|hold)/.test(await note()), at + "a source that fails is named, not counted as having none", await note());
  await p.evaluate(() => window.OSAP_DISPLAY.set("street", false));
  ok(await p.evaluate(() => { let n = 0; window.__asapMap.eachLayer((l) => { if (l.options && l.options.pane === "streetpane") n++; }); return n === 0 && document.querySelector("#ml-disp [data-streetmsg]").hidden; }), at + "off clears the map and the note");
  ok(!errs.length, at + "no page errors", errs);
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
