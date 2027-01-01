// The website's step-by-step guides with pictures inside the User guide (assets/osap-guidepics.js, sw.js, netlify.toml /guides/).
// Made-up pages stand in for the website: the list with its plan labels, find, one guide, a guide inside another, a larger picture, Esc one
// step at a time, no script or handler carried over, the words when it can't load, and what opens again with no signal.
// Run from the repo root: node tests/guidepics_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
let fails = 0; const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const tile = (k, id, name, plan, line, more = "") => `<li><button type="button" class="ft-t" data-u="/osap-guide/${k}.html#${id}"><b>${name}</b>${plan.map((p) => `<i class="ft-p ft-${p.toLowerCase()}">${p}</i>`).join(" ")}</button><p>${line}</p>${more}</li>`;
const LIST = `<!doctype html><section id="features"><details class="ft-g" id="ft-map" open><summary><h3>The map</h3><span class="ft-n">2</span><span class="ft-d">Maps</span></summary><ul>${
  tile("map", "base-maps", "Base maps", ["Free", "Full"], "Pick a map.", '<p class="ft-inc">Includes: Country borders.</p>')}${tile("map", "three-d", "3D terrain", ["Full"], "Hills stand up.")}</ul></details>
  <details class="ft-g" id="ft-wx"><summary><h3>Weather</h3><span class="ft-n">1</span><span class="ft-d">Sky</span></summary><ul>${tile("wx", "flood-map", "Flood map", ["Free"], "Flood water from space.")}</ul></details></section>`;
const step = (t, i) => `<li><p>${t}</p><a href="/img/osap-guide/${i}.png" target="_blank"><img loading="lazy" src="/img/osap-guide/${i}.png?v=ab12" width="1240" height="756" alt="x"></a></li>`;
const PAGE = `<!doctype html><main><div class="fg-main"><h1>The map</h1><p class="muted small">The pictures show a sample account.</p>
<section class="fg" id="base-maps"><h2>Base maps <i class="ft-p ft-free">Free</i> <i class="ft-p ft-full">Full</i></h2><p class="fg-w">Where: Toolbar &gt; Base map</p><div class="fg-b">
<p onclick="window.BAD=1">The picture <b>under</b> everything.</p><script>window.BAD=1</script><img src="https://evil.example/x.png" onerror="window.BAD=1"><iframe src="/"></iframe><a href="javascript:window.BAD=1">odd</a>
<h3>Step by step</h3><ol class="hs">${step("Press <b>Base map</b>.", "a-1")}${step("Press <b>Satellite</b>.", "gone")}</ol><p><a href="/osap-guide/wx.html#flood-map">Flood map</a> <a href="/privacy.html">Privacy</a></p>
<details class="fg-part" id="country-borders"><summary><b>Country borders</b> <i class="ft-p ft-full">Full</i><span>Lines.</span></summary><p>Sharp lines.</p></details></div></section></div></main>`;
const PNG = readFileSync("assets/icons/icon-192.png");
let down = false; const asked = [];
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "") || "index.html";
  if (path.startsWith("guides/")) {
    asked.push(path);
    const page = { "guides/list": LIST, "guides/page/map.html": PAGE }[path];
    if (down) { res.writeHead(502); res.end("down"); } else if (page) { res.writeHead(200, { "Content-Type": "text/html" }); res.end(page); }
    else if (path === "guides/img/a-1.png") { res.writeHead(200, { "Content-Type": "image/png" }); res.end(PNG); } else { res.writeHead(404); res.end("<h1>not found</h1>"); }
    return;
  }
  try { const body = await readFile(join(process.cwd(), path)); res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream" }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;

// the three addresses go to the company website and nowhere else
const toml = readFileSync("netlify.toml", "utf8");
for (const [f, t] of [["/guides/list", "/osap.html"], ["/guides/page/*", "/osap-guide/:splat"], ["/guides/img/*", "/img/osap-guide/:splat"]])
  ok(toml.includes(`from = "${f}"\n  to = "https://axiom-intelligence-systems.com${t}"\n  status = 200`), "netlify.toml passes " + f + " through");

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
async function start(sw, size) {
  const ctx = await browser.newContext({ viewport: size || { width: 390, height: 844 }, isMobile: !size, hasTouch: !size, serviceWorkers: sw });
  await ctx.addInitScript(() => { localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); });
  const p = await ctx.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(e.message));
  await p.goto(base + "#th/map"); await p.waitForFunction(() => window.__asapMap && window.OSAP_GUIDE, null, { timeout: 60000 });
  return { ctx, p };
}
{
  const { ctx, p } = await start("block");
  ok(asked.length === 0 && await p.evaluate(() => !window.OSAP_GUIDEPICS), "nothing is loaded before the User guide opens");
  await p.evaluate(() => window.OSAP_GUIDE.open());
  await p.waitForSelector("#guidedlg .gpf", { state: "attached" });
  ok(asked.join() === "guides/list", "opening the User guide asks for the list only", asked);
  const g = await p.evaluate(() => [...document.querySelectorAll("#guidedlg .gpg")].map((d) => [d.querySelector("summary b").textContent, d.querySelectorAll(".gpf").length, d.open]));
  ok(JSON.stringify(g) === '[["The map",2,false],["Weather",1,false]]', "the groups are folded, each with its guides", g);
  ok(await p.evaluate(() => [...document.querySelector('[data-gp="map#base-maps"]').querySelectorAll(".gpp")].map((x) => x.textContent).join()) === "Free,Full", "a guide shows its plan labels");
  await p.fill("#guidedlg .gfind", "borders");
  ok(await p.evaluate(() => [...document.querySelectorAll("#guidedlg .gpf")].map((x) => x.dataset.gp).join() === "map#base-maps" && document.querySelector("#guidedlg .gpg").open), "find opens the group and keeps the matching guide");
  await p.fill("#guidedlg .gfind", "zzzqqq");
  ok(await p.evaluate(() => document.querySelector('#guidedlg [data-gsec="steps"]').hidden && !document.querySelector("#guidedlg .gnone").hidden), "find says when nothing matches");
  await p.fill("#guidedlg .gfind", "");
  await p.click("#guidedlg .gpg summary"); await p.click('[data-gp="map#base-maps"]');
  await p.waitForSelector("#guidedlg .gpsteps");
  await p.waitForFunction(() => document.querySelectorAll("#guidedlg .gpsteps .gpneed").length === 1);
  const v = await p.evaluate(() => { const v = document.querySelector("#guidedlg .gview"), i = v.querySelector(".gpimg img"); return { h: v.querySelector("h2").textContent, where: v.querySelector(".gpw").textContent, note: v.querySelector(".gpnote").textContent,
    steps: v.querySelectorAll(".gpsteps>li").length, img: i.getAttribute("src"), bad: window.BAD, odd: v.querySelectorAll("script,iframe,[onclick],[onerror],a[href^=javascript]").length, srcs: [...v.querySelectorAll("img")].map((x) => x.getAttribute("src")), sw: v.scrollWidth - v.clientWidth, links: [...v.querySelectorAll("a")].map((a) => a.href) }; });
  ok(v.h === "Base maps Free Full" && v.where === "Where: Toolbar > Base map" && /sample account/.test(v.note) && v.steps === 2, "the guide opens with its name, plans, place, note and steps", v);
  ok(v.bad === undefined && v.odd === 0 && v.srcs.every((s) => s.startsWith("guides/img/")), "no script, frame, handler or outside picture is carried over", v.srcs);
  ok(v.links.join() === "https://axiom-intelligence-systems.com/privacy.html", "a website link goes to the website", v.links);
  ok(v.sw <= 1, "no sideways scroll on a phone", v.sw);
  await p.click("#guidedlg .gpimg");
  ok(await p.evaluate(() => { const i = document.querySelector("#guidedlg .gpbig img"); return !!i && document.activeElement.classList.contains("gpx"); }), "a picture opens larger");
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !document.querySelector(".gpbig") && window.OSAP_GUIDEPICS.isOpen()), "Esc closes the picture first");
  await p.evaluate(() => { window.OSAP_PDF.print = (o) => { window.PRINTED = [o.title, o.root.className]; }; });
  await p.click('#guidedlg [data-g="print"]'); await p.waitForFunction(() => window.PRINTED);
  ok((await p.evaluate(() => window.PRINTED.join())) === "AXIOM OSAP guide: Base maps,gview", "Export PDF prints the open guide");
  await p.click("#guidedlg .gplink"); await p.waitForFunction(() => /could not load/.test(document.querySelector("#guidedlg .gview").textContent));
  ok(await p.evaluate(() => !!document.querySelector("#guidedlg .gview .gpneed + button")), "a guide that is not there says so and offers Try again");
  await p.evaluate(() => window.OSAP_GUIDEPICS.open("map", "country-borders")); await p.waitForSelector('#guidedlg [data-gpid="country-borders"][open]');
  ok(true, "a guide inside another opens unfolded");
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !window.OSAP_GUIDEPICS.isOpen() && window.OSAP_GUIDE.isOpen()), "Esc goes back to the User guide");
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !window.OSAP_GUIDE.isOpen()), "Esc again closes it");
  ok(p.errs.length === 0, "no page errors", p.errs);
  await ctx.close();
}
{ // no signal: what was opened opens again, the rest says it needs a connection
  const { ctx, p } = await start("allow", { width: 1280, height: 800 });
  await p.evaluate(() => navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready));
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 });
  const see = async () => { await p.evaluate(() => { window.OSAP_GUIDE.open(); }); await p.waitForSelector("#guidedlg .gpf", { state: "attached" }); await p.evaluate(() => window.OSAP_GUIDEPICS.open("map", "base-maps")); await p.waitForSelector("#guidedlg .gpsteps");
    await p.waitForFunction(() => { const i = document.querySelector("#guidedlg .gpimg img"); return i && i.complete && i.naturalWidth > 0; }); };
  await see(); await p.waitForFunction(() => caches.open("osap-guides").then((c) => c.keys()).then((k) => k.length === 3));
  ok(await p.evaluate(async () => { for (const k of await caches.keys()) if (k !== "osap-guides") for (const r of await (await caches.open(k)).keys()) if (/\/guides\//.test(r.url)) return false; return true; }), "guides are kept in their own store only");
  down = true; await p.reload(); await p.waitForFunction(() => window.__asapMap && window.OSAP_GUIDE, null, { timeout: 60000 });
  await see(); ok(true, "a guide opened before opens again when the website does not answer, picture included");
  await p.evaluate(() => caches.delete("osap-guides")); await p.reload(); await p.waitForFunction(() => window.__asapMap && window.OSAP_GUIDE, null, { timeout: 60000 });
  await p.evaluate(() => window.OSAP_GUIDE.open()); await p.waitForSelector("#guidedlg [data-gpics] button");
  ok(/need a connection/.test(await p.textContent("#guidedlg [data-gpics]")), "the list says it needs a connection");
  down = false; await p.click("#guidedlg [data-gpics] button"); await p.waitForSelector("#guidedlg .gpf", { state: "attached" });
  ok(true, "Try again loads it");
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} check(s) failed` : "all picture guide checks passed");
process.exit(fails ? 1 : 0);
