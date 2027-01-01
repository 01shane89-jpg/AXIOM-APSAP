// Headless check of the owner's ELINT and MASINT sections (assets/osap-radarhub.js, hub-v3, locked: served only to the owner and
// the radar/geoint groups by netlify/edge-functions/osap-locked.js; this static server sends every file, as for the owner).
// Desktop and phone, ATAK view (the default) and classic: an "ELINT" and a "MASINT" button open Map overlays at their section;
// ELINT holds the possible-emitter row (C and L band) and the emitter tools, MASINT the other locked rows, the open sensors and
// their tools; every row keeps its own switch; the place tools start at the map centre. Run from the repo root: node tests/radarhub_smoke.mjs (OUT=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const OUT = process.env.OUT || "";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd();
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
// shown and inside the window (not scrolled away below the fold)
const inView = (p, s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden || getComputedStyle(e).display === "none") return false; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= -1 && r.top < innerHeight - 40; }, s);
async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); } catch (e) {} });
  const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#kp/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_ATAK && window.OSAP_RADARHUB && document.getElementById("ml-rfi") && document.querySelector("#ml-elint-rows #ml-rfi"), null, { timeout: 90000 });
  await p.waitForTimeout(1500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) document.querySelector(".tdmap").click(); }); await p.waitForTimeout(400);
  return { ctx, p, errors };
}
for (const [name, opts] of [["desktop", { viewport: { width: 1360, height: 860 } }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const { ctx, p, errors } = await open(opts);
  const rows = await p.evaluate(() => window.OSAP_RADARHUB.rows()), erows = await p.evaluate(() => window.OSAP_RADARHUB.elint.rows());
  ok(erows.join() === "ml-rfi" && !rows.includes("ml-rfi"), name + ": ELINT holds the emitter rows " + erows.join(","));
  ok(rows.includes("ml-ugf") && rows.includes("ml-airdark"), name + ": MASINT holds the other locked rows " + rows.join(","));
  ok(await p.evaluate(() => { const c = document.getElementById("ml-panel").children; return c[0].id === "ml-elint" && c[1].id === "ml-locked"; }), name + ": ELINT then MASINT, first in Map overlays");
  // ATAK view: the toolbar button
  const b = '#atk-tools [data-rhb]';
  const eb = '#atk-tools [data-elb]';
  ok(await p.evaluate(([b, eb]) => { const e = document.querySelector(eb), m = document.querySelector(b), o = document.querySelector('#atk-tools [data-atk="overlays"]'); return !!e && !!m && o.nextElementSibling === e && e.nextElementSibling === m; }, [b, eb]), name + ": ELINT then MASINT buttons under Overlays in the toolbar");
  ok(await p.evaluate((eb) => document.querySelector(eb).textContent.trim() === "ELINT" && document.querySelector(eb).hasAttribute("data-osap-locked"), eb), name + ": the ELINT button reads ELINT and is marked locked");
  ok(await p.evaluate((b) => document.querySelector(b).textContent.trim() === "MASINT", b), name + ": the toolbar button reads MASINT");
  ok(await p.evaluate(() => /^MASINT\b/.test(document.querySelector("#ml-locked .mlh").textContent)), name + ": the section is titled MASINT");
  // each layer in the section has its own on/off switch
  const sw = await p.evaluate(() => [...document.querySelectorAll("#ml-locked-rows > *, #ml-elint-rows > *")].map((r) => r.id + ":" + r.querySelectorAll('input[type="checkbox"]').length));
  ok(sw.length > 0 && sw.every((x) => !/:0$/.test(x)), name + ": every layer row has its own switch " + sw.join(","));
  ok(await p.evaluate((b) => document.querySelector(b).hasAttribute("data-osap-locked"), b), name + ": the button is marked locked (out of QA screenshots and the public guide)");
  await p.evaluate((b) => document.querySelector(b).scrollIntoView({ block: "center" }), b);
  await p.click(b); await p.waitForTimeout(700);
  ok(await p.evaluate(() => { const o = document.getElementById("atk-om"); return !o.hidden && o.getAttribute("data-mode") === "overlays"; }), name + ": it opens Map overlays");
  ok(await inView(p, "#ml-locked"), name + ": at the MASINT section, on screen");
  // the ELINT button opens Map overlays at ELINT, the emitter switch on screen
  await p.evaluate(() => { const x = document.querySelector("#atk-om [data-om=x]"); if (x) x.click(); }); await p.waitForTimeout(400);
  await p.evaluate((eb) => document.querySelector(eb).scrollIntoView({ block: "center" }), eb);
  await p.click(eb); await p.waitForTimeout(700);
  ok(await inView(p, "#ml-elint"), name + ": ELINT button opens Map overlays at the ELINT section, on screen");
  ok(await inView(p, '#ml-elint #ml-rfi input[data-rfi="on"]'), name + ": the emitter switch is on screen without scrolling");
  if (OUT) await p.screenshot({ path: `${OUT}/radarhub-${name}.png` });
  const tl = await p.evaluate(() => [...document.querySelectorAll("#ml-locked [data-rh], #ml-locked [data-rhi]")].map((e) => e.getAttribute("data-rh") || e.getAttribute("data-rhi")));
  const te = await p.evaluate(() => [...document.querySelectorAll("#ml-elint [data-rh], #ml-elint [data-rhi]")].map((e) => e.getAttribute("data-rh") || e.getAttribute("data-rhi")));
  ok(["cov", "best", "pop"].every((k) => te.includes(k)) && !te.includes("planes"), name + ": ELINT tools listed " + te.join(","));
  ok(["planes", "orbit"].every((k) => tl.includes(k)) && !tl.includes("cov"), name + ": MASINT tools listed " + tl.join(","));
  // open sensors (public layers, a second switch here): one layer, one state, both switches in step
  const os = await p.evaluate(() => window.OSAP_RADARHUB.open_sensors());
  ok(["rad", "plume", "heat", "night"].every((k) => os.includes(k)), name + ": open sensors listed " + os.join(","));
  const mirror = await p.evaluate(async () => {
    const W = window, sl = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    const pairs = { rad: [() => W.OSAP_RAD.on(), '#ml-rad [data-rad="on"]'], plume: [() => W.OSAP_PLUME.on(), '#ml-plume [data-plume="on"]'],
      heat: [() => W.OSAP_DISASTERX.list().some((x) => x.id === "fire" && x.on), null], night: [() => W.OSAP_REF_LAYERS.on("night"), 'input[data-rl="night"]'] };
    for (const k of Object.keys(pairs)) {
      const c = document.querySelector('#ml-locked-open [data-rhx="' + k + '"]'), [on, own] = pairs[k];
      if (!c) { out[k] = "no switch"; continue; }
      c.click(); await sl(150);
      const a = on() === true && (!own || !document.querySelector(own) || document.querySelector(own).checked);
      // turned off at the layer's own control: the MASINT switch follows
      if (k === "heat") W.OSAP_DISASTERX.set("fire", false); else if (own && document.querySelector(own)) document.querySelector(own).click(); else c.click();
      await sl(150);
      out[k] = a && on() === false && c.checked === false ? "ok" : "a=" + a + " on=" + on() + " c=" + c.checked;
    }
    return out;
  });
  ok(Object.values(mirror).every((v) => v === "ok"), name + ": each open-sensor switch turns the public layer on, and follows it off " + JSON.stringify(mirror));
  // a place tool starts at the map centre
  const c = await p.evaluate(() => { const r = window.OSAP_RADARCOV, seen = []; const o = r.open; r.open = (a, b) => seen.push([a, b]); document.querySelector('#ml-elint [data-rh="cov"]').click(); r.open = o; const m = window.__asapMap.getCenter(); return seen.length === 1 && Math.abs(seen[0][0] - m.lat) < 1e-9 && Math.abs(seen[0][1] - m.lng) < 1e-9; });
  ok(c, name + ": Radar coverage starts at the map centre");
  // classic view: the button beside Layers
  await p.evaluate(() => { const x = document.querySelector("#atk-om [data-om=x]"); if (x) x.click(); window.OSAP_ATAK.mode(false); }); await p.waitForTimeout(600);
  // a phone keeps the map tools folded behind Tools, Layers among them: open them as a person would
  if (await p.evaluate(() => window.OSAP_TOOLS && window.OSAP_TOOLS.folded())) { await p.click("#tools-btn"); await p.waitForTimeout(300); }
  ok(await inView(p, ".rhctl button"), name + ": classic view, MASINT button on the map");
  ok(await p.evaluate(() => /MASINT/.test(document.querySelector(".rhctl button").textContent)), name + ": classic button reads MASINT");
  ok(await inView(p, ".elctl button") && await p.evaluate(() => /ELINT/.test(document.querySelector(".elctl button").textContent)), name + ": classic view, ELINT button on the map");
  await p.click(".rhctl button"); await p.waitForTimeout(700);
  ok(await inView(p, "#ml-locked"), name + ": classic view, opens Layers at the section");
  await p.click(".elctl button"); await p.waitForTimeout(700);
  ok(await inView(p, "#ml-elint"), name + ": classic view, ELINT opens Layers at its section");
  if (OUT) await p.screenshot({ path: `${OUT}/radarhub-${name}-classic.png` });
  await p.evaluate(() => window.OSAP_ATAK.mode(true));
  ok(errors.length === 0, name + ": no page errors " + errors.join(" | "));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
