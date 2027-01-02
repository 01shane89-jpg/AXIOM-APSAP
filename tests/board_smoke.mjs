// Headless check of the community chat board (community.html), on a computer and a phone: signed out it shows only the way in; a name, a
// message everyone sees at once, topics with a count of what is new, a reply, a report, hiding a person, deleting; the leaderboard is joined
// and left; the egg hunt score is shared only after a yes; new messages come by themselves; and it works
// inside the Community page of the company website, a different host of the same site, and in no other site. Words people type are never
// run as code. The server part is the real function with stand-in stores and accounts. SHOTS=dir saves screenshots.
// Run from the repo root: node tests/board_smoke.mjs   (needs playwright and Chromium)
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import board, * as FN from "../netlify/functions/osap-board.mjs";
import { CASES, accountKey } from "../tools/hunt.mjs";
const SHOTS = process.env.SHOTS || "", PAGE = readFileSync("community.html"), FOR = /for = "\/community\.html"[^[]*\[headers\.values\]\s+Content-Security-Policy = "(.*)"/.exec(readFileSync("netlify.toml", "utf8"))[1];
let port = 0; const OSAP = () => `http://osap.site.test:${port}`, WEB = () => `http://site.test:${port}`, OTHER = () => `http://other.test:${port}`;
const server = createServer(async (req, res) => {
  const host = (req.headers.host || "").split(":")[0], path = req.url.split("?")[0];
  if (path === "/api/osap-board") { let b = ""; for await (const x of req) b += x; const r = await board(new Request(OSAP() + req.url, { method: req.method, headers: req.headers, body: b || undefined })); res.writeHead(r.status, { "content-type": "application/json" }); return res.end(await r.text()); }
  if (path === "/.netlify/identity/token") { let b = ""; for await (const x of req) b += x; const u = /refresh_token=r-(\w+)/.exec(b); res.writeHead(u ? 200 : 400, { "content-type": "application/json" }); return res.end(u ? JSON.stringify({ access_token: u[1], refresh_token: "r-" + u[1], expires_in: 3600 }) : "{}"); }
  if (host === "osap.site.test" && path === "/community.html") { res.writeHead(200, { "content-type": "text/html", "x-frame-options": "SAMEORIGIN", "content-security-policy": FOR.replace("https://axiom-intelligence-systems.com", WEB()) }); return res.end(PAGE); }
  if (path === "/board" && host !== "osap.site.test") { res.writeHead(200, { "content-type": "text/html" }); return res.end(`<!doctype html><title>Community</title><body style="margin:0"><h1>Community</h1><iframe src="${OSAP()}/community.html" title="OSINT chat board" style="width:100%;height:640px;border:0"></iframe>`); }
  res.writeHead(path === "/" ? 200 : 404, { "content-type": "text/html" }); res.end("<title>OSAP</title>");
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r)); port = server.address().port;
const store = () => { const m = new Map(); let n = 0; return { m, get: async (k) => (m.has(k) ? structuredClone(m.get(k).v) : null), getWithMetadata: async (k) => (m.has(k) ? { data: structuredClone(m.get(k).v), etag: m.get(k).e } : null), setJSON: async (k, v) => { m.set(k, { v: structuredClone(v), e: "e" + ++n }); return { modified: true }; } }; };
let DB, skew = 0; const OPEN = Math.min(...CASES.map((c) => Date.parse(c.open))), T0 = OPEN + 2 * 864e5, began = Date.now(), set = { OSAP_OWNERS: "id:boss", OSAP_BOARD: "on" };
globalThis.Netlify = { env: { get: (k) => set[k] || "" } };
FN.useStore((n) => DB[n]); FN.useWho(async (r) => { const t = (r.headers.get("authorization") || "").slice(7); return t ? { id: t, email: t + "@example.com" } : null; }); FN.useNow(() => T0 + Date.now() - began + skew);
const browser = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--host-resolver-rules=MAP *.test 127.0.0.1, MAP site.test 127.0.0.1", "--no-proxy-server"] });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const errors = [], COMPUTER = { viewport: { width: 1100, height: 800 } }, PHONE = { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true };
async function person(who, opts, url, old) {
  const ctx = await browser.newContext(opts), p = await ctx.newPage(); p.setDefaultTimeout(10000); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => { errors.push("dialog"); d.dismiss(); });
  await ctx.addInitScript(([u, o]) => { if (u && location.hostname === "osap.site.test" && !localStorage.getItem("osap-auth")) localStorage.setItem("osap-auth", JSON.stringify({ access_token: o ? "stale" : u, refresh_token: "r-" + u, until: Date.now() + (o ? -1000 : 36e5) })); }, [who, old]);
  await p.goto(url || OSAP() + "/community.html"); return { ctx, p };
}
const txt = (f, s = "#list") => f.locator(s).innerText(), shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, n + ".png") }); };
const topic = async (f, t) => { if (await f.locator("#pick").isVisible()) await f.click("#pick"); await f.locator("#tabs button", { hasText: t }).click(); };
const act = (f, t) => f.getByRole("button", { name: t, exact: true }).last().click();
const say = async (f, t) => { skew += 11e3; await f.fill("#t", t); await act(f, "Post"); await f.locator(".m .x", { hasText: t.slice(0, 20) }).last().waitFor(); };
const named = async (f, n) => { await act(f, "Pick a name to post"); await f.fill("#nm", n); await act(f, "Agree and use this name"); await f.waitForSelector("#t"); };
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

for (const [label, opts] of [["computer", COMPUTER], ["phone", PHONE]]) {
  DB = { "osap-board": store(), "osap-hunt": store() };
  const o = await person(null, opts); await o.p.waitForSelector(".mid .pri"); ok(/Sign in to read and post/.test(await txt(o.p)) && !(await o.p.locator("nav").isVisible()) && !(await o.p.locator("#pick").isVisible()), label + ": signed out, only the way in"); await shot(o.p, label + "-out");
  const A = await person("ana", opts, null, true), a = A.p; await a.waitForSelector("#tabs button", { state: "attached" }); ok((await a.evaluate(() => JSON.parse(localStorage.getItem("osap-auth")).access_token)) === "ana", label + ": a sign-in that ran out is renewed and kept for OSAP");
  /* signing in elsewhere in this browser shows here without a reload */
  const second = await o.ctx.newPage(); await second.goto(OSAP() + "/"); await second.evaluate(() => localStorage.setItem("osap-auth", JSON.stringify({ access_token: "dan", refresh_token: "r-dan", until: Date.now() + 36e5 }))); await o.p.waitForSelector("#tabs button", { state: "attached" }); ok(true, label + ": signing in in another tab opens the board"); await o.ctx.close();
  await act(a, "Pick a name to post"); ok(/Never identify or track a private person/.test(await txt(a, "#dlg")), label + ": the rules are shown with the first name"); await shot(a, label + "-name");
  await a.fill("#nm", "Axiom support"); await act(a, "Agree and use this name"); await a.waitForFunction(() => document.querySelector("#dsay").textContent); ok(/Axiom's own/.test(await txt(a, "#dsay")), label + ": a refused name says why, in place"); await a.fill("#nm", "Trail Walker"); await act(a, "Agree and use this name"); await a.waitForSelector("#t");
  await say(a, 'The ministry\'s own notice is here: https://example.org/notice?id=4&x=1. <img src=x onerror=alert(1)> [b](javascript:alert(1))');
  ok((await a.locator(".m .x a").count()) === 1 && (await a.locator(".m .x a").getAttribute("href")) === "https://example.org/notice?id=4&x=1" && !(await a.locator(".m img").count()), label + ": a web link is live, and nothing else typed becomes code");
  const Be = await person("ben", opts), c = Be.p; await c.waitForSelector(".m"); ok(/ministry/.test(await txt(c)) && !/waiting|first message/i.test(await txt(a, "body")), label + ": the first message shows to everyone at once");
  const Bo = await person("boss", opts), b = Bo.p; await b.waitForSelector(".m"); ok(!/waiting/i.test(await txt(b, "body")), label + ": nothing waits for the owner");
  await named(c, "Ben K."); await c.locator(".m").first().getByRole("button", { name: "Reply" }).click(); ok(/Replying to Trail Walker/.test(await txt(c, "#re")), label + ": a reply says who it answers");
  await a.fill("#t", "half written"); const t1 = Date.now(); await say(c, "Thanks. The date on that page is a day earlier than the first report."); await a.waitForSelector(".m .q"); ok(Date.now() - t1 < 8000 && (await a.inputValue("#t")) === "half written", label + ": a new message comes by itself within seconds, without losing what is being written");
  /* topics */
  await topic(c, "Geolocation"); await c.waitForSelector("text=Nothing here yet"); await say(c, "Which river is this bridge over?"); await a.waitForFunction(() => /Geolocation\s*1/.test(document.querySelector("#tabs").textContent)); ok(!/river/.test(await txt(a)), label + ": a topic says how many messages are new, and keeps them to itself");
  if (label === "phone") { await a.click("#pick"); await shot(a, label + "-topics"); ok((await a.locator("#tabs button").count()) === 10 && (await wide(a)) <= 0, "phone: the topics open from one button"); await a.click("#pick"); } else await shot(a, label + "-topics");
  await topic(a, "Geolocation"); await a.waitForSelector("text=Which river"); ok(!/Geolocation\s*1/.test(await a.locator("#tabs").textContent()) && (await a.inputValue("#t")) === "", label + ": opening it shows them and clears the count"); await topic(a, "General");
  ok((await a.locator(".m").count()) === 2 && (await wide(a)) <= 0, label + ": both messages show and nothing runs off the side"); await shot(a, label + "-board");
  await act(a, "Report"); await a.locator("#dlg .pri").click(); await a.waitForSelector("text=Reported"); await act(a, "Hide this person"); ok((await a.locator(".m").count()) === 1 && /1 from people you hid/.test(await txt(a)), label + ": a message can be reported and a person hidden"); await act(a, "Show them");
  ok((await a.inputValue("#t")) === "half written", label + ": each topic keeps its own draft");
  /* the leaderboard */
  const C = CASES.filter((x) => Date.parse(x.open) === OPEN), rec = (n) => ({ c: Object.fromEntries(C.slice(0, n).map((x) => [x.id, { s: OPEN + 6e4, d: OPEN + 6e5, h: 0, x: 0, t: x.tools }])), b: {} });
  await DB["osap-hunt"].setJSON(await accountKey("ana"), rec(1)); await DB["osap-hunt"].setJSON(await accountKey("ben"), rec(3));
  await topic(c, "Egg hunt leaderboard"); await c.waitForSelector("text=Nobody is on it yet"); await act(c, "Put me on the leaderboard"); await c.waitForSelector("tr.me");
  await topic(a, "Egg hunt leaderboard"); await a.waitForSelector("table"); ok(!/Trail Walker/.test(await txt(a, "table")), label + ": a player who has not opted in is not listed"); await act(a, "Put me on the leaderboard"); await a.waitForSelector("tr.me"); ok(/1\s+Ben K\.\s+300\s+2\s+Trail Walker \(you\)\s+100/.test(await txt(a, "tbody")) && (await wide(a)) <= 0, label + ": the leaderboard, in order of points"); await shot(a, label + "-leaderboard");
  await act(a, "Leave the leaderboard"); await a.waitForSelector("tr.me", { state: "detached" }); ok(!/Trail Walker/.test(await txt(a)), label + ": leaving takes the name off");
  /* the button in the egg hunt opens #share */
  const s1 = await A.ctx.newPage(); s1.setDefaultTimeout(10000); await s1.goto(OSAP() + "/community.html#share"); await s1.waitForSelector("#dlg[open]"); ok(/I have 100 points in the Easter egg hunt, with 1 of 5 cases solved\./.test(await txt(s1, "#dlg")) && !JSON.stringify([...DB["osap-board"].m]).includes("I have 100"), label + ": the score is shown word for word first, and nothing is posted yet"); await shot(s1, label + "-share");
  await act(s1, "Cancel"); await act(s1, "Share my score"); await act(s1, "Share it"); await s1.waitForSelector(".m >> text=I have 100 points"); ok(/Shared from the hunt/.test(await txt(s1)) && !(await s1.locator("#dlg").isVisible()), label + ": after a yes it is in the Easter egg hunt topic"); await shot(s1, label + "-shared"); await s1.close();
  await DB["osap-hunt"].setJSON(await accountKey("eve"), rec(2)); const Ev = await person("eve", opts, OSAP() + "/community.html#share"); await Ev.p.waitForSelector("#nm"); await Ev.p.fill("#nm", "Eve O."); await act(Ev.p, "Agree and use this name"); await Ev.p.waitForSelector("text=Share your score in the chat?"); await act(Ev.p, "Share it"); await Ev.p.waitForSelector(".m >> text=I have 200 points"); ok(true, label + ": someone new picks a name first, then is asked"); await Ev.ctx.close();
  /* inside the company website, and refused elsewhere */
  const W = await person("ana", opts, WEB() + "/board"), f = W.p.frameLocator("iframe"); await f.locator("#tabs button").first().waitFor({ state: "attached" }); await f.locator(".m").first().waitFor(); ok(!(await f.locator("header").isVisible()), label + ": signed in inside the website's Community page"); await shot(W.p, label + "-in-website");
  await W.p.goto(OTHER() + "/board"); await W.p.waitForTimeout(700); ok(!(await W.p.frames().some((x) => x !== W.p.mainFrame() && x.url().includes("community.html") && !x.url().startsWith("chrome-error"))), label + ": no other site can frame it");
  await topic(a, "General"); await a.locator(".m").first().getByRole("button", { name: "Delete" }).click(); await a.locator("#dlg .pri").click(); await a.waitForSelector("text=A message that is no longer here"); ok(!/ministry/.test(await txt(a)), label + ": a deleted message is gone, from the reply too");
  const t2 = await A.ctx.newPage(); await t2.goto(OSAP() + "/"); await t2.evaluate(() => localStorage.removeItem("osap-auth")); await a.waitForSelector("text=Sign in to read and post"); ok(!/Ben K/.test(await txt(a, "body")), label + ": signing out in OSAP clears the board here");
  for (const x of [A, Bo, Be, W]) await x.ctx.close();
}
set.OSAP_BOARD = ""; const Z = await person("zoe", COMPUTER); await Z.p.waitForSelector("text=opens soon"); ok(true, "switched off: it says it opens soon"); await Z.ctx.close();
ok(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close(); server.close(); console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
