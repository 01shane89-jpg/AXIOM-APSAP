// Where a push alert's link opens OSAP (tools/push_lib.mjs LIVE and appLink, tools/push_watches.mjs, sw.js). Until 22 Dec 2026
// every alert opened the old github.io copy, which shows a personal account name and forwards twice before the story.
// The real push job is run on a small ledger in a temporary folder, with stand-ins for ntfy and for OSAP's own notification
// server; the notification link is then given to the service worker's own push code, as it is now and as it was before.
// Run from the repo root: node tests/push_links.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import vm from "node:vm";
import { spawn } from "node:child_process";
import { LIVE, appLink } from "../tools/push_lib.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const HOME = "https://osap.axiom-intelligence-systems.com/";
ok(LIVE === HOME, "alerts open OSAP at the company's address");
ok(appLink(HOME + "?wopen=k1#ph/timeline") === "./?wopen=k1#ph/timeline", "a notification's link is relative to the installed app");
ok(appLink("https://elsewhere.test/x") === "https://elsewhere.test/x", "a link elsewhere is left as it is");

// ---------- 1. the real push job: one team claim watch whose ledger gained an official line since the last check ----------
const root = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "osap-links-"));
const now = Date.now(), at = (h) => new Date(now - h * 36e5).toISOString().slice(0, 16);
const LID = "ldg-0123456789ab", WID = "wc01234567-0123456789ab";
for (const d of ["data/live/news", "data/live/ledger", "state"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
fs.writeFileSync(path.join(dir, "data/live/news/ph.js"), "");
fs.writeFileSync(path.join(dir, "data/live/ledger/ph.js"), "window.OSAP_LEDGER=" + JSON.stringify({ asof: at(0).replace("T", " ") + "Z", cc: "ph", ledgers: [{ id: LID, t: "Planted story", d: at(1),
  rows: [["Outlet A", "other", "", at(5), "https://planted.osap.invalid/a", "Planted story starts", 0, "f"], ["Outlet B", "other", "", at(1), "https://planted.osap.invalid/b", "Ministry says planted story is over", 0, "ro"]], figs: [] }] }) + ";\n");
fs.writeFileSync(path.join(dir, "state/s.json"), JSON.stringify({ watches: {}, claims: { [WID]: { v: 1, off: [], dis: [], figs: {}, last: at(5) + "Z", quiet: false, n: 1 } } }));
const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/planted", keys: { p256dh: "B".repeat(87), auth: "A".repeat(22) } };
fs.writeFileSync(path.join(dir, "list.json"), JSON.stringify({ watches: [{ id: WID, kind: "claim", ledger: LID, title: "Planted story", name: "Team claim", cc: "ph", topic: "osap-0123456789abcdef01", minSev: 1, wp: sub }] }));
const got = { ntfy: [], web: [] };
const srv = http.createServer((q, s) => {
  let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => {
    s.setHeader("content-type", "application/json");
    if (q.url.startsWith("/token")) return s.end('{"value":"stand-in"}');
    if (q.url === "/web") { got.web.push(JSON.parse(b)); return s.end('{"results":[{"ok":true}]}'); }
    got.ntfy.push(JSON.parse(b)); s.end("{}");
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const run = await new Promise((done) => {
  const c = spawn(process.execPath, [path.join(root, "tools/push_watches.mjs")], { cwd: dir, env: { ...process.env, PUSH_LIST: path.join(dir, "list.json"), PUSH_STATE: path.join(dir, "state/s.json"),
    PUSH_NTFY: base, WEBPUSH_API: base + "/web", ACTIONS_ID_TOKEN_REQUEST_URL: base + "/token", ACTIONS_ID_TOKEN_REQUEST_TOKEN: "stand-in", PUSH_BRIEF: "0", PUSH_TEST: "", PUSH_DRY: "" } });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", (code) => done({ code, out }));
});
srv.close(); fs.rmSync(dir, { recursive: true, force: true });
const click = (got.ntfy[0] || {}).click || "", web = (((got.web[0] || {}).sends || [])[0] || { msg: {} }).msg.url || "";
ok(run.code === 0 && got.ntfy.length === 1 && got.web.length === 1, "the push job sent the alert once to each channel" + (run.code ? ":\n" + run.out : ""));
ok(click === HOME + "?ldopen=" + encodeURIComponent("ph:" + LID) + "#ph/timeline", "the ntfy alert opens the claim at the company's address: " + click);
ok(web === "./?ldopen=" + encodeURIComponent("ph:" + LID) + "#ph/timeline", "OSAP's own notification opens it inside the app: " + web);
ok(!/github\.io/.test(JSON.stringify(got)), "no alert names the old github.io address");

// ---------- 2. the service worker's own push code: the reader lands on the claim, not the front page ----------
const sw = fs.readFileSync("sw.js", "utf8"), a = sw.indexOf("const PUSH_BASES"), code = sw.slice(a, sw.indexOf("// Watch notifications", a));
async function opened(src, u) {
  let shown = null, h = null;
  const self = { addEventListener: (n, f) => { if (n === "push") h = f; }, registration: { showNotification: async (t, o) => { shown = o; } } };
  vm.runInNewContext(src, { self, String, JSON });
  let p; h({ data: { json: () => ({ t: "x", b: "y", u }) }, waitUntil: (x) => { p = x; } }); await p;
  return shown.data.url;
}
const before = code.replace(/const PUSH_BASES = \[[^\]]*\]/, 'const PUSH_BASES = ["https://01shane89-jpg.github.io/AXIOM-APSAP/", "https://axiom-osap.netlify.app/"]');
ok(a > 0 && before !== code, "the service worker's push code was found");
ok(await opened(code, web) === web, "today's service worker opens the claim");
ok(await opened(before, web) === web, "a service worker installed before this change opens the claim too");
ok(await opened(code, click) === web, "a full company address is opened inside the app");
ok(await opened(code, "https://01shane89-jpg.github.io/AXIOM-APSAP/?wopen=k#ph/timeline") === "./?wopen=k#ph/timeline", "an alert sent before this change still opens its story");
ok(await opened(code, "https://elsewhere.test/?wopen=k") === "./", "a link elsewhere is still not followed");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
