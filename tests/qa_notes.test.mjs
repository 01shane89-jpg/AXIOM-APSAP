// QA notes and the QA feature checklist (tools/qa_notes.mjs, tools/qa_features.mjs, netlify/functions/osap-qa.mjs): who may
// write a note, what a note keeps, notes saved once, the daily cap, who reads them back, the team site's token feed, and that
// the checklist never lists an owner-only locked feature and the qa role never reaches one.
// Run from the repo root after `npm ci --prefix netlify`: node tests/qa_notes.test.mjs
import http from "node:http";
import { memoryStore } from "./codes_store.mjs";
import { qaRole, makeNote, cleanPath, cleanText, cleanShot, visibleNotes, since, opKey, TEXT_MAX, NOTES_PER_DAY, SHOT_MAX } from "../tools/qa_notes.mjs";
import { QA_FEATURES } from "../tools/qa_features.mjs";
import { staffRole } from "../tools/support.mjs";
import { isOwner, planOf } from "../tools/owner.mjs";
import { tierOfRoles, TIERS } from "../tools/tiers.mjs";
import { LOCKED, LOCKED_ASSETS, grantsOf } from "../tools/locked.mjs";
import fs from "node:fs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
function throws(f, status, m) {
  try { f(); ok(false, m + " (did not refuse)"); } catch (e) { ok(e.status === status, m + (e.status === status ? "" : " (got " + e.status + " " + e.message + ")")); }
}
const C = "2026-01-01T00:00:00Z", OWNERS = "owner@x.io";

/* ---------- the checklist ---------- */
const F = QA_FEATURES.features, ids = F.map((f) => f.id);
ok(F.length >= 100, "the checklist lists every feature (" + F.length + ")");
ok(new Set(ids).size === ids.length, "feature ids are unique");
ok(ids.every((id) => /^[a-z0-9-]{3,40}$/.test(id)), "feature ids are short and stable-looking");
ok(F.every((f) => TIERS.includes(f.tier)), "every feature names a real plan");
ok(F.every((f) => f.area && f.name && f.where && f.check), "every feature has an area, a name, where to find it and what to check");
const LOCKED_WORDS = /emitter|\brfi\b|triangulat|jamming|gps interference|gone quiet|dark.?ship|orbit|racetrack|planes in sentinel|nobody.s reporting|radar coverage|blind spot|nisar|l-band/i;
ok(F.every((f) => !LOCKED_WORDS.test([f.id, f.name, f.where, f.check].join(" "))), "no owner-only locked feature is on the checklist");
ok(F.every((f) => !LOCKED.some((l) => l.id === f.id)), "no checklist id is a locked feature id");
ok(F.every((f) => !("retired" in f) || /^\d{4}-\d{2}-\d{2}$/.test(f.retired)), "a retired feature carries the date it left the app");
for (const id of ["acct-signup", "tabs-et", "tabs-econ", "wx-metar", "ov-space", "ov-clear", "ov-transit", "news-claimtrail"]) ok(ids.includes(id), "published feature id kept: " + id);

/* ---------- roles ---------- */
const qaU = { id: "u-qa", email: "qa@x.io", confirmed_at: C, app_metadata: { roles: ["qa"] } };
ok(qaRole(qaU, OWNERS) === "qa", "a confirmed account with the qa role may write notes");
ok(qaRole({ ...qaU, confirmed_at: null }, OWNERS) === null, "an unconfirmed account with the qa role may not");
ok(qaRole({ id: "p", email: "p@x.io", confirmed_at: C, app_metadata: { roles: ["full"] } }, OWNERS) === null, "a paying customer may not");
ok(qaRole({ email: "owner@x.io", confirmed_at: C, app_metadata: {} }, OWNERS) === "owner", "the owner may");
ok(qaRole({ email: "s@x.io", confirmed_at: C, app_metadata: { roles: ["support"] } }, OWNERS) === "support", "support may");
ok(qaRole(null, OWNERS) === null, "signed out: nobody");
ok(staffRole(qaU, OWNERS) === null, "the qa role is not support: no account tools");
ok(!isOwner(qaU, OWNERS), "the qa role is not the owner");
ok(planOf(qaU, OWNERS, tierOfRoles) === "free", "the qa role gives no plan by itself");
ok(grantsOf(qaU, "").size === 0, "the qa role opens no owner-only locked feature");

/* ---------- a note ---------- */
const by = { uid: "u-qa", email: "qa@x.io", role: "qa" };
const n = makeNote({ feature: "tool-route", kind: "ux", text: "  Route button\r\nzooms out  ", screen: "Route\u0007", view: "Thailand > Timeline",
  path: "/index.html?token=abc#access_token=xyz", version: "2d1d832d15ae", device: "iPhone 390x844", extra: "dropped" }, by, "id1", Date.parse(C));
ok(n.feature === "tool-route" && n.featureName && n.area === "Map tools", "a note carries the feature, its name and its area");
ok(n.text === "Route button\nzooms out", "the note's words keep line breaks and lose extra space");
ok(n.path === "/index.html", "the page path never keeps its query or hash (sign-in or reset tokens)");
ok(n.screen === "Route" && n.kind === "ux" && n.version === "2d1d832d15ae", "screen cleaned, kind and version kept");
ok(!("extra" in n) && n.by.role === "qa" && Date.parse(n.at) === Date.parse(C), "a note holds only its own fields, who wrote it and when");
ok(makeNote({ text: "no feature picked", kind: "nonsense" }, by, "id2").feature === "" && makeNote({ text: "abcd", kind: "nope" }, by, "x").kind === "bug", "no feature is fine; an unknown kind becomes bug");
ok(makeNote({ text: "abcd", version: "<script>" }, by, "x").version === "", "a version that is not a plain id is dropped");
throws(() => makeNote({ feature: "made-up", text: "hello there" }, by, "x"), 400, "a feature not on the checklist is refused");
throws(() => makeNote({ feature: LOCKED[0].id, text: "hello there" }, by, "x"), 400, "a locked feature id is refused");
throws(() => cleanText("ok"), 400, "a note needs a few words");
throws(() => cleanText("x".repeat(TEXT_MAX + 1)), 400, "a note over " + TEXT_MAX + " characters is refused");
ok(cleanPath("javascript:alert(1)") === "/" && cleanPath("/a b") === "/", "a path that is not a plain path becomes /");
throws(() => opKey("u", "short"), 400, "a note without an op id is refused");
ok(visibleNotes([{ by: { uid: "a" } }, { by: { uid: "b" } }], { uid: "a", role: "qa" }).length === 1, "a tester reads back only their own notes");
ok(visibleNotes([{ by: { uid: "a" } }, { by: { uid: "b" } }], { uid: "o", role: "owner" }).length === 2, "the owner reads every note");
ok(since([{ at: "2026-01-01T00:00:00Z" }, { at: "2026-02-01T00:00:00Z" }], "2026-01-15T00:00:00Z").length === 1 && since([{ at: C }], "garbage").length === 1, "since filters by time and ignores a bad time");

/* ---------- screenshots ---------- */
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const durl = (type, buf) => "data:" + type + ";base64," + buf.toString("base64");
ok(cleanShot(null) === null && cleanShot("") === null, "no screenshot is fine");
ok(cleanShot(durl("image/jpeg", JPG)).buf.equals(JPG) && cleanShot(durl("image/png", PNG)).type === "image/png", "a JPEG or PNG screenshot is kept byte for byte");
throws(() => cleanShot(durl("image/svg+xml", Buffer.from("<svg onload=alert(1)>"))), 400, "an SVG (which can carry script) is refused");
throws(() => cleanShot(durl("text/html", Buffer.from("<html>"))), 400, "a non-picture is refused");
throws(() => cleanShot(durl("image/jpeg", PNG)), 400, "a PNG labelled as JPEG is refused");
throws(() => cleanShot(durl("image/png", Buffer.from("<html><script>x</script></html>........"))), 400, "HTML dressed as a PNG is refused");
throws(() => cleanShot(durl("image/jpeg", Buffer.concat([JPG, Buffer.alloc(SHOT_MAX)]))), 400, "a screenshot over " + SHOT_MAX + " bytes is refused");

/* ---------- the function, end to end ---------- */
const users = new Map([
  ["u-own", { id: "u-own", email: "owner@x.io", confirmed_at: C, app_metadata: {} }],
  ["u-qa", qaU],
  ["u-qa2", { id: "u-qa2", email: "qa2@x.io", confirmed_at: C, app_metadata: { roles: ["qa"] } }],
  ["u-unconf", { id: "u-unconf", email: "un@x.io", app_metadata: { roles: ["qa"] } }],
  ["u-paid", { id: "u-paid", email: "paid@x.io", confirmed_at: C, app_metadata: { roles: ["full"] } }],
]);
const tokens = { "tok-owner": "u-own", "tok-qa": "u-qa", "tok-qa2": "u-qa2", "tok-unconf": "u-unconf", "tok-paid": "u-paid" };
const srv = http.createServer((q, s) => {
  if (q.url === "/.netlify/identity/user") {
    const id = tokens[(q.headers.authorization || "").replace(/^Bearer /, "")];
    if (!id) { s.writeHead(401); s.end("{}"); return; }
    s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify(users.get(id))); return;
  }
  s.writeHead(404); s.end();
});
await new Promise((r) => srv.listen(0, r));
const BASE = "http://127.0.0.1:" + srv.address().port;
const env = { OSAP_OWNERS: OWNERS };
globalThis.Netlify = { env: { get: (k) => env[k] } };
const mod = await import("../netlify/functions/osap-qa.mjs");
const store = memoryStore();
mod.useStore(() => store);
let opn = 0;
const call = async (tok, body) => {
  const r = await mod.default(new Request(BASE + "/api/osap-qa", { method: "POST", headers: tok ? { authorization: "Bearer " + tok } : {}, body: JSON.stringify(body) }));
  return { status: r.status, j: await r.json() };
};
const add = (tok, extra = {}) => call(tok, { cmd: "add", op: "op-test-" + String(++opn).padStart(4, "0"), feature: "tool-route", kind: "bug", text: "route did not draw", screen: "Route", path: "/", ...extra });
const noteCount = () => [...store.m.keys()].filter((k) => k.startsWith("n/")).length;
const logs = []; const log0 = console.log; console.log = (...a) => { logs.push(a.join(" ")); log0(...a); };

ok((await add(null)).status === 401, "signed out: 401");
ok((await add("forged")).status === 401, "a token Identity does not accept: 401");
ok((await add("tok-paid")).status === 403, "a paying customer who is not staff: 403");
ok((await add("tok-unconf")).status === 403, "an unconfirmed account holding the qa role: 403");
ok((await call("tok-paid", { cmd: "features" })).status === 403, "a customer cannot read the checklist through the app");
ok(noteCount() === 0, "after the refusals no note was saved");

let r = await call("tok-qa", { cmd: "features" });
ok(r.status === 200 && r.j.features.length === F.length, "a tester gets the checklist for the form");
r = await add("tok-qa", { text: "Route button zooms all the way out", path: "/?recovery=secret#x" });
ok(r.status === 200 && r.j.ok && r.j.id && noteCount() === 1, "a tester saves a note");
const saved = [...store.m.entries()].find(([k]) => k.startsWith("n/"));
const rec = JSON.parse(saved[1].body);
ok(rec.by.uid === "u-qa" && rec.by.role === "qa" && rec.by.email === "qa@x.io" && rec.path === "/", "the saved note names the tester from the server's view and drops the query");
ok(!logs.some((l) => /zooms all the way|qa@x\.io|Plan a route|recovery/.test(l)), "function logs carry no note words, email or feature name");
r = await call("tok-qa", { cmd: "add", op: "op-same-123456", text: "first tap of the same note", feature: "" });
const r2 = await call("tok-qa", { cmd: "add", op: "op-same-123456", text: "first tap of the same note", feature: "" });
ok(r.status === 200 && r2.status === 200 && r.j.id === r2.j.id && noteCount() === 2, "the same note sent twice is saved once");
ok((await call("tok-qa", { cmd: "add", text: "no op id here" })).status === 400, "a note without an op id is refused");
ok((await call("tok-qa", { cmd: "add", op: "op-big-123456", text: "x".repeat(1200) })).status === 400 && noteCount() === 2, "an over-long note is refused and not saved");
ok((await call("tok-qa", { cmd: "delete", op: "op-del-123456" })).status === 400, "there is no command to change or remove a note");
await add("tok-qa2", { text: "second tester note" });
await add("tok-owner", { text: "owner note on route" });
r = await call("tok-qa", { cmd: "mine" });
ok(r.status === 200 && r.j.notes.length === 2 && r.j.notes.every((x) => x.by.uid === "u-qa"), "a tester reads back only their own notes");
r = await call("tok-owner", { cmd: "mine" });
ok(r.status === 200 && r.j.notes.length === 4, "the owner reads back every note");
ok(Date.parse(r.j.notes[0].at) >= Date.parse(r.j.notes[r.j.notes.length - 1].at), "notes come newest first");
{
  const broken = memoryStore(); broken.setJSON = async () => ({ modified: false });
  mod.useStore(() => broken);
  ok((await add("tok-qa", { text: "store down test" })).status === 503, "if the note cannot be written the tester is told (503)");
  mod.useStore(() => store);
}
{
  // the daily cap
  const k = "c/" + new Date().toISOString().slice(0, 10) + "/u-qa2";
  await store.setJSON(k, { n: NOTES_PER_DAY });
  ok((await add("tok-qa2", { text: "one too many" })).status === 429, "past " + NOTES_PER_DAY + " notes a day: 429");
}

/* a note with its automatic screenshot */
r = await add("tok-qa", { text: "map tiles blank after zoom", shot: durl("image/jpeg", JPG), shotLockedOut: true });
const withShot = [...store.m.entries()].filter(([k]) => k.startsWith("n/")).map(([, v]) => JSON.parse(v.body)).find((x) => x.id === r.j.id);
ok(r.status === 200 && withShot && withShot.shot && withShot.shot.type === "image/jpeg" && withShot.shot.bytes === JPG.length && withShot.shot.lockedLeftOut === true, "a note keeps its screenshot's type, size and whether owner-only layers were left out");
ok(store.m.has("s/" + r.j.id) && store.m.get("s/" + r.j.id).raw.equals(JPG), "the screenshot is stored beside the note, byte for byte");
ok(!withShot.shot.data && !JSON.stringify(withShot).includes(JPG.toString("base64").slice(0, 40)), "the note record itself carries no picture data");
const nBefore = noteCount();
ok((await add("tok-qa", { text: "bad picture try", shot: durl("image/svg+xml", Buffer.from("<svg/>")) })).status === 400 && noteCount() === nBefore && ![...store.m.keys()].some((k) => k.startsWith("s/") && !store.m.has("n/" + k.slice(2))), "a bad screenshot refuses the whole note and stores nothing");
{
  const big = "data:image/jpeg;base64," + "A".repeat(Math.ceil(SHOT_MAX * 4 / 3) + 9000);
  ok((await add("tok-qa", { text: "huge picture", shot: big })).status === 413, "a request too big for any screenshot: 413");
}
ok((await add("tok-paid", { text: "customer picture", shot: durl("image/jpeg", JPG) })).status === 403, "a customer cannot send a screenshot either (403)");

/* a beta tester's code: Full and the QA button until 7 days pass without a note (owner 2026-12-28) */
{
  const C2 = await import("../tools/codes.mjs"), cmod = await import("../netlify/functions/osap-codes.mjs"), amod = await import("../netlify/functions/osap-account.mjs");
  const D = 864e5, ago = (d) => new Date(Date.now() - d * D).toISOString(), put = (u) => users.set(u.id, u);
  put({ id: "u-t", email: "t@x.io", confirmed_at: C, app_metadata: { roles: ["mid"], keep: 1 } });
  put({ id: "u-t2", email: "t2@x.io", confirmed_at: C, app_metadata: {} });
  Object.assign(tokens, { "tok-t": "u-t", "tok-t2": "u-t2" });
  let down = false;
  const ids = { async listUsers() { return [...users.values()]; }, async getUser(id) { const u = users.get(id); if (!u) throw new Error("no user"); return { ...u, appMetadata: structuredClone(u.app_metadata) }; },
    async updateUser(id, a) { if (down) throw new Error("down"); users.get(id).app_metadata = a.app_metadata; } };
  const codes = memoryStore(), aud = memoryStore();
  cmod.useStore(() => codes); cmod.useAuditStore(() => aud); cmod.useIdentity(() => ids); mod.useIdentity(() => ids);
  const cc = async (tok, body) => { const x = await cmod.default(new Request(BASE + "/api/osap-codes", { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + tok }, body: body && JSON.stringify(body) })); return { status: x.status, j: await x.json() }; };
  const acct = async (tok) => (await amod.default(new Request(BASE + "/api/osap-account", { headers: { authorization: "Bearer " + tok } }))).json();
  const meta = () => users.get("u-t").app_metadata, set = (b) => { meta().osap_beta = { ...meta().osap_beta, ...b }; };
  env.OSAP_EARLY_ACCESS = "off";
  ok((await cc("tok-t", { make: { for: "t@x.io", tester: true } })).status === 403, "tester: only the owner makes a code");
  let x = await cc("tok-owner", { make: { for: "t@x.io", note: "T", tester: true } });
  ok(/^BETA-/.test(x.j.code) && x.j.row.tester && x.j.row.state === "not used yet", "the owner makes a BETA- code");
  ok((await add("tok-t")).status === 403, "before the code is used: no QA notes");
  ok((await cc("tok-t2", { use: x.j.code })).status === 400, "another account cannot use it");
  const used = await cc("tok-t", { use: x.j.code.toLowerCase() });
  ok(used.status === 200 && used.j.tester && meta().keep === 1, "the tester uses it; the rest of the account is kept");
  let a = await acct("tok-t");
  ok(a.tier === "full" && a.qa === "tester" && !a.owner && a.staff === null && a.beta.tester && Math.abs(Date.parse(a.beta.runsOut) - Date.now() - 7 * D) < 60e3, "tester: Full, the QA button, 7 days to the first note");
  ok(grantsOf({ ...users.get("u-t") }, "").size === 0 && !isOwner(users.get("u-t"), OWNERS), "tester: no owner-only locked feature");
  set({ at: ago(6.9) });
  ok((await acct("tok-t")).qa === "tester", "6.9 days without a note: still on");
  down = true; let n0 = noteCount();
  ok((await add("tok-t")).status === 503 && noteCount() === n0, "if the account cannot be written the tester is told and nothing is saved");
  down = false;
  ok((await add("tok-t")).status === 200 && noteCount() === n0 + 1 && Date.now() - Date.parse(meta().osap_beta.qaAt) < 60e3, "a note is saved and starts the 7 days again");
  a = await acct("tok-t"); ok(a.beta.lastNote && Date.parse(a.beta.runsOut) - Date.now() > 6.9 * D, "tester: the new date is on the account answer");
  let row = (await cc("tok-owner")).j.codes[0];
  ok(row.state === "in use" && row.lastNote && row.runsOut, "the owner's list shows the last note and the end");
  const grant = structuredClone(meta().osap_beta), qa0 = meta().osap_beta.qaAt;
  ok((await call("tok-t", { cmd: "mine" })).status === 200 && (await add("tok-t", { text: "no" })).status === 400 && meta().osap_beta.qaAt === qa0, "reading notes or sending a refused one does not extend the code");
  set({ qaAt: ago(7.01) });
  a = await acct("tok-t"); row = (await cc("tok-owner")).j.codes[0]; n0 = noteCount();
  ok(a.tier === "full" && a.qa === null && a.beta === null && a.testerOver, "7 days without a note: the tester's Full and the QA button are gone, the plan the person pays for stays");
  ok(row.state === "expired", "the owner's list says expired");
  x = await add("tok-t"); ok(x.status === 403 && /has ended/.test(x.j.error) && noteCount() === n0, "a late note does not bring the code back");
  ok(!C2.betaActive({ osap_beta: { id: "a", tester: true, at: "junk" } }) && C2.testerEnded({ osap_beta: { id: "a", tester: true } }), "times that cannot be read count as ended");
  ok(C2.testerEnds({ at: ago(0), until: "2020-01-01T00:00:00Z" }) < Date.now(), "a sooner end date still ends it");
  meta().osap_beta = grant;
  await cc("tok-owner", { off: grant.id });
  ok((await acct("tok-t")).qa === null && (await cc("tok-owner")).j.codes[0].state === "off", "the owner can still turn it off at once");
  x = await cc("tok-owner", { make: { for: "t2@x.io" } }); await cc("tok-t2", { use: x.j.code }); users.get("u-t2").app_metadata.osap_beta.at = ago(60);
  a = await acct("tok-t2"); ok(/^OSAP-/.test(x.j.code) && a.tier === "full" && a.qa === null, "a Full only code is as before: no QA button, no 7-day end");
  users.delete("u-t"); users.delete("u-t2");
}

/* the team site's server-to-server feed */
const get = async (auth, q = "") => {
  const rr = await mod.default(new Request(BASE + "/api/osap-qa" + q, { method: "GET", headers: auth ? { authorization: auth } : {} }));
  return { status: rr.status, j: await rr.json() };
};
ok((await get("Bearer anything")).status === 503, "no QA_NOTES_TOKEN set: 503 for everyone (fails closed)");
env.QA_NOTES_TOKEN = "short";
ok((await get("Bearer short")).status === 503, "a short token counts as not set: 503");
env.QA_NOTES_TOKEN = "t".repeat(40);
ok((await get("Bearer wrong")).status === 401 && (await get(null)).status === 401, "a wrong or missing token: 401");
ok((await get("Bearer tok-owner")).status === 401, "a signed-in owner session is not the server token: 401");
r = await get("Bearer " + "t".repeat(40));
ok(r.status === 200 && r.j.notes.length === noteCount() && r.j.features.length === F.length, "the right token gets the checklist and every note (" + noteCount() + ")");
{
  const sid = withShot.id;
  const img = await mod.default(new Request(BASE + "/api/osap-qa?shot=" + sid, { method: "GET", headers: { authorization: "Bearer " + "t".repeat(40) } }));
  const bytes = Buffer.from(await img.arrayBuffer());
  ok(img.status === 200 && img.headers.get("content-type") === "image/jpeg" && img.headers.get("x-content-type-options") === "nosniff" && bytes.equals(JPG), "the team site fetches the screenshot with the token");
  ok((await get("Bearer wrong", "?shot=" + sid)).status === 401 && (await get(null, "?shot=" + sid)).status === 401, "no screenshot without the token (401)");
  ok((await get("Bearer " + "t".repeat(40), "?shot=../../a")).status === 400, "a screenshot id that is not a note id: 400");
  ok((await get("Bearer " + "t".repeat(40), "?shot=" + "0".repeat(16) + "-" + "a".repeat(12))).status === 404, "a note with no screenshot: 404");
}
r = await get("Bearer " + "t".repeat(40), "?since=" + encodeURIComponent(new Date(Date.now() + 60e3).toISOString()));
ok(r.status === 200 && r.j.notes.length === 0, "since leaves out older notes");
ok((await mod.default(new Request(BASE + "/api/osap-qa", { method: "PUT" }))).status === 405, "other methods: 405");

/* the owner's QA screenshot keeps the map and leaves out only what LOCKED_HIDE in assets/osap-tier.js names, so every locked
   script must draw only into the map panes listed there (a new locked layer in a shared pane would reach the picture) */
{
  const tier = fs.readFileSync(new URL("../assets/osap-tier.js", import.meta.url), "utf8");
  const listed = JSON.parse((/var LOCKED_PANES = (\[[^\]]*\]);/.exec(tier) || [])[1] || "[]");
  const LAYER = /\bL\.(marker|polyline|polygon|circle|circleMarker|rectangle|imageOverlay|svgOverlay|videoOverlay|geoJSON|geoJson|canvas|svg|tileLayer|gridLayer|popup|tooltip)\(/g;
  const bad = [], panes = new Set();
  for (const f of LOCKED_ASSETS.filter((a) => !/worker|lib\.js$/.test(a))) {
    const src = fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
    for (const m of src.matchAll(/createPane\("([A-Za-z0-9]+)"\)/g)) panes.add(m[1]);
    for (const m of src.matchAll(LAYER)) {
      if (m[1] === "popup" || m[1] === "tooltip") continue;   /* pop-ups and tooltips: their own panes are left out whole */
      let i = m.index + m[0].length, d = 1, q = null;
      for (; i < src.length && d; i++) { const c = src[i]; if (q) { if (c === "\\") i++; else if (c === q) q = null; } else if (c === '"' || c === "'" || c === "`") q = c; else if (c === "(") d++; else if (c === ")") d--; }
      const args = src.slice(m.index, i), pm = /\bpane\s*:\s*"([A-Za-z0-9]+)"/.exec(args);
      if (!pm || !listed.includes(pm[1])) bad.push(f + ":" + src.slice(0, m.index).split("\n").length);
    }
  }
  const drones = fs.readFileSync(new URL("../assets/osap-drones.js", import.meta.url), "utf8");
  ok(listed.length >= 10 && [...panes].every((p) => listed.includes(p)), "every map pane a locked script makes is left out of QA screenshots " + JSON.stringify([...panes].filter((p) => !listed.includes(p))));
  ok(bad.length === 0, "every layer a locked script draws goes into a listed locked pane " + JSON.stringify(bad));
  ok(/pane: orb \? "orbpane"/.test(drones) && /L\.circle\(a\.pat\.c, \{ pane: "orbpane"/.test(drones) && listed.includes("orbpane"), "orbit rings and tracks draw into the orbit pane the screenshot leaves out");
  ok(/class="obs osap-locked-orbit"/.test(drones) && /class="airlist airorb osap-locked-orbit"/.test(drones), "the orbit lines in an aircraft's pop-up and list are marked to be left out");
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  ok(/OSAP_TIER\.lockedPane\(src\.options\.pane\)/.test(html) && /box\.toggleAttribute\("data-osap-locked", !!lockedPop\)/.test(html), "a locked layer's pop-up moved into the Report panel marks it to be left out");
  ok(/rvRingAt\(\{ lat: ll\.lat, lon: ll\.lng \}, lockedPop\)/.test(html) && /pane: lockedRing \? "rvlockpane" : "rvpane"/.test(html) && listed.includes("rvlockpane"), "the ring round an owner-only item is drawn in a pane the screenshot leaves out");
  for (const sel of ["#ml-locked", "#ml-elint", "[data-rhb]", "[data-elb]", ".rhctl", ".elctl", "#ml-rfi", "#ml-gnss", "#ml-dark", "#ml-airdark", "#ml-quiet", "#radarcov", "#rc-onmap", "#td-quiet", "#satpl", ".leaflet-popup-pane", ".leaflet-tooltip-pane", ".osap-locked-orbit", "[data-osap-locked]"])
    ok(tier.includes('"' + sel + '"') || tier.includes(sel.replace(/^\./, "")), "QA screenshots leave out " + sel);
  for (const f of LOCKED) for (const a of f.assets || []) {
    const src = fs.existsSync(new URL("../" + a, import.meta.url)) ? fs.readFileSync(new URL("../" + a, import.meta.url), "utf8") : "";
    for (const m of src.matchAll(/OSAP_LEGEND\.set\("([a-z-]+)"/g)) ok(tier.includes('[data-lg="' + m[1] + '"]'), "QA screenshots leave out the " + m[1] + " legend line");
    for (const m of src.matchAll(/\.id = "(ml-[a-z]+|radarcov|rc-onmap)"/g)) ok(tier.includes('"#' + m[1] + '"'), "QA screenshots leave out #" + m[1]);
  }
}

console.log = log0;
srv.close();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
