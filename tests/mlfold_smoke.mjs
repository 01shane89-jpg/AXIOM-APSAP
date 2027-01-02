// Headless check of the shorter Map overlays panel (assets/osap-mlfold.js) and the headed Settings list (assets/osap-tidy.js):
// the Overlays panel gets a find box and a chip per section; every section and Your marks starts folded, layers that are on stay on;
// Fold all makes the panel far shorter and a chip opens its section again; a heading folds and opens its section, and what was
// opened survives a reload but not a new session; typing "ships" leaves only the Ships section;
// a switch turned on shows in its chip and heading, which count layers and not settings; a phone has no sideways scroll; the Settings gear shows its four headings.
// Run from the repo root: node tests/mlfold_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg" };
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
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }
async function open(opts) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("osap-home", "map"); sessionStorage.setItem("osap-today", "0"); } });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(base + "#th/map");
  await p.waitForFunction(() => window.__asapMap && window.OSAP_ATAK && window.OSAP_MLFOLD, null, { timeout: 60000 });
  await p.waitForTimeout(1500);
  return { ctx, p, errs };
}
const overlays = async (p) => { await p.click('#atk-tools [data-atk="overlays"]'); await p.waitForSelector("#atk-om .mlnav .mlchips button", { timeout: 15000 }); await p.waitForTimeout(300); };
const height = (p) => p.evaluate(() => document.querySelector("#atk-om .atk-omb").scrollHeight);

// ---------- desktop ----------
{
  const { ctx, p, errs } = await open({ viewport: { width: 1440, height: 900 } });
  await overlays(p);
  const S = await p.evaluate(() => window.OSAP_MLFOLD.sections());
  ok(S.length >= 10, "Overlays has its sections", S.length);
  ok(S.some((s) => /Infrastructure/.test(s.name)) && S.some((s) => /Ships/.test(s.name)), "Infrastructure and Ships are sections", S.map((s) => s.name));
  ok(!S.some((s) => /^(Base map|Grid)$/.test(s.name)), "rows the toolbar does not show (Base map, classic Grid) get no chip");
  ok(await p.locator("#atk-om .mlnav .mlchips button").count() === S.length, "one chip per section");
  ok(await p.locator("#atk-om .mlnav .mlfind").isVisible(), "the find box shows");
  ok(S.every((s) => s.shut), "every section starts folded");
  // the count beside a section is layers that are on: with none on, no settings that are on by default (ship kinds, map labels) count
  const set0 = await p.evaluate(() => [...document.querySelectorAll("#ml-panel .mlsec input[type=checkbox]:checked")].length);
  ok(set0 > 10 && S.every((s) => !s.on) && await p.locator("#atk-om .mlchips button.on, #atk-om .mlsec > [data-on]").count() === 0, "no layer on: no section counts any, though settings are on by default", { set0, on: S.filter((s) => s.on).map((s) => s.name + " " + s.on) });
  ok(await p.locator("#ml-infra > .mlh").isVisible() && !(await p.locator("#ml-infra .mlrow").first().isVisible()), "a folded section shows its heading only");
  // the folds of the old version, kept on the device, are gone
  ok(await p.evaluate(() => localStorage.getItem("osap-mlfold")) === null, "nothing about folds is kept on the device");
  // Your marks folds too, without a chip of its own
  const mk = p.locator("#atk-om section:has(> #atk-marks) > h3");
  ok(await mk.isVisible() && !(await p.locator("#atk-marks").isVisible()), "Your marks starts folded");
  await mk.click(); ok(await p.locator("#atk-marks").isVisible() && await mk.getAttribute("aria-expanded") === "true", "its heading opens it");
  await mk.focus(); await p.keyboard.press("Enter"); ok(!(await p.locator("#atk-marks").isVisible()), "Enter on its heading folds it again");
  // folding only changes what the list shows: a layer that is on stays on
  await p.click("#ml-infra > .mlh"); const lay = p.locator("#ml-infra input[type=checkbox]").first(); await lay.check(); await p.waitForTimeout(300);
  await p.click("#ml-infra > .mlh"); await p.waitForTimeout(200);
  ok(await lay.isChecked() && !(await lay.isVisible()) && /^\d+ on$/.test(await p.getAttribute("#ml-infra > .mlh", "data-on") || ""), "a folded section keeps its layer on and says so");
  await lay.evaluate((i) => i.click()); await p.waitForTimeout(300);
  await p.click('#atk-om [data-mlall="open"]'); await p.waitForTimeout(250);
  ok(await p.locator("#atk-marks").isVisible(), "Open all opens Your marks too");
  const moves = await p.evaluate(() => new Promise((res) => { let n = 0; const mo = new MutationObserver((r) => { n += r.length; }); mo.observe(document.getElementById("ml-panel"), { childList: true }); setTimeout(() => { mo.disconnect(); res(n); }, 1500); }));
  ok(moves < 5, "the panel settles (the bar and the section order do not keep moving)", moves);
  const tall = await height(p);
  await p.click('#atk-om [data-mlall="shut"]'); await p.waitForTimeout(250);
  const short = await height(p);
  ok(short < tall / 3, "Fold all makes the panel much shorter", { tall, short });
  ok((await p.evaluate(() => window.OSAP_MLFOLD.sections())).every((s) => s.shut), "every section folded");
  // a chip opens its section and goes to it
  const shipsI = S.findIndex((s) => /^Ships/.test(s.name));
  await p.click(`#atk-om .mlchips [data-mlgo="${shipsI}"]`); await p.waitForTimeout(300);
  ok(await p.locator("#ml-sea .mlrow").first().isVisible(), "the Ships chip opens Ships");
  // a heading folds and opens its section; the choice survives a reload
  await p.click("#ml-sea > .mlh"); await p.waitForTimeout(200);
  ok(!(await p.locator("#ml-sea .mlrow").first().isVisible()), "the Ships heading folds Ships");
  await p.click("#ml-sea > .mlh"); await p.waitForTimeout(200);
  ok(await p.locator("#ml-sea .mlrow").first().isVisible(), "and opens it again");
  ok(await p.getAttribute("#ml-sea > .mlh", "aria-expanded") === "true", "the heading says it is open");
  await p.focus("#ml-air > .mlh"); await p.keyboard.press("Enter"); await p.waitForTimeout(200);
  ok(await p.getAttribute("#ml-air > .mlh", "aria-expanded") === "true", "Enter on a heading opens it");
  await p.reload(); await p.waitForFunction(() => window.__asapMap && window.OSAP_MLFOLD, null, { timeout: 60000 }); await p.waitForTimeout(1500);
  await overlays(p);
  const R = await p.evaluate(() => window.OSAP_MLFOLD.sections());
  ok(R.find((s) => /^Ships/.test(s.name)).shut === false && R.find((s) => /^Infrastructure/.test(s.name)).shut === true, "what was opened stays open after a reload, the rest stays folded");
  const fresh = await ctx.newPage(); await fresh.goto(base + "#th/map");   // a new tab in the same browser: a new session
  await fresh.waitForFunction(() => window.__asapMap && window.OSAP_ATAK && window.OSAP_MLFOLD, null, { timeout: 60000 }); await fresh.waitForTimeout(1500);
  await overlays(fresh);
  ok((await fresh.evaluate(() => window.OSAP_MLFOLD.sections())).every((s) => s.shut), "a new session starts with every section folded");
  await fresh.close();
  await p.click('#atk-om [data-mlall="open"]'); await p.waitForTimeout(250);
  ok((await p.evaluate(() => window.OSAP_MLFOLD.sections())).every((s) => !s.shut), "Open all opens every section");
  // the find box
  await p.fill("#atk-om .mlfind", "ships"); await p.waitForTimeout(250);
  const vis = await p.evaluate(() => [...document.querySelectorAll("#atk-om .mlsec")].filter((s) => s.getClientRects().length).map((s) => s.id));
  ok(vis.includes("ml-sea") && !vis.includes("ml-elev"), "ships leaves the Ships section", vis);
  await p.fill("#atk-om .mlfind", "power plants"); await p.waitForTimeout(250);
  ok(await p.locator("#ml-infra .mlrow", { hasText: "Power plants" }).first().isVisible() && !(await p.locator("#ml-infra .mlrow", { hasText: "Dams" }).first().isVisible()), "power plants shows that row and hides Dams");
  await p.fill("#atk-om .mlfind", "zzqx"); await p.waitForTimeout(250);
  ok(await p.evaluate(() => document.querySelector("#atk-om .mlnav").classList.contains("mlfx-empty")), "no match says so");
  await p.focus("#atk-om .mlfind"); await p.keyboard.press("Escape"); await p.waitForTimeout(250);
  ok(await p.inputValue("#atk-om .mlfind") === "" && await p.locator("#ml-elev").isVisible(), "Esc clears the find box and everything is back");
  // a switch turned on shows in its chip and heading
  const box = p.locator("#ml-infra input[type=checkbox]").first();
  await box.check(); await p.waitForTimeout(400);
  ok(/^\d+ on$/.test(await p.getAttribute("#ml-infra > .mlh", "data-on") || ""), "the Infrastructure heading counts what is on");
  ok(await p.evaluate(() => /\d/.test(document.querySelector('#atk-om .mlchips [data-mlgo="' + document.getElementById("ml-infra").getAttribute("data-mlsec") + '"]').textContent)), "and so does its chip");
  await box.uncheck(); await p.waitForTimeout(300);
  // Turn off all layers (QA note, 6 Dec 2026): shown only while a layer is on; turns off layers from two sections, Data sets untouched
  const offBtn = p.locator("#atk-om .mlnav [data-mloff]");
  const ds0 = await p.evaluate(() => [...document.querySelectorAll("#ml-ds input[type=checkbox]")].filter((i) => i.checked).length);
  const before0 = await p.evaluate(() => window.OSAP_ALLLAYERS.onNow().length);
  ok(before0 === 0 && !(await offBtn.isVisible()), "Turn off all layers is hidden when no layer is on (ship kinds, trails and keys are not layers)", await p.evaluate(() => window.OSAP_ALLLAYERS.onNow()));
  const opts0 = await p.evaluate(() => [...document.querySelectorAll("#ml-panel .trkinds input:checked, #ml-panel .trsub input:checked")].length);
  await box.check(); await p.locator("#ml-sea input[type=checkbox]").first().check(); await p.waitForTimeout(400);
  const cn = await p.evaluate(() => window.OSAP_MLFOLD.sections().filter((s) => s.on).map((s) => s.name.replace(/\s+On$/, "") + " " + s.on));
  ok(cn.length === 2 && cn.every((t) => / 1$/.test(t)), "one layer on in each of two sections: each counts 1", cn);
  const n1 = await p.evaluate(() => window.OSAP_ALLLAYERS.onNow().length);
  ok(n1 >= 2 && await offBtn.isVisible() && new RegExp("\\(" + n1 + "\\)").test(await offBtn.textContent()), "Turn off all layers shows with how many are on", { n1, t: await offBtn.textContent() });
  await offBtn.click();
  await p.waitForFunction(() => !window.OSAP_ALLLAYERS.state().busy && window.OSAP_ALLLAYERS.onNow().length === 0, null, { timeout: 30000 });
  ok(!(await box.isChecked()) && !(await p.locator("#ml-sea input[type=checkbox]").first().isChecked()), "Turn off all layers turned both off");
  ok(!(await offBtn.isVisible()), "and the button goes once nothing is on");
  ok(await p.evaluate(() => [...document.querySelectorAll("#ml-ds input[type=checkbox]")].filter((i) => i.checked).length) === ds0, "Data sets are left as they were", ds0);
  ok(await p.evaluate(() => [...document.querySelectorAll("#ml-panel .trkinds input:checked, #ml-panel .trsub input:checked")].length) === opts0, "ship kinds and trail options are left as they were", opts0);
  ok(/turned off\./.test(await p.textContent("#atk-om .mlallnote")), "it says what it did", await p.textContent("#atk-om .mlallnote"));
  // Settings headings
  await p.keyboard.press("Escape");
  await p.evaluate(() => document.getElementById("tidy-set").click()); await p.waitForTimeout(300);
  const H = await p.evaluate(() => [...document.querySelectorAll("#tidy-pop .tphd")].map((h) => h.textContent));
  ok(H.join("|") === "Display|Location and privacy|Data and devices|Setup, help and safety", "Settings shows its four headings", H);
  ok(errs.length === 0, "desktop: no page errors", errs);
  await ctx.close();
}
// ---------- every theme: the find bar is readable (it once sat white with near-white words on dark themes) ----------
{
  const { ctx, p, errs } = await open({ viewport: { width: 1280, height: 860 } });
  await overlays(p);
  for (const th of ["light", "grey", "dark"]) {
    const r = await p.evaluate((th) => {
      if (th === "light") document.documentElement.removeAttribute("data-map"); else document.documentElement.setAttribute("data-map", th);
      const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
      const lum = (c) => { const [r, g, b] = rgb(c).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const solid = (el) => { for (; el; el = el.parentElement) { const c = getComputedStyle(el).backgroundColor; const a = rgb(c); if (a.length === 3 || a[3] > 0) return c; } return "rgb(255,255,255)"; };
      const out = {};
      for (const [k, sel] of [["chip", "#atk-om .mlchips button"], ["fold", "#atk-om .mlfoldall"], ["find", "#atk-om .mlfind"]]) { const el = document.querySelector(sel); out[k] = +ratio(getComputedStyle(el).color, solid(el)).toFixed(2); }
      out.bar = solid(document.querySelector("#atk-om .mlnav")); out.panel = solid(document.querySelector("#atk-om"));
      return out;
    }, th);
    ok(r.chip >= 4.5 && r.fold >= 4.5 && r.find >= 4.5, th + " theme: find box and chips are readable (contrast 4.5+)", r);
    ok(r.bar === r.panel, th + " theme: the find bar matches the panel background", r);
    if (process.env.SHOTS) await p.locator("#atk-om").screenshot({ path: process.env.SHOTS + "/overlays-" + th + ".png" });
  }
  await p.evaluate(() => document.documentElement.removeAttribute("data-map"));
  ok(errs.length === 0, "themes: no page errors", errs);
  await ctx.close();
}
// ---------- phone ----------
{
  const { ctx, p, errs } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await overlays(p);
  ok(await p.evaluate(() => { const b = document.querySelector("#atk-om .atk-omb"); return b.scrollWidth <= b.clientWidth + 1; }), "phone: no sideways scroll in Overlays");
  await p.fill("#atk-om .mlfind", "aircraft"); await p.waitForTimeout(250);
  ok(await p.locator("#ml-air").isVisible(), "phone: aircraft finds Live aircraft");
  ok(errs.length === 0, "phone: no page errors", errs);
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
