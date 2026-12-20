// Headless check that a shared story link (assets/osap-share.js deepLink, opened by wOpenHit in index.html) still opens its story
// after a refresh changes the copy on show. On 20 Dec 2026 the owner shared an Okinawa story ("U.S. serviceman in Okinawa arrested
// for drunken driving in possible curfew violation") to a teammate; within the hour the feed re-listed it under a new address
// (?comment-order=oldest) and date, the page's same-story rule kept the newer copy, and the link's key matched nothing, so the
// link said the story had "dropped out of OSAP's current feed" although it was still there.
// The test feeds the page made-up "SLK" headlines (placeless, so no place changes their keys) and checks:
//  1. a link made to the replaced (older) copy opens the story (the kept copy carries the old copy's key);
//  2. a link whose key matches nothing but carries t= (the headline's words hashed) opens the story;
//  3. a story only in the feed history, which arrives late, opens once the history is merged;
//  4. a key that matches nothing and has no t= still shows the "dropped out" notice;
//  5. Share works on a story opened before the history merged (the merge numbers records afresh), and its link carries t=.
// Run from the repo root: node tests/share_link_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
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

/* the page's record key (recKey in index.html) and the headline hash (headlineWords + titleHash) */
function fnv(s) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
const recKey = (r) => fnv([r.layer, r.url, r.kind, r.cat, String(r.ts).slice(0, 10), r.place].join("|"));
const titleKey = (t) => fnv(t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim());

const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
const now = Date.now();
const T1 = "SLK widget makers report quarterly figures after long delay";
const T2 = "SLK archive story about committee hearing notes released";
const oldL = "https://example.com/slk/widget-figures", newL = oldL + "?comment-order=oldest";
const oldD = iso(now - 30 * 3600e3), newD = iso(now - 2 * 3600e3), histD = iso(now - 20 * 864e5), histL = "https://example.com/slk/hearing-notes";
const item = (title, link, date) => ({ title, title_en: title, date, link, outlet: "SLK Daily", lang: "en", via: "search", state: false });
const NEWS = "window.ASAP_NEWS=" + JSON.stringify({ asof: iso(now).replace("T", " ") + "Z", sources: [], items: { oki: [item(T1, newL, newD), item(T1, oldL, oldD)] } }) + ";";
const SOCIAL = "window.ASAP_SOCIAL=" + JSON.stringify({ asof: iso(now).replace("T", " ") + "Z", sources: [], items: { oki: [] } }) + ";";
const HIST = "window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST.oki=" + JSON.stringify({ updated: iso(now), news: [item(T2, histL, histD)], social: [] }) + ";";
const rec = (url, ts) => ({ layer: "news", url, kind: "other", cat: "News report", ts, place: "" });

async function open(q, waitMs = 9000) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 420, height: 860 } });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/data\/live\/news\/oki\.js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: NEWS }));
  await ctx.route(/data\/live\/social\/oki\.js/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: SOCIAL }));
  /* the history arrives 4 s late, as on a slow phone, so a link to an older story is opened before it is there */
  await ctx.route(/data\/history\/oki\.js/, async (r) => { await new Promise((z) => setTimeout(z, 4000)); r.fulfill({ status: 200, contentType: "text/javascript", body: HIST }); });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("asap-period", JSON.stringify({ p: "all" })); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.dismiss());
  await p.goto(base + "index.html" + q, { waitUntil: "load" });
  await p.waitForTimeout(waitMs);
  const o = await p.evaluate(() => ({ title: (document.querySelector(".pkgt") || {}).textContent || "", gone: !!document.querySelector(".oshgone") }));
  return { ctx, p, o, errors };
}

{
  const { ctx, o, errors } = await open("?wopen=" + recKey(rec(oldL, oldD)) + "&s=1#oki/timeline");
  ok(o.title.trim() === T1 && !o.gone, "a link to the replaced copy opens the story (" + JSON.stringify(o) + ")");
  ok(!errors.length, "no page errors (" + errors.join("; ") + ")");
  await ctx.close();
}
{
  const { ctx, o } = await open("?wopen=nomatch0000&t=" + titleKey(T1) + "&s=1#oki/timeline");
  ok(o.title.trim() === T1 && !o.gone, "a link with an unknown key but the headline hash opens the story (" + JSON.stringify(o) + ")");
  await ctx.close();
}
{
  const { ctx, o } = await open("?wopen=" + recKey(rec(histL, histD)) + "&s=1#oki/timeline", 14000);
  ok(o.title.trim() === T2 && !o.gone, "a link to a story in the late feed history opens once the history is in (" + JSON.stringify(o) + ")");
  await ctx.close();
}
{
  const { ctx, o } = await open("?wopen=nomatch0000&s=1#oki/timeline", 14000);
  ok(o.gone && !o.title, "an unknown key with no headline hash still says the story dropped out (" + JSON.stringify(o) + ")");
  await ctx.close();
}
{
  const { ctx, p, o } = await open("?wopen=" + recKey(rec(newL, newD)) + "&s=1#oki/timeline");
  ok(o.title.trim() === T1, "the kept copy's own key opens it");
  await p.locator(".pkghead .osh:visible").first().click();
  await p.waitForSelector("#osh-t", { timeout: 10000 }).catch(() => {});
  const link = await p.evaluate(() => (document.querySelector("#osh-t") || {}).value || "");
  ok(link.includes("?wopen=" + recKey(rec(newL, newD)) + "&"), "the Share sheet's link names the story on show");
  ok(new RegExp("[?&]t=" + titleKey(T1) + "&").test(link), "the Share sheet's link carries the headline hash (" + link.split("\n").pop() + ")");
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
