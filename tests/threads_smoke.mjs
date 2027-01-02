// Headless check of Go deeper (assets/osap-threads.js) from Today > Story coverage (assets/osap-coverage.js) on the United States
// with the stored data/live/threads/us.js: Most covered lists story threads, each with its outlet and report counts and a Go deeper
// button; Go deeper opens the biggest one in layers (its parts, each part's stories, each story's reports with the outlets' own
// links), the timeline oldest first, Check it (who carried it, differing figures, matched fact-checks, never a verdict), the connections (names, each with other headlines), a Linked note kept on this device with
// when and by whom, a connection to another threaded story opening it one layer deeper with a trail back, and Escape closing it.
// On a 390 px phone the view fits the screen and nothing scrolls sideways. The page throws nothing. External hosts are blocked.
// Writes screenshots to SHOTS (default: none).
// Run from the repo root: node tests/threads_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "", CC = process.env.CC || "us";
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
const want = await readFile(join(root, `data/live/threads/${CC}.js`), "utf8").then((t) => { const w = {}; new Function("window", t)(w); return w.OSAP_THREADS; });
if (!want.threads.length) { console.log("SKIP no thread in the stored file"); process.exit(0); }

async function open(opts) {
  const ctx = await browser.newContext({ serviceWorkers: "block", ...opts });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "today"); } catch (e) {} });
  const p = await ctx.newPage(); const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base + "#" + CC + "/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TODAY && window.OSAP_COVERAGEQ && window.OSAP_THREADSQ && window.TSAP, null, { timeout: 60000 });
  await p.evaluate(() => { if (!window.OSAP_TODAY.isOpen()) window.OSAP_TODAY.show(); });
  await p.waitForFunction(() => document.querySelectorAll("#td-cover .cvlist > li.cvth").length > 0, null, { timeout: 30000 });
  return { p, ctx, errors };
}
{
  const { p, ctx, errors } = await open({ viewport: { width: 1600, height: 1000 } });
  const top = await p.evaluate(() => [...document.querySelectorAll("#td-cover .cvlist > li")].map((li) => ({ meta: li.querySelector(".cvmeta").textContent, deep: !!li.querySelector("[data-cvdeep]"), brk: !!li.querySelector(".cvbrk") })));
  const t0 = want.threads[0];
  ok(top.length === Math.min(10, want.threads.length), `Most covered lists the story threads (${top.length})`);
  // threads breaking now (data/live/breaking.js) come first; the biggest one follows them unless it is one of them
  const at = top.findIndex((x) => new RegExp("^" + t0.n + " outlets?, " + t0.r + " reports?").test(x.meta));
  ok(at >= 0 && top.slice(0, at).every((x) => x.brk), `the biggest thread shows outlets and reports, below only threads breaking now (${at}: ${at >= 0 && top[at].meta.slice(0, 50)})`);
  ok(top.every((x) => x.deep), "every thread has a Go deeper button");
  await p.locator("#td-cover").scrollIntoViewIfNeeded();
  if (SHOTS) await p.locator("#td-cover").screenshot({ path: SHOTS + "/threads-list.png" });

  // the thread with the most connections that lead to another threaded story, so the deeper layer is tested too
  const pick = want.threads.find((t) => t.names.some((n) => n[3].some((l) => l[5]))) || t0;
  await p.click(`#td-cover [data-cvdeep="${pick.id}"]`);
  await p.waitForSelector("#thv .thpart");
  const parts = await p.evaluate(() => [...document.querySelectorAll("#thv .thpart")].map((d) => ({ k: d.getAttribute("data-part"), open: d.open, n: d.querySelectorAll(".ths > li").length })));
  const wantParts = pick.parts.map((x) => x[0]);
  ok(parts.length === wantParts.length && parts.every((x) => wantParts.includes(x.k)), `the story opens in its parts (${parts.map((x) => x.k + ":" + x.n).join(" ")})`);
  ok(parts[0] && parts[0].open && parts.slice(1).every((x) => !x.open), "the first part is open, the rest closed");
  ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("thx")), "focus moves to the close button");
  await p.click("#thv .thpart[open] .threp > summary");
  const reps = await p.evaluate(() => [...document.querySelectorAll("#thv .threp[open] li a")].map((a) => [a.href, a.target, a.rel]));
  ok(reps.length >= 1 && reps.every(([h, t, r]) => /^https?:/.test(h) && t === "_blank" && /noopener/.test(r)), `a story's reports link each outlet's own page (${reps.length})`);
  const said = await p.evaluate(() => { const d = document.querySelector('#thv .thpart[data-part="said"]'); return !d || [...d.querySelectorAll(".ths > li")].every((li) => li.querySelector(".thclaim")); });
  ok(said, "every line under What officials say is tagged as a claim");
  if (SHOTS) await p.locator("#thv .thp").screenshot({ path: SHOTS + "/threads-parts.png" });

  await p.click('#thv [data-thtab="dev"]');
  const dev = await p.evaluate(() => [...document.querySelectorAll("#thv ol.thdev > li .thwhen")].map((x) => x.textContent));
  ok(dev.length === pick.dev.length, `the timeline lists each strand's first report (${dev.length})`);
  const devMs = pick.dev.map((i) => Date.parse(pick.rows[i][4].slice(0, 16) + "Z"));
  ok(devMs.every((v, i) => !i || v >= devMs[i - 1]), "the timeline runs oldest first");
  ok(dev.every((x) => /Z/.test(x)), "every timeline time shows Zulu");
  if (SHOTS) await p.locator("#thv .thp").screenshot({ path: SHOTS + "/threads-timeline.png" });
  // a strand whose first headline shares few words with the story says so, and only those (the scorecard's word test)
  const { want: offWant, got: offGot } = await p.evaluate((t) => {
    const Q = window.OSAP_THREADSQ;
    return { want: t.dev.map((i) => Q._t.fewWords(t, t.rows[i])), got: [...document.querySelectorAll("#thv .thdev > li")].map((li) => !!li.querySelector(".thoff")) };
  }, pick);
  ok(JSON.stringify(offWant) === JSON.stringify(offGot), `the timeline marks exactly the strands with few shared words (${offGot.filter(Boolean).length} of ${offGot.length})`);
  const offSaid = await p.evaluate(() => (document.querySelector("#thv .thbody .thnote") || {}).textContent || ""), offN = offWant.filter(Boolean).length;
  ok(offN ? offSaid.includes(offN + " of the " + offWant.length + " headline") : !/different story/.test(offSaid), `the note above the timeline says how many are marked (${offN})`);
  const fx = await p.evaluate(() => {
    const F = window.OSAP_THREADSQ._t.fewWords, t = { t: "Bus driver killed by falling rock", u: "https://a.example/lead", w: ["rock", "bus", "driver", "fall"] };
    return [F(t, ["X", "other", "dom", "au", "2026-12-06T01:00", "https://b.example/1", "Police suspect car in street race"]),
      F(t, ["Y", "other", "dom", "au", "2026-12-06T02:00", "https://b.example/2", "Rock falls on bus, driver killed"]),
      F(t, ["Z", "other", "dom", "au", "2026-12-06T03:00", "https://a.example/lead", "Totally other words"]),
      F({ t: "Nidal Hasan appeal", w: ["execut", "hasan"] }, ["V", "other", "out", "af", "2026-12-05T10:17", "https://c.example/", "Court clears way for Hasan execution"])];
  });
  ok(JSON.stringify(fx) === "[true,false,false,false]", "few-words test: off-topic marked; same words, the lead itself and a shared word start are not " + JSON.stringify(fx));
  const scWords = (await import("../tools/threads_lib.mjs")).stems;
  const sameStems = await p.evaluate((hs) => hs.map((h) => window.OSAP_THREADSQ._t.stemsOf(h).sort().join(" ")), ["Flights suspended after the floods died down", "Bona afluència de públic a la fira de Nadal", "Наводнение в Бангкоке: 12 погибших"]);
  ok(sameStems.every((x, i) => x === [...scWords(["Flights suspended after the floods died down", "Bona afluència de públic a la fira de Nadal", "Наводнение в Бангкоке: 12 погибших"][i])].sort().join(" ")), "the page's word test matches Go deeper's own (tools/threads_lib.mjs stems)");

  await p.click('#thv [data-thtab="conn"]');
  const names = await p.evaluate(() => [...document.querySelectorAll("#thv .thnames button")].map((b) => b.getAttribute("data-thname")));
  ok(names.length === pick.names.length, `Connections lists the names (${names.slice(0, 6).join(", ")})`);
  const withGo = pick.names.find((n) => n[3].some((l) => l[5]));
  if (withGo) await p.click(`#thv [data-thname="${withGo[0].replace(/"/g, '\\"')}"]`);
  ok(await p.evaluate(() => /not a link/.test(document.querySelector("#thv .thnote").textContent)), "Connections says a shared name is not a link");
  await p.click("#thv .ths > li [data-thmark=linked]");
  const note = await p.evaluate(() => JSON.parse(localStorage.getItem("osap-thread-links") || "[]"));
  ok(note.length === 1 && note[0].decision === "linked" && note[0].by === "this device" && /^\d{4}-/.test(note[0].at) && note[0].thread === "" + CC + ":" + pick.id && note[0].name === (withGo || pick.names[0])[0],
    `Linked keeps a note on this device with when and by whom (${JSON.stringify(note[0] || {}).slice(0, 120)})`);
  ok(await p.evaluate(() => document.querySelector("#thv .ths > li [data-thmark=linked]").getAttribute("aria-pressed") === "true"), "the Linked mark shows");
  await p.click("#thv .ths > li [data-thmark=linked]");
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem("osap-thread-links") || "[]").length === 0), "pressing Linked again takes the note back");
  if (SHOTS) await p.locator("#thv .thp").screenshot({ path: SHOTS + "/threads-connections.png" });
  if (withGo) {
    const go = withGo[3].find((l) => l[5])[5];
    await p.click(`#thv [data-thgo="${go}"]`);
    await p.waitForFunction(() => document.querySelector("#thv .thpart") && document.querySelectorAll("#thv .thtrail button").length === 1, null, { timeout: 20000 });
    ok(true, `a connection opens that story one layer deeper with a trail back (${go})`);
    await p.click("#thv .thtrail button");
    ok(await p.evaluate(() => !document.querySelector("#thv .thtrail button")), "the trail goes back to the first story");
  } else console.log("SKIP no connection leads to another threaded story");

  await p.click('#thv [data-thtab="all"]');
  const all = await p.evaluate(() => document.querySelectorAll("#thv .thbody .ths > li").length);
  ok(all === Math.min(pick.rows.length, pick.r), `All reports lists every report (${all})`);
  const ofx = await p.evaluate(() => [document.querySelectorAll("#thv .thbody .ofx").length, !!(window.OSAP_OUTLETFACTS && window.OSAP_OUTLETFACTS.hosts)]);
  ok(!ofx[1] || ofx[0] > 0, `reports show About this outlet where the outlet has a record (${ofx[0]})`);
  ok(await p.evaluate(() => /[0-9a-f]{64}/.test(document.querySelector("#thv .thfoot code").textContent)), "the story's SHA-256 fingerprint shows");
  // Check it: who carried it, differing figures, officials' claims, published fact-checks (may relate), never a verdict
  await p.click('#thv [data-thtab="check"]');
  const ck = await p.evaluate(() => ({ h: [...document.querySelectorAll("#thv .thck h3")].map((x) => x.textContent), note: document.querySelector("#thv .thnote").textContent,
    fc: [...document.querySelectorAll("#thv .thck .ths > li a.tht")].map((a) => [a.href, a.target, a.rel]) }));
  ok(ck.h[0] === "Who carried it" && ck.h.includes("Published fact-checks that may relate") && ck.h.includes("Check it yourself"), `Check it shows its sections (${ck.h.join(" | ")})`);
  ok(/does not rate a story true or false/.test(ck.note), "Check it says OSAP gives no verdict of its own");
  ok(ck.fc.length === (pick.fc || []).length && ck.fc.every(([h, t, r]) => /^https?:/.test(h) && t === "_blank" && /noopener/.test(r)), `each matched fact-check links the fact-checker's own page (${ck.fc.length})`);
  ok(ck.h.includes("Figures differ between reports") === !!(pick.fig && pick.fig.length), "differing figures show when the reports give them");
  // a thread whose reports give different figures, and one with a fact-check, opened straight from the API
  for (const [what, t] of [["figures", want.threads.find((x) => x.fig)], ["fact-checks", want.threads.find((x) => x.fc)]]) {
    if (!t) { console.log("SKIP no thread with " + what + " in the stored file"); continue; }
    await p.evaluate(([cc, id]) => window.OSAP_THREADSQ.open(cc, id), [CC, t.id]);
    await p.waitForSelector("#thv .thpart");
    await p.click('#thv [data-thtab="check"]');
    const got = await p.evaluate(() => ({ fig: document.querySelectorAll("#thv .thfig").length, fc: document.querySelectorAll("#thv .thck .ths > li").length }));
    ok(what === "figures" ? got.fig === t.fig.length : got.fc === t.fc.length, `Check it shows a story's ${what} (${JSON.stringify(got)})`);
    if (SHOTS) await p.locator("#thv .thp").screenshot({ path: SHOTS + "/threads-check-" + what + ".png" });
  }
  await p.keyboard.press("Escape");
  ok(await p.evaluate(() => !document.getElementById("thv")), "Escape closes it");
  ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
{
  const { p, ctx, errors } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const sx = await p.evaluate(() => { const t = document.getElementById("today"); return t.scrollWidth - t.clientWidth; });
  ok(sx <= 1, `phone: the list does not scroll sideways (${sx} px)`);
  await p.locator("#td-cover").scrollIntoViewIfNeeded();
  if (SHOTS) await p.screenshot({ path: SHOTS + "/threads-phone-list.png" });
  await p.click("#td-cover [data-cvdeep]");
  await p.waitForSelector("#thv .thpart");
  for (const tab of ["parts", "dev", "check", "conn", "all"]) {
    await p.click(`#thv [data-thtab="${tab}"]`);
    const fit = await p.evaluate(() => { const b = document.querySelector("#thv .thbody"), r = document.querySelector("#thv .thp").getBoundingClientRect();
      return { sx: b.scrollWidth - b.clientWidth, w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight }; });
    ok(fit.sx <= 1 && fit.w <= fit.vw && fit.h <= fit.vh, `phone ${tab}: fits the screen, nothing sideways (${JSON.stringify(fit)})`);
    const small = await p.evaluate(() => [...document.querySelectorAll("#thv .thbar button,#thv .thtop button,#thv .thtabs button,#thv .thbody button,#thv .threp > summary,#thv ul.ths > li > a.tht,#thv ol.thdev a.tht")]
      .map((e) => [e, e.getBoundingClientRect().height]).filter(([e, h]) => h && h < (e.matches("a.tht") ? 35.5 : 43.5)).map(([e, h]) => e.textContent.trim().slice(0, 30) + " " + Math.round(h)));
    ok(!small.length, `phone ${tab}: every button, fold and headline is tall enough for a finger${small.length ? ": " + small.slice(0, 5).join(" | ") : ""}`);
    if (SHOTS && tab === "parts") await p.screenshot({ path: SHOTS + "/threads-phone-parts.png" });
    if (SHOTS && tab === "check") await p.screenshot({ path: SHOTS + "/threads-phone-check.png" });
    if (SHOTS && tab === "conn") await p.screenshot({ path: SHOTS + "/threads-phone-connections.png" });
  }
  // the headline, summary and buttons scroll away; Close and the tabs stay, and the story gets most of the screen
  const roll = await p.evaluate(() => { const P = document.querySelector("#thv .thp"), box = (s) => document.querySelector("#thv " + s).getBoundingClientRect(); P.scrollTop = 1e6;
    return { rolled: P.scrollTop, close: box(".thx").top, bar: box(".thbar").bottom, nav: box(".thnav").top, used: Math.round(box(".thnav").bottom), h2: box("h2").bottom, vh: innerHeight }; });
  ok(roll.rolled > 200 && roll.close >= 0 && Math.abs(roll.nav - roll.bar) <= 1 && roll.h2 < roll.bar && roll.used < roll.vh * 0.2, `phone: scrolled down, only Close and the tabs stay at the top (${JSON.stringify(roll)})`);
  await p.click('#thv [data-thtab="dev"]');
  const start = await p.evaluate(() => Math.round(document.querySelector("#thv .thbody").getBoundingClientRect().top - document.querySelector("#thv .thnav").getBoundingClientRect().bottom));
  ok(start >= -1, `phone: another tab opens at its beginning, not part-way down (${start} px below the tabs)`);
  await p.click("#thv [data-findin]"); await p.waitForSelector("#thv .ofind");
  const finds = await p.evaluate(() => [...document.querySelectorAll("#thv .ofind, #thv .ofind button")].filter((e) => e.offsetWidth).map((e) => Math.round(e.getBoundingClientRect().right)));
  ok(finds.length > 2 && Math.max(...finds) <= 390, `phone: Find fits the screen, with its arrows and Close (right edges ${JSON.stringify(finds)})`);
  await p.click("#thv [data-thclose]");
  ok(await p.evaluate(() => !document.getElementById("thv")), "phone: × closes it");
  ok(!errors.length, "phone: no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await ctx.close();
}
await browser.close(); server.close();
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("threads smoke: all passed");
