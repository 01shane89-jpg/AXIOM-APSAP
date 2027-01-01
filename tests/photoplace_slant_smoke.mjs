// Find the place in a photo (assets/osap-photoplace.js, owner only): a photo taken from the air at a slant, in a real browser. The horizon
// is dragged on the photo, the ground is laid flat beside it, the search places it, and the answer gives the ground, the camera spot and
// both pictures from the same view; the sliders, a camera that sees no ground, a photo of another town, Match by eye on the flat picture
// and a phone. No network. OUT=dir saves screenshots. Run from the repo root: node tests/photoplace_slant_smoke.mjs
import { scene, renderSlant } from "./photoplace_scene.mjs";
import { C, R, town, cos, png, start, drop, view, txt, done, finish } from "./photoplace_page.mjs";
const OUT = process.env.OUT || ""; let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const w = 480, h = 360, f = w / 2 / Math.tan(35 * R), cam = { H: 120, tilt: 24, roll: 4, az: 205, f, ex: 210, ey: -160 };
const good = png(renderSlant(town, w, h, cam, 12)), bad = png(renderSlant(scene(77), w, h, cam, 12)), eye = [C[0] - cam.ey / 110650, C[1] + cam.ex / (111320 * cos)];
const m = (q, t) => Math.hypot((q.lat - t[0]) * 110650, (q.lon - t[1]) * 111320 * cos), state = (p) => p.evaluate(() => window.OSAP_PHOTOPLACE.state());
const slide = (p, k, v) => p.locator(`#pplace [data-pp="cam:${k}"]`).evaluate((n, x) => { n.value = x; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }, v);
{
  const { ctx, p, errors, sent } = await start({ viewport: { width: 1360, height: 900 } });
  await p.evaluate(() => window.OSAP_PHOTOPLACE.open()); await drop(p, good, "slant.png", "image/png"); await p.waitForSelector("#pplace .pic img"); await view(p, C);
  await p.click('#pplace [data-pp="slant"]'); ok(/Mark the horizon/.test(await txt(p)) && !!(await p.$("#pplace [data-pp-flat]")), "a slanted photo gets the camera settings and the ground laid flat");
  // the true horizon, as a share of the photo's height at x = 10% and 90%
  const hy = (x) => 0.5 - (Math.tan(cam.tilt * R) * f / Math.cos(cam.roll * R) - (x - 0.5) * w * Math.tan(cam.roll * R)) / h; ok(hy(0.1) > -0.2, `the horizon is at ${hy(0.1).toFixed(2)} and ${hy(0.9).toFixed(2)} of the height`);
  // it is above this photo, so the sliders set it; the line drawn on the photo must agree with them
  await slide(p, "tilt", 23); await slide(p, "roll", 4); ok(/horizon is above the photo|yellow line/.test(await txt(p)), "it says where the horizon is");
  await p.click('#pplace [data-pp="horizon"]'); ok(/Now drag along the horizon/.test(await txt(p)), "Mark the horizon says what to do");
  const b = await p.locator("#pplace .pic img").boundingBox(), y0 = 0.2, x1 = 0.1, x2 = 0.9; await p.mouse.move(b.x + x1 * b.width, b.y + y0 * b.height); await p.mouse.down(); await p.mouse.move(b.x + x2 * b.width, b.y + y0 * b.height, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(150);
  const want = Math.atan((0.5 - y0) * h / f) / R, got = await p.evaluate(() => window.OSAP_PHOTOPLACE.camera()), line = await p.locator("#pplace .pic line").evaluate((n) => parseFloat(n.getAttribute("y1")) / 100);
  ok(Math.abs(got.tilt - want) < 0.8 && got.roll === 0 && Math.abs(line - y0) < 0.02 && !(await state(p)).covers, `a line drawn at ${y0} of the height gives tilt ${got.tilt} (true ${want.toFixed(1)}), stays there, and covers nothing`);
  // the window can repaint in the middle of a drag (the search area changed, a lookup came back): the drag must survive it
  const redraw = () => p.evaluate(() => { const a = document.querySelector("#pplace .chead"); document.dispatchEvent(new Event("osap:area")); return a !== document.querySelector("#pplace .chead"); });
  const drag = async (y1, y2) => { const q = await p.locator("#pplace .pic img").boundingBox(), at = (x, y) => p.mouse.move(q.x + x * q.width, q.y + y * q.height, { steps: 3 }); await at(x1, y1); await p.mouse.down(); await at(0.4, (y1 + y2) / 2); const did = await redraw(); await at(0.7, y2); await p.mouse.up(); await p.waitForTimeout(150); return did; };
  await p.click('#pplace [data-pp="horizon"]'); const d1 = await drag(0.3, 0.3), t1 = await p.evaluate(() => window.OSAP_PHOTOPLACE.camera().tilt), w1 = Math.atan(0.2 * h / f) / R; ok(d1 && Math.abs(t1 - w1) < 0.8, `a horizon drag survives a repaint: tilt ${t1} (true ${w1.toFixed(1)})`);
  const d2 = await drag(0.4, 0.6), c2 = (await state(p)).covers; ok(d2 && c2 === 1, `a cover drag survives a repaint: ${c2} cover`); await p.click('#pplace [data-pp="uncover"]');
  await slide(p, "tilt", 22); await slide(p, "roll", 3); await p.selectOption('#pplace [data-pp="height"]', "100"); await p.selectOption('#pplace [data-pp="box"]', "1");
  if (OUT) await p.screenshot({ path: OUT + "/pp-slant-ready.png" });
  await p.click('#pplace [data-pp="run"]'); await done(p);
  const st = await state(p), rec = await p.evaluate(() => window.OSAP_PHOTOPLACE.result()), q = rec && rec.proposals[0], off = q ? m(q.camera_spot, eye) : 1e9;
  ok(st.grade === "strong" && off < 25 && Math.abs(q.top_of_photo_points_deg - cam.az) < 3, `found: ${st.grade}, camera spot ${off.toFixed(1)} m off, looking ${q && q.top_of_photo_points_deg} (true ${cam.az}), ${st.secs} s ${st.err}`);
  ok(q && Math.abs(q.camera_spot.height_m - cam.H) < 15 && Math.abs(q.camera_spot.tilt_below_level_deg - cam.tilt) < 2 && rec.inputs.camera.tilt_below_level_deg === 22 && rec.status === "proposal, not verified", `the record: height ${q && q.camera_spot.height_m} m, tilt ${q && q.camera_spot.tilt_below_level_deg}, what was typed in, and 'not verified'`);
  ok(st.onMap === 4 && /The camera was near/.test(await txt(p)) && /as this camera would see it/.test(await txt(p)), "the ground, the camera spot and the line between them are on the map");
  // the satellite picture in the photo's own view must look like the photo: same lines in the same places
  const same = await p.evaluate(() => { const c = document.querySelector("#pplace .pair canvas"), g = c.getContext("2d"), W = 480, H = c.height, a = g.getImageData(0, 0, W, H).data, b = g.getImageData(W + 12, 0, W, H).data, E = (d, x, y) => { const i = (y * W + x) * 4; return Math.hypot(d[i + 12] - d[i - 12], d[i + 12 * W] - d[i - 12 * W]); };
    const cor = (dx) => { let s = 0, A = 0, B = 0; for (let y = 120; y < H - 6; y += 2) for (let x = 40; x < W - 40; x += 2) { const u = E(a, x, y), v = E(b, x + dx, y); s += u * v; A += u * u; B += v * v; } return s / Math.sqrt(A * B); }; return [cor(0), cor(-25), cor(25)]; });
  ok(same[0] > Math.max(same[1], same[2]) + 0.1, "both pictures line up in the photo's own view: " + same.map((x) => x.toFixed(2)).join(", "));
  await p.locator("#pplace .pair").evaluate((n) => n.scrollIntoView({ block: "center" })); await p.waitForTimeout(600); if (OUT) await p.screenshot({ path: OUT + "/pp-slant-found.png" });
  await slide(p, "tilt", 30); ok((await state(p)).onMap === 0 && !(await state(p)).grade, "moving the tilt clears the old answer");
  // match by eye works on the flat picture
  await p.click('#pplace [data-pp="eye"]'); await p.waitForTimeout(400); const ar = await p.evaluate(() => { const a = document.querySelector("#pplace [data-eye=photo]"), b = document.querySelector("#pplace [data-pp-flat]"); return [a.width / a.height, b.width / b.height]; });
  ok(Math.abs(ar[0] - ar[1]) < 0.02 && /laid flat/.test(await txt(p)), "Match by eye shows the ground laid flat"); if (OUT) await p.screenshot({ path: OUT + "/pp-slant-eye.png" }); await p.click('#pplace [data-pp="auto"]');
  // another town
  await p.click('#pplace [data-pp="new"]'); await drop(p, bad, "elsewhere.png", "image/png"); await p.waitForSelector("#pplace .pic img"); ok((await p.evaluate(() => window.OSAP_PHOTOPLACE.camera().tilt)) === 30, "another photo starts with a fresh camera"); await slide(p, "tilt", 23); await slide(p, "roll", 4); await view(p, C); await p.click('#pplace [data-pp="run"]'); await done(p);
  ok((await state(p)).grade === "none" && (await state(p)).onMap === 0 && /camera height or tilt may be off/.test(await txt(p)), "a slanted photo of another town: no match, nothing on the map");
  ok(sent.length === 0, "nothing the size of a photo was sent anywhere"); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.evaluate(() => window.OSAP_PHOTOPLACE.open()); await drop(p, good, "slant.png", "image/png"); await p.waitForSelector("#pplace .pic img"); await p.click('#pplace [data-pp="slant"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector("#pplace .cbox").scrollWidth <= innerWidth + 1 && document.querySelector("#pplace [data-pp-flat]").width > 100), "phone: the camera settings fit"); if (OUT) await p.screenshot({ path: OUT + "/pp-slant-phone.png" });
  ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
await finish(fails);
