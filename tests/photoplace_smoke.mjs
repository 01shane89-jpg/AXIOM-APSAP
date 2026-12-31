// Find the place in a photo (assets/osap-photoplace.js, owner only) in a real browser. Satellite tiles come from a made-up town
// (tests/photoplace_scene.mjs), no network. The window opens from the Point menu; a photo dropped on it is matched and placed; the
// answer, the side by side, the map outline and the record; a photo of another town gets "no match" and nothing on the map; a
// text file is refused; Stop stops; an active war zone is searched like anywhere else; match by eye (clue, named
// sites, size, marks, a wrong mark, the record); the ground view hands over to Skyline
// match; an account the server refuses the files gets no button; on a phone it fits. No photo bytes leave. OUT=dir saves screenshots.
// Run from the repo root: node tests/photoplace_smoke.mjs   (playwright and Chromium)
import { scene, render } from "./photoplace_scene.mjs";
import { C, R, town, cos, png, start, drop, view, txt, done, finish } from "./photoplace_page.mjs";
const OUT = process.env.OUT || ""; let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const at = [140, -95], rot = 247, W = 400; // metres east and south of C
const truth = [C[0] - at[1] / 110650, C[1] + at[0] / (111320 * cos)];
const good = png(render(town, 1, 400, 300, at[0], at[1], 1, rot, 20)), bad = png(render(scene(77), 1, 400, 300, 50, 60, 1, 31, 20));
{
  const { ctx, p, errors, tiles, sent, asked } = await start({ viewport: { width: 1360, height: 900 } });
  await p.click('#atk-tools [data-atk="point"]'); ok(/Find the place in a photo/.test(await p.textContent("#atk-pop")), "the Point menu offers it");
  await p.click('#atk-pop [data-pk="pplace"]'); await p.waitForSelector("#pplace:not([hidden])"); await view(p, C);
  ok(/Drop a photo here/.test(await txt(p)), "the window opens on a drop area");
  await drop(p, Buffer.from("hello"), "notes.txt", "text/plain"); await p.waitForTimeout(200);
  ok(/not a picture/.test(await txt(p)), "a text file is refused in plain words");
  await drop(p, good, "yard.png", "image/png"); await p.waitForSelector("#pplace .pic img");
  ok(await p.evaluate(() => location.pathname === "/" && window.OSAP_PHOTOPLACE.state().photo), "a dropped photo is read, and the browser does not open it in place of OSAP");
  if (OUT) await p.screenshot({ path: OUT + "/pp-ready.png" });
  await p.selectOption('#pplace [data-pp="width"]', "400"); await p.selectOption('#pplace [data-pp="box"]', "1"); await view(p, C);
  await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(700);
  ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().busy) && !!(await p.$("#pplace [role=progressbar]")), "it says it is working, with progress and Stop");
  await done(p); const st = await p.evaluate(() => window.OSAP_PHOTOPLACE.state()), rec = await p.evaluate(() => window.OSAP_PHOTOPLACE.result());
  const q = rec && rec.proposals[0], off = q ? Math.hypot((q.lat - truth[0]) * 110650, (q.lon - truth[1]) * 111320 * cos) : 1e9;
  ok(st.grade === "strong" && off < 10, `strong match ${off.toFixed(1)} m from the true spot in ${st.secs} s ${st.err}`);
  ok(q && Math.abs(q.top_of_photo_points_deg - rot) < 3, "which way the photo's top points: " + (q && q.top_of_photo_points_deg));
  ok(rec && /^[0-9a-f]{64}$/.test(rec.photo.sha256) && rec.status === "proposal, not verified" && rec.rules === "photoplace-v1", "the record carries the photo's hash, the rules and 'not verified'");
  ok(!!(await p.$("#pplace .pair canvas")) && /does not show when/.test(await txt(p)) && st.onMap === 2, "side by side pictures, the limits in words, the outline on the map");
  await p.waitForTimeout(600); if (OUT) { await p.screenshot({ path: OUT + "/pp-strong.png" }); await p.locator("#pplace .pair").screenshot({ path: OUT + "/pp-pair.png" }); }
  // cover a label by dragging on the photo
  await p.locator("#pplace .pic").evaluate((c) => c.scrollIntoView({ block: "center" })); const b = await p.locator("#pplace .pic img").boundingBox();
  await p.mouse.move(b.x + 10, b.y + 10); await p.mouse.down(); await p.mouse.move(b.x + 90, b.y + 50, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(150);
  ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().covers === 1 && window.OSAP_PHOTOPLACE.state().onMap === 0), "dragging covers a part, and the old answer goes");
  // another town
  await p.click('#pplace [data-pp="new"]'); await drop(p, bad, "elsewhere.png", "image/png"); await p.waitForSelector("#pplace .pic img"); await view(p, C); await p.click('#pplace [data-pp="run"]'); await done(p);
  ok(await p.evaluate(() => { const s = window.OSAP_PHOTOPLACE.state(); return s.grade === "none" && s.onMap === 0 && window.OSAP_PHOTOPLACE.result().proposals.length === 0; }) && /No match in this box/.test(await txt(p)), "a photo of another town: no match, nothing on the map");
  // match by eye
  ok((await p.$$('#pplace [data-pp^="lead:"]')).length > 0 && /not matches/.test(await txt(p)), "no match still offers spots to compare, called not matches");
  await p.click('#pplace [data-pp="new"]'); await drop(p, good, "closeup.png", "image/png"); await p.waitForSelector("#pplace [data-pp=eye]"); await view(p, C); await p.click('#pplace [data-pp="eye"]');
  const eye = () => p.evaluate(() => window.OSAP_PHOTOPLACE.eye.state()), ready = () => p.waitForFunction(() => { const s = window.OSAP_PHOTOPLACE.eye.state(); return s.ready || s.err; }, null, { timeout: 60000 }); await ready();
  await p.fill('#pplace [data-pp="clue"]', "Test shipyard"); await p.click('#pplace [data-pp="look"]'); await p.waitForSelector('#pplace [data-pp="go:0"]');
  ok(/Test Harbor/.test(await txt(p)) && asked.length === 1, "a name from the caption is looked up");
  await p.click('#pplace [data-pp="sites"]'); await p.waitForFunction(() => window.OSAP_PHOTOPLACE.eye.state().found.length === 2);
  ok((await eye()).found[0] === "Navy Shipyard <b>" && !(await p.$("#pplace .sites b b")), "named sites: the one that shares a word with the clue comes first, and its name is shown as text");
  await p.click('#pplace [data-pp="go:0"]'); await ready();
  const spot = async (w, x, y) => { const k = p.locator(`#pplace [data-eye=${w}]`); await k.evaluate((c) => c.scrollIntoView({ block: "center" })); const r = await k.boundingBox(); return [r.x + x * r.width, r.y + y * r.height]; };
  await p.selectOption('#pplace [data-pp="known"]', "c40"); await p.click('#pplace [data-pp="size"]'); let a = await spot("photo", 0.2, 0.5), z = await spot("photo", 0.3, 0.5); await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...z, { steps: 4 }); await p.mouse.up();
  ok(Math.abs((await eye()).width - 122) < 3, "a 12.2 m container a tenth of the photo long means 122 m across: " + (await eye()).width.toFixed(1)); await ready();
  await p.evaluate((q) => { window.OSAP_PHOTOPLACE.eye.at(q[0], q[1], { width: 520, rot: 240 }); }, [truth[0] + 0.0002, truth[1]]); await ready();
  const e0 = await eye(); a = await spot("sat", 0.5, 0.5); await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(a[0] + 40, a[1], { steps: 4 }); await p.mouse.up(); const e1 = await eye();
  ok(e1.lat !== e0.lat && e1.pairs === 0 && !e1.pend, "dragging moves the satellite picture and marks nothing"); await ready();
  // the same ground point on both, worked out from the known answer, clicked with the mouse
  const mark = async (u, v, wrong = 0) => {
    const s = await eye(), px = (u - 0.5) * W, py = (v - 0.5) * W * 0.75, E0 = at[0] + px * Math.cos(rot * R) - py * Math.sin(rot * R), S0 = at[1] + px * Math.sin(rot * R) + py * Math.cos(rot * R);
    const dx = E0 - (s.lon - C[1]) * 111320 * cos + wrong, dy = S0 + (s.lat - C[0]) * 110650, x = (dx * Math.cos(s.rot * R) + dy * Math.sin(s.rot * R)) / s.width + 0.5, y = (-dx * Math.sin(s.rot * R) + dy * Math.cos(s.rot * R)) / (s.width * 0.75) + 0.5;
    await p.mouse.click(...await spot("photo", u, v)); await p.mouse.click(...await spot("sat", x, y));
  };
  await mark(0.25, 0.3); await mark(0.75, 0.3); ok((await eye()).pairs === 2 && /Not enough yet/.test(await txt(p)) && !(await p.evaluate(() => window.OSAP_PHOTOPLACE.eye.record().place)), "two marks give no place");
  await mark(0.75, 0.72); await mark(0.25, 0.72, 60);
  ok((await eye()).why === "miss" && /do not fit together/.test(await txt(p)) && await p.evaluate(() => window.OSAP_PHOTOPLACE.state().onMap === 0), "a mark on the wrong thing: they do not fit, and nothing goes on the map");
  await p.click('#pplace [aria-label="Remove feature 4"]'); await mark(0.28, 0.7); await p.waitForTimeout(100); ok((await eye()).why === "some", "four that fit: possible, not more");
  await mark(0.5, 0.3); await mark(0.42, 0.55); await p.fill('#pplace [data-pp="nm:0"]', "roof corner"); await p.click('#pplace [data-pp="line"]'); await ready();
  const er = await p.evaluate(() => window.OSAP_PHOTOPLACE.eye.record()), eoff = er.place ? Math.hypot((er.place.lat - truth[0]) * 110650, (er.place.lon - truth[1]) * 111320 * cos) : 1e9;
  ok(er.answer === "good lead" && eoff < 6 && Math.abs(er.place.ground_width_m - W) < 12, `six that fit: ${er.answer}, ${eoff.toFixed(1)} m from the true spot`);
  ok(er.status === "proposal, not verified" && er.matched_by === "analyst, by eye" && er.features.length === 6 && er.features[0].what === "roof corner" && /same layout/.test(await txt(p)), "the record lists the features and stays a proposal; the look-alike warning shows");
  ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().onMap === 2), "its outline is on the map");
  if (OUT) await p.screenshot({ path: OUT + "/pp-eye.png" });
  const n1 = tiles.length; await view(p, [48.5, 37.9]); await p.click('#pplace [data-pp="mid"]'); await p.waitForTimeout(300);
  await ready(); ok(!(await eye()).err && Math.abs((await eye()).lat - 48.5) < 0.01 && tiles.length > n1, "by eye: works inside an active war zone"); await view(p, C); await p.click('#pplace [data-pp="auto"]');
  // an area drawn by hand: the photo's spot is not near the middle of the map, so the box alone would miss it
  const lasso = async (la, lo, m, tall) => { await p.evaluate((q) => window.__asapMap.setView(q, 13, { animate: false }), [la, lo + 0.02]); await p.waitForTimeout(300);
    await p.locator('#pplace [data-pp="draw:lasso"]').click(); const pts = await p.evaluate(([a, b, r, v]) => { const M = window.__asapMap, o = M.getContainer().getBoundingClientRect(), l = []; for (let i = 0; i <= 24; i++) { const t = i / 24 * 6.2, q = M.latLngToContainerPoint([a + v / 110650 * Math.sin(t), b + r / 107500 * Math.cos(t)]); l.push([o.x + q.x, o.y + q.y]); } return l; }, [la, lo, m, tall]);
    const said = /Now draw on the map/.test(await txt(p)); await p.mouse.move(...pts[0]); await p.mouse.down(); for (const q of pts) await p.mouse.move(...q); await p.mouse.up(); await p.waitForTimeout(300); return said; };
  await p.click('#pplace [data-pp="new"]'); await drop(p, good, "area.png", "image/png"); await p.waitForSelector("#pplace .pic img"); await p.selectOption('#pplace [data-pp="width"]', "400");
  ok(await lasso(C[0], C[1] - 0.012, 1700, 500), "Draw by hand starts the map's own lasso and says what to do");
  const pl = await p.evaluate(() => window.OSAP_PHOTOPLACE.plan()); ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().area) && pl.km2 > 2.4 && pl.km2 < 2.9 && pl.n === 2 && /km² you drew/.test(await txt(p)), `the drawn area is the search area: ${pl.km2.toFixed(1)} km², ${pl.n} pieces`);
  if (OUT) await p.screenshot({ path: OUT + "/pp-area.png" });
  await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(900); ok(/piece 1 of/.test(await txt(p)), "it says which piece it is on"); if (OUT) await p.screenshot({ path: OUT + "/pp-area-busy.png" }); await done(p);
  const as = await p.evaluate(() => window.OSAP_PHOTOPLACE.state()), ar = await p.evaluate(() => window.OSAP_PHOTOPLACE.result()), aq = ar && ar.proposals[0], aoff = aq ? Math.hypot((aq.lat - truth[0]) * 110650, (aq.lon - truth[1]) * 111320 * cos) : 1e9;
  ok(as.grade === "strong" && aoff < 10 && as.pieces === pl.n && ar.inputs.area_drawn.pieces_searched === pl.n && ar.inputs.box_km === null, `found in the drawn area, ${aoff.toFixed(1)} m off, ${as.pieces} pieces in ${as.secs} s ${as.err}`);
  if (OUT) await p.screenshot({ path: OUT + "/pp-area-found.png" });
  await lasso(C[0] + 0.03, C[1] - 0.03, 500, 500); ok(await p.evaluate(() => !window.OSAP_PHOTOPLACE.state().grade), "drawing again clears the old answer");
  await p.click('#pplace [data-pp="run"]'); await done(p); ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().grade === "none" && window.OSAP_PHOTOPLACE.state().onMap === 0) && /No match in this area/.test(await txt(p)), "an area drawn elsewhere: no match, nothing outside the line is offered");
  // Stop in a drawn area: the first press ends after the piece in hand and says so
  await lasso(C[0] + 0.03, C[1] - 0.03, 3300, 500); await p.click('#pplace [data-pp="run"]'); await p.waitForFunction(() => /piece 2 of 3/.test(window.OSAP_PHOTOPLACE.state().stage), null, { timeout: 170000 }); await p.click('#pplace [data-pp="stop"]');
  ok(/best so far/.test(await txt(p)) && await p.evaluate(() => window.OSAP_PHOTOPLACE.state().busy), "Stop finishes the piece in hand first"); await done(p);
  ok(/You stopped after 2 of 3 pieces/.test(await txt(p)) && await p.evaluate(() => window.OSAP_PHOTOPLACE.result().inputs.area_drawn.stopped_early), "then says how much was looked at");
  await p.evaluate(() => window.TSAP.areaApi.setArea([[14, 100], [16, 100], [16, 102], [14, 102]])); await p.waitForTimeout(200); const t0 = tiles.length; await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(300);
  ok(/more than one search can cover/.test(await txt(p)) && tiles.length === t0 && !(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().busy)), "a huge area is refused in plain words, and no picture is asked for");
  await p.locator('#pplace [data-pp="draw:lasso"]').click(); await p.keyboard.press("Escape"); await p.waitForTimeout(200); ok(await p.evaluate(() => { const s = window.OSAP_PHOTOPLACE.state(); return !s.drawing && window.OSAP_PHOTOPLACE.isOpen(); }), "Esc cancels the drawing, and the window stays open");
  await p.evaluate(() => window.TSAP.areaApi.setArea(null)); await p.waitForTimeout(200); ok(await p.evaluate(() => !window.OSAP_PHOTOPLACE.state().area) && /dashed box/.test(await txt(p)), "deleting the area goes back to the box"); await view(p, C);
  // stop
  await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(800); await p.click('#pplace [data-pp="stop"]'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => { const s = window.OSAP_PHOTOPLACE.state(); return !s.busy && !s.grade && !s.err; }), "Stop stops it");
  // war zone
  await view(p, [48.5, 37.9]); const n0 = tiles.length; await p.click('#pplace [data-pp="run"]'); await p.waitForTimeout(1500);
  ok(await p.evaluate(() => { const s = window.OSAP_PHOTOPLACE.state(), m = window.__asapMap.getCenter(); return s.busy && !s.err && !!window.OSAP_RADARSITE.warZoneAt(m.lat, m.lng); }) && tiles.length > n0, "the search runs inside an active war zone"); await p.click('#pplace [data-pp="stop"]');
  await p.click('#pplace [data-pp="ground"]'); ok(/roofs, not walls/.test(await txt(p)), "from the ground: says what it cannot do");
  await p.click('#pplace [data-pp="sky"]'); await p.waitForTimeout(300); ok(await p.evaluate(() => window.OSAP_SKYLINE.isOpen() && !!document.querySelector("#sky .pic img")), "and hands the photo to Skyline match");
  ok(sent.length === 0, "nothing the size of a photo was sent anywhere"); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 1360, height: 900 } }, false);
  ok(await p.evaluate(() => !window.OSAP_PHOTOPLACE), "an account the server refuses: the tool is not there");
  await p.evaluate(() => window.OSAP_PHOTOCHECK.open()); await p.waitForTimeout(300); await p.setInputFiles("#phc input[data-phc-file]", { name: "yard.png", mimeType: "image/png", buffer: good }); await p.waitForTimeout(700);
  ok(!(await p.$("[data-phc-pp]")) && !!(await p.$("[data-phc-sky]")), "and Photo check offers no button for it"); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
{
  const { ctx, p, errors } = await start({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.evaluate(() => window.OSAP_PHOTOCHECK.open()); await p.waitForTimeout(300); await p.setInputFiles("#phc input[data-phc-file]", { name: "yard.png", mimeType: "image/png", buffer: good }); await p.waitForTimeout(700);
  await p.locator("[data-phc-pp]").click(); await p.waitForSelector("#pplace .pic img");
  ok(await p.evaluate(() => window.OSAP_PHOTOPLACE.state().photo && document.querySelector("#pplace .cbox").scrollWidth <= innerWidth + 1), "phone: opens from Photo check with the photo, and fits");
  await p.click('#pplace [data-pp="eye"]'); await p.waitForTimeout(300); ok(await p.evaluate(() => document.querySelector("#pplace .cbox").scrollWidth <= innerWidth + 1 && document.querySelectorAll("#pplace .eye canvas").length === 2), "phone: Match by eye fits");
  if (OUT) await p.screenshot({ path: OUT + "/pp-phone.png" }); ok(errors.length === 0, "no page errors " + errors.join("; ")); await ctx.close();
}
await finish(fails);
