// Check this pass on demand: the owner-only function (netlify/functions/osap-satpass.mjs) and the request rules
// (tools/satpass_req.mjs) that the job checks again, plus the merge-before-push of request results (tools/satpass_adsb.mjs).
//   node tests/satpass_api.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import fn, { useTest, stateOf } from "../netlify/functions/osap-satpass.mjs";
import { checkRequest, addResult, KEEP } from "../tools/satpass_req.mjs";
import { mergeReq } from "../tools/satpass_adsb.mjs";
let fails = 0;
function ok(c, m, x) { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; }

const OWNER = { id: "u-owner", app_metadata: { roles: ["owner"] } }, OTHER = { id: "u-other", app_metadata: { roles: ["full"] } };
const T = Date.parse("2026-11-25T06:58:40Z"), BB = [51.9, 26.0, 52.2, 26.3];
const good = { sensor: "landsat", items: [{ id: "LC08_L2SP_162042_20261125_02_T1", t: T, bb: [51.33, 24.92, 53.63, 27.04] }], bb: BB };
let who = OWNER, gh = [], ghAnswer = () => new Response(null, { status: 204 });
useTest({ who: async () => who, owners: "", token: "tok", gh: async (u, o) => { gh.push({ u, o }); return ghAnswer(u, o); } });
const req = (method, body, q = "") => new Request("https://osap.example/api/osap-satpass" + q, { method, headers: { authorization: "Bearer x" }, body: body ? JSON.stringify(body) : undefined });
const logs = []; const log0 = console.log; const quiet = async (f) => { console.log = (...a) => logs.push(a.join(" ")); try { return await f(); } finally { console.log = log0; } };

/* ---------- who may use it ---------- */
who = OTHER; ok((await quiet(() => fn(req("POST", good)))).status === 404 && gh.length === 0, "a signed-in non-owner gets Not found and starts nothing");
who = null; ok((await quiet(() => fn(req("GET", null, "?rid=0123456789ab")))).status === 404 && gh.length === 0, "signed out: Not found");
/* "all" (tools/locked.mjs grantedAll) opens it; a geoint grant (planes layer) does not */
who = { id: "u-geo", email: "g@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:geoint"] } }; gh = [];
ok((await quiet(() => fn(req("POST", good)))).status === 404 && gh.length === 0, "a geoint grant gets Not found and starts nothing");
who = { id: "u-all", email: "assistant@example.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["locked:all"] } }; gh = [];
const ra = await quiet(() => fn(req("POST", good)));
ok(ra.status === 202 && gh.length === 1, "an account with locked:all can start a check", ra.status);
ok(logs.some((l) => /locked\.granted_open/.test(l) && /u-all/.test(l) && !/assistant@/.test(l)), "and it is logged by account id, never by email");
gh = [];
who = OWNER;

/* ---------- starting a job ---------- */
const r1 = await quiet(() => fn(req("POST", good))), j1 = await r1.json();
ok(r1.status === 202 && /^[a-f0-9]{12}$/.test(j1.rid) && j1.state === "QUEUED", "the owner gets a job receipt at once", j1);
const d = gh[0] || { o: {} }, db = JSON.parse(d.o.body || "{}");
ok(/\/actions\/workflows\/satpass-request\.yml\/dispatches$/.test(d.u) && d.o.method === "POST" && db.ref === "main" && db.inputs.rid === j1.rid, "it starts satpass-request.yml on main with the receipt's id");
const sent = JSON.parse(db.inputs.req || "{}");
ok(sent.sensor === "landsat" && sent.day === "2026-11-25" && sent.items.length === 1 && sent.bb.join() === BB.join(), "the request sent is the checked one", sent);
ok(d.o.headers && d.o.headers.authorization === "Bearer tok", "GitHub is asked with the server's token");
for (const [bad, why, code] of [[{ ...good, sensor: "spot" }, "unknown satellite", 400], [{ ...good, bb: [0, 0, 10, 10] }, "area too large", 400], [{ ...good, items: [] }, "no scenes", 400],
  [{ ...good, items: [{ id: "x;rm -rf", t: T }] }, "a scene id with shell text", 400], [{ ...good, items: [{ id: "S2A_1", t: Date.now() }] }, "today (not published yet)", 409],
  [{ ...good, items: [{ id: "S2A_1", t: Date.parse("2022-06-01") }] }, "before adsb.lol history", 400], [{ ...good, items: [{ id: "S2A_1", t: T }, { id: "S2A_2", t: T + 864e5 }] }, "two days", 400]]) {
  gh = []; const r = await quiet(() => fn(req("POST", bad)));
  ok(r.status === code && gh.length === 0, "refused: " + why + " (" + code + ")");
}
useTest({ token: "" }); gh = [];
const r5 = await quiet(() => fn(req("POST", good)));
ok(r5.status === 503 && (await r5.json()).missing === "token" && gh.length === 0, "without OSAP_GH_DISPATCH_TOKEN it says what is missing (503)");
useTest({ token: "tok" });
ghAnswer = () => new Response("no", { status: 403 }); gh = [];
ok((await quiet(() => fn(req("POST", good)))).status === 502, "GitHub refusing the start is reported, not hidden (502)");

/* ---------- job state ---------- */
ghAnswer = () => Response.json({ workflow_runs: [{ display_title: "Check this pass aaaaaaaaaaaa", status: "completed", conclusion: "success" }, { display_title: "Check this pass 0123456789ab", status: "in_progress", created_at: "2026-12-16T13:20:00Z" }] });
const s1 = await (await quiet(() => fn(req("GET", null, "?rid=0123456789ab")))).json();
ok(s1.state === "RUNNING" && s1.created_at === "2026-12-16T13:20:00Z", "a running job reads RUNNING", s1);
const s2 = await (await quiet(() => fn(req("GET", null, "?rid=bbbbbbbbbbbb")))).json();
ok(s2.state === "QUEUED", "a job GitHub has not listed yet reads QUEUED");
ok((await quiet(() => fn(req("GET", null, "?rid=../x")))).status === 400, "a malformed id is refused");
ok(stateOf({ status: "completed", conclusion: "success" }) === "COMPLETE" && stateOf({ status: "completed", conclusion: "failure" }) === "FAILED" && stateOf({ status: "completed", conclusion: "cancelled" }) === "CANCELLED" && stateOf({ status: "queued" }) === "QUEUED", "GitHub states map to COMPLETE, FAILED, CANCELLED, QUEUED");
ok(!logs.some((l) => /LC08|51\.9|2026-11-25|0123456789ab/.test(l)), "logs carry the command and status only, never scenes, places, days or ids", logs.slice(0, 6));

/* ---------- the job checks again; results merge at push time ---------- */
let threw = ""; try { checkRequest({ ...good, sensor: "x" }); } catch (e) { threw = e.message; }
ok(/Unknown satellite/.test(threw), "the job's own check refuses a bad request");
let f = null; for (let i = 0; i < KEEP + 5; i++) f = addResult(f, "r" + String(i).padStart(11, "0"), checkRequest(good, Date.parse("2026-12-16")), i % 2 ? [{ id: "a", p: [] }] : null, "why " + i);
ok(f.passes.length === KEEP && f.passes[0].rid === "r" + String(KEEP + 4).padStart(11, "0") && f.passes[0].state === "failed" && f.passes[0].why === "why " + (KEEP + 4) && f.passes[1].state === "done" && Array.isArray(f.passes[1].ac), "results: newest first, the newest " + KEEP + " kept, a failed one says why");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "satpass-api-")), cur = path.join(tmp, "cur"), out = path.join(tmp, "out");
fs.mkdirSync(cur); fs.mkdirSync(out);
fs.writeFileSync(path.join(cur, "satpass-tw.json"), '{"area":"tw","old":1}'); fs.writeFileSync(path.join(cur, "satpass-req.json"), JSON.stringify(addResult(null, "000000000001", checkRequest(good, Date.parse("2026-12-16")), [], "")));
fs.writeFileSync(path.join(out, "satpass-tw.json"), '{"area":"tw","new":1}');
fs.writeFileSync(path.join(tmp, "one.json"), JSON.stringify({ rid: "000000000002", r: checkRequest(good, Date.parse("2026-12-16")), ac: [{ id: "b", p: [] }], why: "" }));
mergeReq(path.join(tmp, "one.json"), cur, out);
const mr = JSON.parse(fs.readFileSync(path.join(out, "satpass-req.json"), "utf8"));
ok(mr.passes.map((p) => p.rid).join() === "000000000002,000000000001", "a request result is added to the newest published list (another job's result kept)");
ok(JSON.parse(fs.readFileSync(path.join(out, "satpass-tw.json"), "utf8")).new === 1, "this run's own area file wins over the published one");
fs.rmSync(out, { recursive: true }); fs.mkdirSync(out); mergeReq("-", cur, out);
ok(JSON.parse(fs.readFileSync(path.join(out, "satpass-tw.json"), "utf8")).old === 1 && JSON.parse(fs.readFileSync(path.join(out, "satpass-req.json"), "utf8")).passes.length === 1, "a request run carries the published nightly files and results along");
fs.rmSync(tmp, { recursive: true, force: true });

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
