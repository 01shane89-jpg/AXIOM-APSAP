// Headless check of Settings > Support (assets/osap-tier.js supportHtml): the panel says first whether the account can sign in.
// On an account whose email is not confirmed, Confirm email is the main button, and giving a free plan warns before and after that
// it does not let the person sign in. Confirming turns the line round. Phone and desktop; nothing scrolls sideways.
// The rows are built by the server's own rules (tools/support.mjs lookupRow, nextMeta); the network is a stand-in.
// Run from the repo root: node tests/support_panel_smoke.mjs   (needs playwright and Chromium; SHOTS=dir saves screenshots)
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { chromium } from "playwright";
import { rulesForPage } from "../tools/tiers.mjs";
import { lookupRow, nextMeta } from "../tools/support.mjs";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const root = process.cwd(), SHOTS = process.env.SHOTS || "";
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
const json = (o) => ({ contentType: "application/json", body: JSON.stringify(o) });

async function run(name, vp, mobile) {
  const user = { id: "00000000-0000-4000-8000-000000000001", email: "reviewer@example.com", created_at: "2026-12-20T00:00:00Z", confirmation_sent_at: "2026-12-20T00:00:00Z", app_metadata: { provider: "email", roles: [] } };
  const actor = { uid: "u1", role: "support" }, asked = [], errors = [];
  const row = () => lookupRow(user, user.app_metadata.osap_comp ? user.app_metadata.osap_comp.tier : "free", "");
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp, isMobile: mobile, hasTouch: mobile });
  await ctx.addInitScript(() => { try { localStorage.setItem("osap-home", "map"); localStorage.setItem("osap-auth", JSON.stringify({ access_token: "tok", refresh_token: "tok", until: Date.now() + 36e5 })); } catch (e) {} });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await ctx.route(/api\/osap-account/, (r) => r.fulfill(json({ gate: true, signedIn: true, uid: "u1", email: "helper@example.com", tier: "full", owner: false, staff: "support", qa: null, terms: { version: 999, accepted: true, at: "2026-12-21T00:00:00Z" }, rules: { ...rulesForPage(), course: null }, stripe: null })));
  await ctx.route(/api\/osap-admin/, (r) => {
    const b = JSON.parse(r.request().postData());
    if (b.cmd === "comp") user.app_metadata = nextMeta(user.app_metadata, "comp", { tier: b.tier, days: b.days }, actor, Date.now());
    if (b.cmd === "confirm") user.confirmed_at = new Date().toISOString();
    if (b.cmd === "log") return r.fulfill(json({ records: [{ at: new Date().toISOString(), actor: { email: "helper@example.com", role: "support" }, cmd: "comp", target: { email: user.email }, reason: "test", result: "done", op: "op-1" }] }));
    return r.fulfill(json({ ok: true, account: row() }));
  });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => { asked.push(d.message()); d.accept(); });
  await p.goto(base + "#th/timeline", { waitUntil: "domcontentloaded" });
  await p.waitForFunction(() => window.OSAP_TIER && window.OSAP_TIER.staff && window.OSAP_TIER.staff() === "support", null, { timeout: 60000 });
  await p.evaluate(() => window.OSAP_TIER.support());
  await p.fill('#tierdlg [data-tr-form="suplook"] input[name="email"]', user.email);
  await p.click('#tierdlg [data-tr-form="suplook"] button[type="submit"]');
  await p.waitForSelector("#tierdlg .trsup");
  const look = () => p.evaluate(() => { const d = document.getElementById("tierdlg"), s = d.querySelector(".trsup"), t = d.querySelector(".trusers");
    return { say: s.textContent, no: s.classList.contains("no"), first: !!(s.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING), main: [...d.querySelectorAll('[data-tr-form="supact"] .primary')].map((b) => b.textContent),
      btns: [...d.querySelectorAll("[data-sup]")].map((b) => b.textContent), side: d.querySelector(".cbox").scrollWidth - d.querySelector(".cbox").clientWidth, all: d.textContent }; });
  const shot = async (k) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/support-${name}-${k}.png` }); };
  const a = await look(); await shot("unconfirmed");
  ok(a.no && a.first && /can’t sign in yet/.test(a.say) && /isn’t confirmed/.test(a.say), `${name}: an unconfirmed account says first that it can't sign in`);
  ok(a.main.join() === "Confirm email" && a.btns.includes("Give free plan"), `${name}: Confirm email is the one main button (${a.btns.join(", ")})`);
  ok(a.side <= 1, `${name}: nothing scrolls sideways (${a.side} px)`);
  await p.fill('#tierdlg [name="reason"]', "store reviewer cannot get in");
  await p.click('#tierdlg [data-sup="comp"]');
  await p.waitForFunction(() => /Free plan given\./.test(document.getElementById("tierdlg").textContent));
  const b = await look();
  ok(/won’t let them sign in/.test(asked[0] || ""), `${name}: the question before a free plan warns that it does not let them sign in`);
  ok(b.no && /They still can’t sign in/.test(b.all), `${name}: after a free plan the panel still says they can't sign in`);
  await p.fill('#tierdlg [name="reason"]', "store reviewer cannot get in");
  await p.click('#tierdlg [data-sup="confirm"]');
  await p.waitForSelector("#tierdlg .trsup.ok");
  const c = await look(); await shot("confirmed");
  ok(!c.no && /This account can sign in/.test(c.say) && !c.btns.includes("Confirm email"), `${name}: once confirmed, it says the account can sign in and the button is gone`);
  await p.click('#tierdlg [data-tr="suplog"]');
  await p.waitForFunction(() => /My audit log[\s\S]*Give free plan/.test([...document.querySelectorAll("#tierdlg h3, #tierdlg h3 + .trusers")].map((x) => x.textContent).join(" ")), null, { timeout: 5000 }).then(() => ok(true, `${name}: the audit log uses the buttons' names`), () => ok(false, `${name}: the audit log uses the buttons' names`));
  ok(!errors.length, `${name}: no page errors ${errors.join(" | ")}`);
  await ctx.close();
}
await Promise.all([run("desktop", { width: 1400, height: 950 }, false), run("phone", { width: 390, height: 844 }, true)]);
await browser.close(); server.close();
console.log(fails ? fails + " FAILED" : "ALL PASSED");
process.exit(fails ? 1 : 0);
