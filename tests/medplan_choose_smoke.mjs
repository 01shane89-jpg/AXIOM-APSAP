// Choosing your own hospitals in the Medical plan, near Lop Buri, Thailand (owner 2026-11-03: "Ananda mahidol hospital
// doesn't show up" and "I want to be able to dictate the primary, alt hospitals, if I don't like the axiom plan"). Reads
// OSAP's real stored data; live hosts are cut off and road times are a fixed straight-line estimate. Checks: with the official
// records and hospital websites failing (as on the phone) the bar says what is red, Ananda Mahidol can still be chosen, and
// the plan reads the records again by itself once back online; any hospital can be found by name and used as Primary,
// Secondary, Tertiary or an alternate; a hospital entered by name and grid can be used and is kept for this place; "Use as >
// Receiving facility field" still fills section 9, and a mismatch there offers to make it the planner's choice. The rule's
// own picks never change.
// Run from the repo root: node tests/medplan_choose_smoke.mjs   (needs the playwright package and Chromium)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
const root = process.cwd(), TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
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
const hav = (a, b) => { const r = Math.PI / 180, dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r; const x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2; return 12742e3 * Math.asin(Math.sqrt(x)); };
/* a fixed road estimate: straight line x 1.4 at 30 km/h */
const sec = (a, b) => hav(a, b) * 1.4 / (30 / 3.6);
const J = (r, b) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(b) });
const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 900 } });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
  const u = r.request().url(), pts = () => new URL(u).pathname.split("/").pop().split(";").map((x) => x.split(",").map(Number).reverse());
  if (/\/table\/v1\//.test(u)) { const P = pts(); return J(r, { code: "Ok", durations: [P.map((p) => sec(P[0], p))], distances: [P.map((p) => hav(P[0], p) * 1.4)] }); }
  if (/\/route\/v1\//.test(u)) { const P = pts(), d = sec(P[0], P[1]); return J(r, { code: "Ok", routes: [{ duration: d, distance: d * 8, geometry: { type: "LineString", coordinates: [P[0].slice().reverse(), P[1].slice().reverse()] }, legs: [{ steps: [] }] }] }); }
  return r.abort();
});
await ctx.addInitScript(() => { try { if (localStorage.getItem("osap-medplan-open") === null) localStorage.setItem("osap-medplan-open", JSON.stringify({ conop: 1, pic: 1, val: 1, pst: 1, pstmore: 1, gh: 1, fac: 1, rt: 1, ems: 1, air: 1, oc: 1, thr: 1, wx: 1, unit: 1, src: 1 })); if (localStorage.getItem("osap-medplan-layers") === null) localStorage.setItem("osap-medplan-layers", "[\"oh\"]"); localStorage.setItem("osap-home", "map"); localStorage.setItem("osap.split", "0"); } catch (e) {} });
/* the official records and the hospitals' websites can be made to fail, as on the owner's phone */
let failRec = true;
await ctx.route(/\/data\/hospitals\/th\/(registry|web)\.json/, (r) => failRec ? r.abort() : r.continue());
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base, { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_MEDPLAN && window.TSAP && window.TSAP.areaApi, null, { timeout: 90000 });
await p.waitForTimeout(2000);

const POI = [14.81, 100.77];
const bar = () => p.evaluate(() => { const b = document.querySelector("#medplan .osheet-h .osh-s"); return b ? b.textContent : ""; });
const roles = () => p.evaluate(() => window.OSAP_MEDPLAN._roles().filter((r) => r.casualty_category === "cat.major_trauma" && r.role !== "stabilization")
  .map((r) => ({ role: r.role, pick: r.choice ? r.choice.f.name : "", mine: !!r.analyst, computed: r.analyst ? (r.computed ? r.computed.f.name : "") : r.choice ? r.choice.f.name : "", alt: r.alt ? r.alt.f.name : "", altMine: !!(r.alt && r.alt.analyst) })));
const optsOf = (k) => p.evaluate((k) => [...document.querySelectorAll('#mp-choose [data-mp-sel="' + k + '"] option')].map((o) => [o.value, o.textContent]), k);
/* set a field the way a tap and a keyboard do (a home page over the map can sit above the plan in a test window) */
const put = (sel, v, ev) => p.evaluate(([sel, v, ev]) => { const e = document.querySelector(sel); if (!e) throw new Error("missing " + sel); e.value = v; e.dispatchEvent(new Event(ev, { bubbles: true })); }, [sel, v, ev]);
const tap = (sel) => p.evaluate((sel) => document.querySelector(sel).click(), sel);
async function useAs(sel, role) { await put(sel, role, "change"); await p.waitForTimeout(2500); }
async function open() {
  await p.evaluate((a) => window.OSAP_MEDPLAN.open({ at: a }), POI);
  await p.waitForFunction(() => window.OSAP_MEDPLAN._hosp().length > 0 && document.getElementById("mp-choose"), null, { timeout: 120000 });
  await p.waitForTimeout(4000);
}

/* 1. the phone case: the official records and the hospitals' websites are not read */
await open();
ok(/^RED: hospital records not read/.test(await bar()), "records not read: the bar says what is red", await bar());
ok(await p.evaluate(() => !!document.querySelector('#medplan .mphead [data-mp="choose"]')), "the plan's header has a Choose hospitals button");
const o1 = await optsOf("primary");
ok(o1.some((o) => /Ananda Mahidol/.test(o[1])), "records not read: Ananda Mahidol (name only in OpenStreetMap) can still be chosen", o1.map((o) => o[1]).slice(0, 6));
failRec = false;
await p.evaluate(() => window.dispatchEvent(new Event("online")));
await p.waitForFunction(() => window.OSAP_MEDPLAN._hosp().some((f) => /Ananda Mahidol/.test(f.name) && f.gov), null, { timeout: 120000 }).catch(() => {});
await p.waitForTimeout(4000);
const am = await p.evaluate(() => { const f = window.OSAP_MEDPLAN._hosp().filter((f) => /Ananda Mahidol/.test(f.name))[0]; return f ? { gov: f.gov && f.gov.hcode } : null; });
ok(am && am.gov === "11484", "back online: the plan read the records by itself and Ananda Mahidol has its official record (H code 11484)", am);
ok(!/^RED/.test(await bar()), "back online: no longer red", await bar());

/* 2. choose by name, and an alternate from a hospital row */
const before = await roles();
const other = (re) => p.evaluate((src) => { const re = new RegExp(src); const f = window.OSAP_MEDPLAN._hosp().filter((f) => re.test(f.name))[0]; return f && f.id; }, re.source);
const secPick0 = before.find((r) => r.role === "secondary").pick;
/* a hospital that is not the computed Secondary, chosen by name */
const target = /Ananda Mahidol/.test(secPick0) ? "king narai" : "ananda";
await put('#mp-choose [data-mp-find]', target, "input");
await p.waitForTimeout(300);
const res = await p.evaluate(() => [...document.querySelectorAll("#mp-findres li")].map((li) => li.textContent));
ok(res.length && new RegExp(target, "i").test(res[0]), "search: typing " + target + " finds it", res);
await useAs("#mp-findres [data-mp-resas]", "secondary");
let R = await roles();
const s2 = R.find((r) => r.role === "secondary");
ok(new RegExp(target, "i").test(s2.pick) && s2.mine && s2.computed === secPick0, "search > Use as Secondary: it is your Secondary; the AXIOM plan's pick stays beside it", s2);
ok(await p.evaluate(() => [...document.querySelectorAll(".mpicon")].some((m) => /SEC/.test(m.textContent))), "your Secondary is marked on the map");
const lc = await other(/Lopburi Cancer/);
await useAs('#mp-fac [data-mp-useas="' + lc + '"]', "alt.primary");
R = await roles();
ok(/Lopburi Cancer/.test(R.find((r) => r.role === "primary").alt) && R.find((r) => r.role === "primary").altMine, "row Use as > Alternate Primary: your alternate Primary", R.find((r) => r.role === "primary"));
ok(await p.evaluate(() => [...document.querySelectorAll(".mpicon")].some((m) => /ALT PRI/.test(m.textContent))), "your alternate Primary is marked ALT PRI on the map");

/* 3. a hospital in no list: entered by name and grid, used as alternate Secondary */
await p.evaluate(() => { document.querySelector("#mp-choose .mpown").open = true; });
await put('#mp-choose [data-mp-own="name"]', "Test Field Hospital", "input");
await put('#mp-choose [data-mp-own="grid"]', "14.83, 100.70", "input");
await useAs("#mp-choose [data-mp-ownas]", "alt.secondary");
R = await roles();
ok(R.find((r) => r.role === "secondary").alt === "Test Field Hospital" && R.find((r) => r.role === "secondary").altMine, "name and grid > Alternate Secondary: a hospital in no list is used", R.find((r) => r.role === "secondary"));
const comp = R.map((r) => r.computed), comp0 = before.map((r) => r.pick);
ok(JSON.stringify(comp) === JSON.stringify(comp0), "the AXIOM plan's own picks are unchanged by your choices", { comp, comp0 });
const rec = await p.evaluate(() => { const ds = window.OSAP_MEDPLAN_MODEL && document.querySelector("#mp-val") ? [...document.querySelectorAll("#mp-val li")].map((l) => l.textContent).filter((t) => /^.\s*Your /.test(t)) : []; return ds; });
ok(rec.some((t) => /Your Alternate secondary|Your Alternate Secondary/i.test(t) && /Test Field Hospital/.test(t)), "plan status lists your alternate as an analyst decision", rec);

/* 4. kept for this place */
await p.evaluate(() => window.OSAP_MEDPLAN.close());
await open();
R = await roles();
ok(new RegExp(target, "i").test(R.find((r) => r.role === "secondary").pick) && R.find((r) => r.role === "secondary").alt === "Test Field Hospital", "reopened here: your choices and your added hospital are kept", R);

/* 5. the receiving facility field */
await tap('#mp-choose [data-mp="selreset"]');
await p.waitForTimeout(2500);
ok(JSON.stringify((await roles()).map((r) => r.pick)) === JSON.stringify(comp0), "Use the AXIOM plan for all: back to the computed picks");
await useAs('#mp-fac [data-mp-useas="' + lc + '"]', "recv");
ok(/Lopburi Cancer/.test(await p.evaluate(() => document.getElementById("mpf-recv1").value)), "Use as > Receiving facility field fills section 9");
await p.waitForTimeout(1500);
ok(/^RED: receiving facility/.test(await bar()), "a receiving facility that is not the plan's hospital: the bar says so", await bar());
const fix = await p.evaluate(() => { const b = document.querySelector("#mp-val [data-mp-recvas]"); return b ? b.textContent : ""; });
ok(/Make Lopburi Cancer Hospital your (Secondary|Tertiary)/.test(fix), "the red item offers to make it your choice", fix);
await tap("#mp-val [data-mp-recvas]"); await p.waitForTimeout(2500);
ok(!/^RED/.test(await bar()), "made your choice: no longer red", await bar());
ok(!errors.length, "no page errors", errors.slice(0, 3));
await browser.close(); server.close();
console.log(fails ? fails + " checks failed" : "all hospital choice checks passed");
process.exit(fails ? 1 : 0);
