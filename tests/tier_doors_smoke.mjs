// One lock for every door (feature audit 21 Dec 2026). The plan locks used to sit on the toolbar buttons and the Data sets rows
// only, so other ways into a paid tool opened it without the plan: the long-press ring (Route, Point, NAI/TAI, Watch, Medical
// plan, Evacuate), Reports > Medical plan, the Route panel's Plan an evacuation, Overlays > Communications infrastructure and the
// left column's folder tree (Map overlays switches). Each door now asks OSAP_TIER.tool() first (assets/osap-tier.js).
// This test gives the page a Free, then a Full account (api/osap-account answered by the real function's rules) and
// presses each door: a plan without the tool must see the plans sheet and not the tool; a plan with it must see the tool.
// Run from the repo root: node tests/tier_doors_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { rulesForPage } from "../tools/tiers.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };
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

async function open(tier, owner = false) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { sessionStorage.setItem("osap-mlfold-open", '{"*":1}'); } catch (e) {} }); // Map overlays starts folded: this test works inside its sections
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok", refresh_token: "tok", until: Date.now() + 36e5 })); } catch (e) {} });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  const acct = { gate: true, signedIn: true, uid: "u1", email: "tester@example.com", tier, owner, staff: null, qa: null, terms: { version: 999, accepted: true, at: "2026-12-21T00:00:00Z" }, rules: { ...rulesForPage(), course: null }, stripe: null };
  await ctx.route(/\/api\/osap-account/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(acct) }));
  await ctx.route(/\/\.netlify\/identity\//, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ id: "u1", email: acct.email, app_metadata: { roles: [tier] }, access_token: "tok", refresh_token: "tok", expires_in: 3600 }) }));
  const p = await ctx.newPage();
  const errors = []; p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(base, { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.TSAP && window.OSAP_ATAK && window.OSAP_TIER && window.OSAP_TIER.on(), null, { timeout: 90000 });
  await p.waitForTimeout(2500);
  await p.evaluate(() => { if (window.OSAP_TODAY && window.OSAP_TODAY.isOpen()) { const b = document.querySelector(".tdmap"); if (b) b.click(); } });
  await p.waitForTimeout(500);
  return { ctx, p, errors };
}
const shown = (p, s) => p.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length && !e.closest("[hidden]") && getComputedStyle(e).visibility !== "hidden"), s);
const sheet = (p) => shown(p, "#tierdlg");
async function ring(p, label) {
  const b = await p.locator("#map").boundingBox();
  await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: "right" });
  await p.locator("#atk-ring [data-rk]").first().waitFor({ timeout: 5000 });
  await p.locator(`#atk-ring button:has-text("${label}")`).first().click();
}
async function ringPlans(p, pk) { await ring(p, "Plans"); await p.locator(`#atk-pop [data-pk="${pk}"]`).click({ timeout: 5000 }); }
async function plans(p, k) { await p.locator('#atk-tools [data-atk="plans"]').click(); await p.locator(`#atk-pop [data-pk="${k}"]`).first().click({ timeout: 5000 }); }
async function report(p, label) { await p.locator("#tidy-rep").click(); await p.locator(`#tidy-pop button:has-text("${label}")`).first().click({ timeout: 5000 }); }

// [door, the plan its tool needs, how to press it, what shows when the tool opened]
const DOORS = [
  ["ring > Route", "full", (p) => ring(p, "Route"), "#rail-sof #rt-modes"],
  ["ring > Point", "full", (p) => ring(p, "Point"), "#pt-ed"],
  ["ring > NAI/TAI", "full", (p) => ring(p, "NAI/TAI"), "#area-ctl, #rail-feat"],
  ["ring > Watch", "full", (p) => ring(p, "Watch"), "#watchdlg"],
  ["ring > Satellite", "full", (p) => ring(p, "Satellite"), "#satba"],
  ["ring > Plans > Med plan", "full", (p) => ringPlans(p, "medplan"), "#medplan"],
  ["ring > Plans > Evacuate", "full", (p) => ringPlans(p, "evac"), "#epe"],
  ["Reports > Medical plan", "full", (p) => report(p, "Medical plan"), "#medplan"],
  // finished products are Full (owner 21 Dec 2026, plan tier review)
  ["Reports > Report builder", "full", (p) => report(p, "Build a SITREP"), "#brief .rb, #brief[class*=rb], #brief [data-rb]"],
  ["Reports > OSIR", "full", async (p) => { await p.waitForFunction(() => window.OSAP_TLREPORT && window.OSAP_TLREPORT.data, null, { timeout: 30000 }); await report(p, "OSIR"); }, "#osirdlg"],
  ["Reports > Situation report", "full", (p) => report(p, "Situation report"), "#wk"],
  ["Overlays > Communications infrastructure", "full", async (p) => { await p.locator('#atk-tools [data-atk="overlays"]').click(); await p.locator("[data-infra-comms]").click({ timeout: 5000 }); }, "html[data-view=comms] #hdr-title"],
  // My places is Full (owner 21 Dec 2026, "Keep all of My places Full"): on a computer it opens in the left column's tree card
  ["Draw card > My places", "full", async (p) => { await p.locator('#atk-tools [data-atk="draw"]').click(); await p.locator('[data-dw-k="places"]').click({ timeout: 5000 }); }, "#deskl .dktree:not(.dklock) #plc"],
  ["Overlays > My places", "full", async (p) => { await p.locator('#atk-tools [data-atk="overlays"]').click(); await p.locator("[data-mk-places]").first().click({ timeout: 5000 }); }, "#deskl .dktree:not(.dklock) #plc"],
  // every planning tool is Full (owner 23 Dec 2026, CEO brief)
  ["Plans > Landing zones", "full", (p) => plans(p, "lz"), "#atk-pop [data-pk=lasso]"],
  ["Plans > Terrain analysis", "full", (p) => plans(p, "terrain"), "#terrain"],
  ["Route panel > Plan an evacuation", "full", async (p) => { await p.locator('#atk-tools [data-atk="route"]').click(); await p.locator('[data-rt="epe"]').click({ timeout: 5000 }); }, "#epe"],
];
const RANK = { free: 0, full: 1 };
for (const tier of ["free", "full"]) {
  for (const [door, need, press, toolSel] of DOORS) {
    // a door that sits inside a tool this plan lacks cannot be reached at all (the Overlays and Route panels for Free)
    if (tier === "free" && /^(Overlays|Route panel) /.test(door)) continue;
    const t = await open(tier);
    let err = null;
    try { await press(t.p); } catch (e) { err = String(e.message).split("\n")[0]; }
    await t.p.waitForTimeout(1500);
    const locked = RANK[tier] < RANK[need], s = await sheet(t.p), tool = await shown(t.p, toolSel);
    if (locked) ok(!err && s && !tool, `${tier}: ${door} opens the plans sheet, not the ${need} tool` + (err ? " (" + err + ")" : ""));
    else ok(!err && !s && tool, `${tier}: ${door} opens the tool` + (err ? " (" + err + ")" : ""));
    ok(!t.errors.length, `${tier}: ${door}: no page errors` + (t.errors.length ? " (" + t.errors[0] + ")" : ""));
    await t.ctx.close();
  }
}

// the Report builder's other doors, called as the page calls them: snip to report, Send to report on a saved report, and the
// Export tab of My work. A plan without them makes no clip, no report and no export; What's new stays open to every plan
for (const tier of ["free"]) {
  const t = await open(tier);
  const r = await t.p.evaluate(async () => {
    const before = JSON.stringify(window.OSAP_RB.store());
    const rec = { id: "x1", title: "Test report", url: "https://example.org/a", ts: "2026-12-21T00:00:00Z" };
    const out = [await window.OSAP_RB.sendRecord(rec), await window.OSAP_RB.snipArea(), await window.OSAP_RB.snipView(), window.OSAP_RB.open(), window.OSAP_OSIR.open()];
    window.OSAP_WORK.open("new");
    return { none: out.every((x) => !x), same: before === JSON.stringify(window.OSAP_RB.store()) };
  });
  ok(r.none && r.same && await sheet(t.p), `${tier}: send, snip, open and OSIR do nothing without the plan ` + JSON.stringify(r));
  await t.p.evaluate(() => { const x = document.querySelector("#tierdlg .x"); if (x) x.click(); });
  await t.p.locator('#wk [data-wk-tab="export"]').click({ timeout: 5000 }); await t.p.waitForTimeout(400);
  ok(await sheet(t.p) && !(await t.p.evaluate(() => /Export/.test((document.querySelector("#wk [aria-selected=true], #wk [aria-pressed=true]") || {}).textContent || ""))), `${tier}: the Export tab opens the plans sheet and What's new stays`);
  await t.ctx.close();
}

// the left column's folder tree turns on a Map overlays switch only for a plan with Overlays (Full); Weather stays free
for (const tier of ["free", "full"]) {
  const t = await open(tier);
  const r = await t.p.evaluate(() => {
    const P = window.OSAP_PLACES; if (!P || !P.layers || !P.setLayer) return { missing: true };
    // a Map overlays switch that is off: Infrastructure > Dams (data-* key from its own input)
    const el = [...document.querySelectorAll("#ml-panel label.mlrow input[type=checkbox]")].find((i) => !i.closest("#ml-extra, #ml-wx, #ml-ds") && !i.checked && !i.disabled && /^Dams/.test((i.closest("label").innerText || "").trim()));
    const ov = el && P.layers().find((x) => x.name === "Dams" && !x.on);
    if (!ov) return { none: true };
    P.setLayer(ov.key, true);
    return { key: ov.key, on: el.checked };
  });
  await t.p.waitForTimeout(600);
  const s = await sheet(t.p);
  if (r.missing || r.none) ok(false, `${tier}: folder tree has a Map overlays switch to try (${JSON.stringify(r)})`);
  else if (tier === "free") ok(!r.on && s, `free: folder tree does not turn on ${r.key} and shows the plans sheet`);
  else ok(r.on && !s, `full: folder tree turns on ${r.key}`);
  await t.ctx.close();
}

// the left column's tree card: Free sees only its heading and one line to the plans; nothing the tree hid stays hidden
for (const tier of ["free", "full"]) {
  const t = await open(tier);
  await t.p.evaluate(() => { const s = JSON.parse(localStorage.getItem("osap-places") || "{}"); s.hide = Object.assign(s.hide || {}, { "pt:test": 1 }); localStorage.setItem("osap-places", JSON.stringify(s)); });
  const r = await t.p.evaluate(() => ({ lock: !!document.querySelector("#deskl .dktree.dklock"), tree: [...document.querySelectorAll("#deskl #desk-tree, #deskl [data-dk=newf]")].some((e) => e.getClientRects().length), hid: !window.OSAP_PLACES.shown("pt:test") }));
  if (tier === "full") ok(!r.lock && r.tree && r.hid, "full: the folder tree is open in the left column and keeps what it hides");
  else {
    ok(r.lock && !r.tree && !r.hid, `${tier}: the left column's tree card is locked and hides nothing on the map ` + JSON.stringify(r));
    await t.p.locator("#deskl .dklk [data-dk=plans]").click(); await t.p.waitForTimeout(600);
    ok(await sheet(t.p), `${tier}: See plans in the tree card opens the plans sheet`);
  }
  await t.ctx.close();
}
// the five field planning tools: in no menu for anyone but the owner, still opened by a saved plan on Full, and refused by the
// tool itself on Free (owner 23 Dec 2026: hide them, keep them for me)
const FIVE = ["dive", "flight", "dzso", "survey", "sea"];
for (const [who, tier, owner] of [["free", "free", false], ["full", "full", false], ["owner", "full", true]]) {
  const t = await open(tier, owner);
  const r = await t.p.evaluate((five) => {
    const labels = { dive: /dive plan/i, flight: /flight plan/i, dzso: /dzso/i, survey: /site survey/i, sea: /sea transit/i };
    const texts = { plans: window.OSAP_ATAK.menuTools().map((x) => x.name), reports: window.OSAP_REPORTS.list().map((x) => JSON.stringify(x)) };
    return { plans: five.filter((k) => texts.plans.some((s) => labels[k].test(s))), reports: texts.reports.some((s) => labels.sea.test(s)) };
  }, FIVE);
  await ring(t.p, "Plans"); const rg = await t.p.evaluate(() => [...document.querySelectorAll("#atk-pop [data-pk]")].map((b) => b.dataset.pk)); await t.p.keyboard.press("Escape");
  const inRing = ["dive", "dzso", "survey"].filter((k) => rg.includes(k));
  if (owner) ok(r.plans.length === 5 && r.reports && inRing.length === 3, "owner: all five field tools are still in Plans, Reports and the ring " + JSON.stringify([r, rg]));
  else ok(!r.plans.length && !r.reports && !inRing.length && rg.includes("evac"), `${who}: the five field tools are in no menu ` + JSON.stringify([r, rg]));
  await t.p.evaluate(() => window.OSAP_SEATRANSIT.open()); await t.p.waitForTimeout(800);
  ok((await sheet(t.p)) === (who === "free"), who === "free" ? "free: sea transit opened directly shows the plans sheet" : `${who}: sea transit opened directly works`);
  ok(!t.errors.length, `${who}: no page errors ${t.errors.join("; ")}`);
  await t.ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
