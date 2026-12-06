// Medical plan from Lop Buri (Shane 2026-12-06: "Ananda mahidol is actually probably a trauma 2 minus hospital. Why doesn't
// it show up as the primary?" and "I don't see bumrungrad as an option"). Reads the real stored data; live hosts are cut
// off and road times are a fixed straight-line estimate. Checks: (1) Bumrungrad, a documented referral centre 119 km away,
// is in the plan's hospital list beside the nearest far hospitals; a hospital across the country is not; (2) major trauma's
// Secondary is the highest documented trauma level reached inside the golden hour (the quicker on equal levels, the one
// passed over named), Primary stays the quickest, and the stop-and-transfer comparison then skips a Primary that only
// wastes time; a higher level beyond the golden hour changes nothing; (3) the card for a hospital that is both Primary
// and Secondary does not say "bypassed".
// Run from the repo root: node tests/medplan_lopburi_smoke.mjs   (needs the playwright package and Chromium)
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
const p = await ctx.newPage(), errors = []; p.on("pageerror", (e) => errors.push(e.message));
await p.goto(base, { waitUntil: "domcontentloaded" });
await p.waitForFunction(() => window.OSAP_MEDPLAN && window.TSAP && window.TSAP.areaApi, null, { timeout: 90000 });
await p.waitForTimeout(2000);
await p.evaluate((a) => window.OSAP_MEDPLAN.open({ at: a }), [14.81043, 100.69629]);
await p.waitForFunction(() => window.OSAP_MEDPLAN._hosp().length > 0, null, { timeout: 120000 });
await p.waitForTimeout(5000);
const base0 = await p.evaluate(() => {
  const M = window.OSAP_MEDPLAN, H = M._hosp(), R = M._roles().filter((r) => r.casualty_category === "cat.major_trauma");
  const el = document.getElementById("mp-pst");
  return { names: H.map((f) => f.name), far: H.filter((f) => f.far).map((f) => [f.name, Math.round(f.m / 1000)]),
    roles: R.map((r) => [r.role, r.choice ? r.choice.f.name : "", !!r.near_tie]), card: el ? el.innerText : "" };
});
const role = (o, r) => (o.roles.filter((x) => x[0] === r)[0] || []);
ok(base0.names.includes("Bumrungrad International Hospital"), "Bumrungrad is in the plan's hospital list from Lop Buri", base0.far);
ok(base0.far.every((x) => x[1] <= 250), "no far hospital across the country (all within 250 km)", base0.far);
ok(/King Narai/.test(role(base0, "primary")[1]) && /King Narai/.test(role(base0, "secondary")[1]) && !role(base0, "primary")[2], "with today's documents King Narai (Level III equivalent, quickest) is Primary and Secondary", base0.roles);
ok(/PRIMARY \+ SECONDARY/i.test(base0.card) && !/bypassed/i.test(base0.card), "the Primary + Secondary card does not say bypassed", base0.card.slice(0, 200));
/* give Ananda Mahidol documented CT and an equivalent level as stated (the near-tie rule reads levels, not names) */
async function withLevel(name, level) {
  return p.evaluate(([n, l]) => {
    const M = window.OSAP_MEDPLAN, f = M._hosp().filter((x) => x.name === n)[0];
    const keep = { eq: f.eq, ct: f.caps["dx.ct"] };
    f.eq = Object.assign({}, f.eq, { level: l }); f.caps["dx.ct"] = { status: "VERIFIED", source: { kind: "planner", name: "Planner's check" } };
    const R = M._roles().filter((r) => r.casualty_category === "cat.major_trauma").map((r) => [r.role, r.choice ? r.choice.f.name : "", r.near_tie ? r.near_tie.f.name : "", !!r.bypass, !!r.stop]);
    const why = (M._picks().filter((x) => x.f === f)[0] || {}).reason || "";
    f.eq = keep.eq; if (keep.ct) f.caps["dx.ct"] = keep.ct; else delete f.caps["dx.ct"];
    return { roles: R, why };
  }, [name, level]);
}
const am2 = await withLevel("Ananda Mahidol Hospital", 2);
ok(/Ananda Mahidol/.test(role(am2, "secondary")[1]) && /King Narai/.test(role(am2, "secondary")[2]), "documented Level II inside the golden hour: Ananda Mahidol is Secondary, planned over the quicker King Narai", am2.roles);
ok(/King Narai/.test(role(am2, "primary")[1]), "Primary stays the quickest (King Narai)", am2.roles);
ok(role(am2, "primary")[3] === true && role(am2, "primary")[4] === false, "stopping at King Narai then transferring is slower, so the plan goes straight to Ananda Mahidol (King Narai stays the stabilization option)", am2.roles);
ok(/highest documented trauma level inside the golden hour/.test(am2.why) && /planned over King Narai/.test(am2.why), "Why this hospital names the hospital passed over", am2.why.slice(0, 300));
const am3 = await withLevel("Ananda Mahidol Hospital", 3);
ok(/King Narai/.test(role(am3, "secondary")[1]) && !role(am3, "secondary")[2], "documented Level III (equal): the quicker King Narai stays Secondary", am3.roles);
const pb1 = await withLevel("Phraphutthabat Hospital", 1);
ok(/Phraphutthabat/.test(role(pb1, "secondary")[1]), "a documented Level I farther away but inside the golden hour becomes Secondary", pb1.roles);
const sb1 = await withLevel("Saraburi Hospital", 1);
ok(/King Narai/.test(role(sb1, "secondary")[1]), "a Level I beyond the golden hour does not displace King Narai", sb1.roles);
ok(!errors.length, "no page errors", errors.slice(0, 3));
await browser.close(); server.close();
console.log(fails ? fails + " checks failed" : "all Lop Buri medical plan checks passed");
process.exit(fails ? 1 : 0);
