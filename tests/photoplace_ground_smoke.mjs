// Find the place in a photo (assets/osap-photoplace.js, owner only): a photo taken from the ground, and suggestions from Claude or Sam, in a
// real browser. Pasted suggestions are checked (wrong file, broken text), shown as text, never searched by themselves, measured by OSAP and
// decided by the analyst; the camera spot comes from upright edges; a wrong place is refused; the analyst marks an edge by hand; a phone.
// No network. OUT=dir saves screenshots. Run from the repo root: node tests/photoplace_ground_smoke.mjs
import { createHash } from "node:crypto";
import { render } from "./photoplace_scene.mjs";
import { C, R, town, cos, png, start, drop, view, txt, finish } from "./photoplace_page.mjs";
const OUT = process.env.OUT || ""; let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const photo = png(render(town, 1, 400, 300, 0, 0, 1, 0, 20)), sha = createHash("sha256").update(photo).digest("hex");
// the camera: metres east and north of C, heading, lens in photo widths; each edge: degrees right of the middle, metres away
const cam = [30, -20], hd = 312, f = 0.85, edges = [[-27, 40], [-19, 70], [-10, 28], [-2, 90], [7, 45], [18, 30], [26, 65]], ll = (e, n) => [C[0] + n / 110650, C[1] + e / (111320 * cos)], truth = ll(...cam);
const marks = (k = 1) => edges.map(([a, d], i) => { const p = ll(cam[0] + k * Math.sin((hd + a) * R) * d, cam[1] + Math.cos((hd + a) * R) * d); return { what: "corner " + (i + 1), x: 0.5 + f * Math.tan(a * R), y: 0.5, lat: p[0], lon: p[1] }; });
const sug = (o = {}) => JSON.stringify({ format: "photoplace-suggest-v1", by: "Claude, through Sam", photo_sha256: sha, view: "ground", clues: ["A water tower <img src=x onerror=window.__bad=1>"], places: [
  { name: "Mill street <b>", why: "The tower stands behind a long roof", lat: truth[0], lon: truth[1], within_m: 150, sure: "medium", marks: marks() }, { name: "Mirror street", why: "Same tower", lat: truth[0], lon: truth[1], within_m: 150, sure: "low", marks: marks(-1) }, { name: "Somewhere north", lat: 16.5, lon: 101, within_m: 80000, sure: "low" }], ...o });
const eye = (p) => p.evaluate(() => window.OSAP_PHOTOPLACE.eye.state()), ready = (p) => p.waitForFunction(() => { const s = window.OSAP_PHOTOPLACE.eye.state(); return s.ready || s.err; }, null, { timeout: 60000 }), m = (q) => Math.hypot((q.lat - truth[0]) * 110650, (q.lon - truth[1]) * 111320 * cos), rec = (p) => p.evaluate(() => window.OSAP_PHOTOPLACE.eye.record());
const paste = async (p, t) => { await p.locator("#pplace details.sg").evaluate((d) => { d.open = true; }); await p.fill('#pplace [data-pp="sgtext"]', t); await p.click('#pplace [data-pp="sgread"]'); await p.waitForTimeout(150); };
{
  const { ctx, p, errors, sent, tiles } = await start({ viewport: { width: 1360, height: 900 } });
  await p.evaluate(() => window.OSAP_PHOTOPLACE.open()); await drop(p, photo, "street.png", "image/png"); await p.waitForSelector("#pplace .pic img"); await view(p, C);
  await p.click('#pplace [data-pp="ground"]'); ok(!!(await p.$('#pplace [data-pp="sky"]')) && /Mark building corners/.test(await txt(p)), "a ground photo offers hills and building corners");
  await p.click('#pplace [data-pp="eye"]'); await ready(p); ok(/upright edge/.test(await txt(p)) && !(await p.$('#pplace [data-pp="size"]')), "it asks for upright edges");
  await paste(p, "not json"); ok(/not a set of suggestions/.test(await txt(p)), "text that is not suggestions is refused"); await paste(p, sug({ photo_sha256: "0".repeat(64) })); ok(/different file/.test(await txt(p)) && !(await p.$("#pplace .sgp")), "suggestions for another file are refused");
  await paste(p, sug()); await ready(p); ok((await p.$$("#pplace .sgp")).length === 3 && /Suggested by Claude, through Sam/.test(await txt(p)) && (await eye(p)).pairs === 0 && !(await p.evaluate(() => window.__bad)) && !(await p.$("#pplace .sgl img")), "three places are listed as text, nothing is measured or placed yet");
  const n0 = (await p.evaluate(() => window.OSAP_PHOTOPLACE.state())).onMap; ok(n0 === 0, "nothing is on the map yet"); if (OUT) await p.screenshot({ path: OUT + "/pp-sug-list.png" });
  await p.click('#pplace [data-pp="sg:0"]'); await ready(p); let r = await rec(p);
  ok(r.answer === "good lead" && m(r.camera_spot) < 4 && Math.abs(r.camera_spot.looking_deg - hd) < 3, `OSAP works out the camera spot: ${r.answer}, ${r.camera_spot && m(r.camera_spot).toFixed(1)} m off, looking ${r.camera_spot && r.camera_spot.looking_deg} (true ${hd})`);
  ok(r.suggestion.analyst === "not decided" && /suggested by Claude/.test(r.matched_by) && r.status === "proposal, not verified" && r.features.every((q) => q.marked_by === "Claude, through Sam"), "the record says who suggested it, and that nobody has decided");
  ok((await p.evaluate(() => window.OSAP_PHOTOPLACE.state())).onMap === 2, "the spot and the view are on the map"); await p.locator("#pplace .eye").evaluate((n) => n.scrollIntoView({ block: "center" })); await p.waitForTimeout(400); if (OUT) await p.screenshot({ path: OUT + "/pp-sug-fit.png" });
  await p.click('#pplace [data-pp="sgyes"]'); ok((await rec(p)).suggestion.analyst === "accepted" && /You accepted it/.test(await txt(p)), "the analyst accepts it"); if (OUT) { await p.locator('#pplace h3:last-of-type').evaluate((n) => n.scrollIntoView({ block: "start" })); await p.screenshot({ path: OUT + "/pp-sug-answer.png" }); }
  await p.click('#pplace [data-pp="rm:0"]'); ok((await rec(p)).suggestion.analyst === "not decided", "changing a mark takes the decision back");
  // one edge by hand: the foot of edge 1 clicked on both pictures
  const a0 = marks()[0], s = await eye(p), at = async (w, x, y) => { const k = p.locator(`#pplace [data-eye=${w}]`); await k.evaluate((c) => c.scrollIntoView({ block: "center" })); const q = await k.boundingBox(); await p.mouse.click(q.x + x * q.width, q.y + y * q.height); };
  await at("photo", a0.x, 0.4); await at("sat", 0.5 + (a0.lon - s.lon) * 111320 * cos / s.width, 0.5 - (a0.lat - s.lat) * 110650 / (s.width * 0.75)); r = await rec(p);
  ok(r.features.length === 7 && r.features[6].marked_by === "analyst" && /others by the analyst/.test(r.matched_by) && r.answer === "good lead" && m(r.camera_spot) < 5, `an edge marked by hand joins the rest: ${r.answer}, ${r.camera_spot && m(r.camera_spot).toFixed(1)} m off`);
  await p.click('#pplace [data-pp="sg:1"]'); await ready(p); r = await rec(p); ok(r.answer === "not shown" && !r.camera_spot && !(await p.$('#pplace [data-pp="sgyes"]')) && (await p.evaluate(() => window.OSAP_PHOTOPLACE.state())).onMap === 0, "a mirrored street does not fit, cannot be accepted, and is not on the map");
  await p.click('#pplace [data-pp="sgno:1"]'); ok(/You rejected it/.test(await txt(p)), "the analyst rejects it"); await p.click('#pplace [data-pp="sg:2"]'); await p.waitForTimeout(300); ok(/somewhere around here, within 80 km/.test(await txt(p)) && (await eye(p)).pairs === 0 && !(await p.evaluate(() => window.OSAP_PHOTOPLACE.state())).busy, "a wide place is only looked at, no search starts");
  await p.click('#pplace [data-pp="new"]'); await drop(p, photo, "street.png", "image/png"); await p.waitForSelector("#pplace [data-eye=photo]"); ok(!(await p.$("#pplace .sgp")), "another photo starts without the old suggestions");
  ok(sent.length === 0 && tiles.length > 0, "nothing the size of a photo was sent anywhere"); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.evaluate(() => window.OSAP_PHOTOPLACE.open()); await drop(p, photo, "street.png", "image/png"); await p.waitForSelector("#pplace .pic img"); await view(p, C); await p.evaluate((t) => window.OSAP_PHOTOPLACE.eye.suggest(t), sug()); await p.click('#pplace [data-pp="sg:0"]'); await ready(p);
  ok(await p.evaluate(() => document.querySelector("#pplace .cbox").scrollWidth <= innerWidth + 1), "phone: it fits"); await p.locator("#pplace .sgl").evaluate((n) => n.scrollIntoView()); await p.waitForTimeout(300); if (OUT) await p.screenshot({ path: OUT + "/pp-sug-phone.png" }); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
await finish(fails);
