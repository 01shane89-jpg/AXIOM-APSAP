// Feature use counts (tools/usage.mjs, netlify/functions/osap-usage.mjs, the usage part of ceo-snapshot.mjs).
// Run from the repo root after `npm ci --prefix netlify`: node tests/usage.test.mjs. Identity and Blobs are fakes.
import { readFileSync } from "node:fs";
import { cleanKey, cleanBatch, bucketOf, addRecord, rollUp, LOCKED_KEY, MAX_KEYS, MAX_COUNT, MAX_DAY_KEYS, NAMES, TOOLS } from "../tools/usage.mjs";
import { LOCKED } from "../tools/locked.mjs";
import { answer } from "../netlify/functions/osap-usage.mjs";
import { snapshot } from "../netlify/functions/ceo-snapshot.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const now = Date.parse("2026-12-08T06:00:00Z"), DAY = 86400e3;

/* ---------- keys: allow-list, locked bucket ---------- */
ok(cleanKey("tool.route") === "tool.route", "a known tool is kept");
ok(cleanKey("tool.nope") === null, "an unknown tool is dropped");
ok(cleanKey("plans.dive") === "plans.dive" && cleanKey("plans.x") === null, "Plans items come from a fixed list");
ok(["use.story", "use.trail", "use.lockset"].every((k) => cleanKey(k) === k && NAMES[k]) && cleanKey("story.a1") === null && cleanKey("lockset.flood") === null, "stories, trails and locked data sets are three plain totals, never one key each");
ok(cleanKey("set.timeline") === "set.timeline", "a data set is kept");
ok(cleanKey("set.Timeline") === null && cleanKey("set.a b") === null && cleanKey("set." + "a".repeat(40)) === null, "odd or long ids are dropped");
ok(cleanKey("evil.x") === null && cleanKey("") === null && cleanKey("tool") === null, "unknown groups and bare words are dropped");
ok(LOCKED.every((f) => cleanKey("set." + f.id) === LOCKED_KEY && cleanKey("area." + f.id) === LOCKED_KEY), "every locked feature id counts only as the locked bucket");
ok(cleanKey("area.radarsite") === LOCKED_KEY && cleanKey("set.rfi-new") === LOCKED_KEY, "locked layers and their variants fold into the bucket");
ok(!Object.keys(NAMES).some((k) => k !== LOCKED_KEY && LOCKED.some((f) => k.endsWith("." + f.id))), "no locked feature is named for the CEO page");
const atak = readFileSync("assets/osap-atak.js", "utf8");
ok(TOOLS.every((t) => atak.includes('["' + t + '", ')), "every counted tool is a real toolbar button");

/* ---------- batches ---------- */
ok(cleanBatch(null) === null && cleanBatch({}) === null && cleanBatch({ c: [] }) === null, "a non-batch is refused");
let b = cleanBatch({ c: { "tool.route": [3, 0], "tool.nope": [5, 5], "set.rfi": [1, 0], "set.gnss": [0, 2], "plans.dive": [0, 1e9], "set.x": [0, 0] } });
ok(b["tool.route"][0] === 3 && !b["tool.nope"] && !b["set.x"], "known keys kept, unknown and empty dropped");
ok(b[LOCKED_KEY][0] === 1 && b[LOCKED_KEY][1] === 2 && !b["set.rfi"], "two locked keys add into one bucket");
ok(b["plans.dive"][1] === MAX_COUNT, "a count is capped");
const many = {}; for (let i = 0; i < 200; i++) many["set.s" + i] = [1, 0];
ok(Object.keys(cleanBatch({ c: many })).length === MAX_KEYS, "a batch holds at most " + MAX_KEYS + " keys");

/* ---------- plan bucket ---------- */
const deps = { isOwner: (u) => !!u.owner, planOf: (u) => u.plan, seatActive: (m) => !!m.seat };
ok(bucketOf(null, deps) === null, "signed out is not counted");
ok(bucketOf({ owner: true, plan: "full" }, deps) === null, "the owner is not counted");
ok(bucketOf({ plan: "mid", app_metadata: {} }, deps) === "mid" && bucketOf({ plan: "full", app_metadata: { seat: 1 } }, deps) === "team", "plan, and a team seat shows as Team");
ok(bucketOf({ plan: "weird", app_metadata: {} }, deps) === "free", "an unknown plan counts as Free");

/* ---------- fake Blobs store ---------- */
function mem() {
  const m = new Map();
  return { m, async get(k) { return m.has(k) ? JSON.parse(m.get(k)) : null; }, async setJSON(k, v) { m.set(k, JSON.stringify(v)); },
    async delete(k) { m.delete(k); }, async list({ prefix }) { return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; } };
}

/* ---------- the endpoint ---------- */
const store = mem(), env = { OSAP_OWNERS: "boss@x.test", OSAP_EARLY_ACCESS: "off" };
const users = {
  free: { email: "f@x.test", app_metadata: { roles: [] } },
  mid: { email: "m@x.test", app_metadata: { roles: ["mid"] } },
  team: { email: "t@x.test", app_metadata: { roles: [], osap_seat: { team: "team-1", until: new Date(now + 30 * DAY).toISOString() } } },
  owner: { email: "o@x.test", app_metadata: { roles: ["owner"] } },
};
let n = 0;
const call = (who, body, method = "POST", at = now) => answer(new Request("https://osap.test/api/osap-usage", { method, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  headers: who ? { authorization: "Bearer tok-" + who } : {} }), { whoami: async () => users[who] || null, store, get: (k) => env[k], now: at, rand: () => "r" + n++ });
ok((await call("free", { c: { "tool.route": [1, 0] } }, "GET")).status === 405, "GET is refused");
ok((await call(null, { c: { "tool.route": [1, 0] } })).status === 401, "signed out is refused and nothing is stored");
ok((await call("free", "x".repeat(9000))).status === 413, "an oversize batch is refused");
ok((await call("free", "{bad")).status === 400 && (await call("free", { c: { "evil.x": [1, 0] } })).status === 400, "a bad or empty batch is refused");
ok(store.m.size === 0, "nothing stored from refused calls");
ok((await call("owner", { c: { "tool.route": [9, 0] } })).status === 204 && store.m.size === 0, "the owner gets the same answer but is not counted");
ok((await call("free", { c: { "tool.route": [2, 0], "use.ask": [0, 1] } })).status === 204, "a Free batch is taken");
await call("mid", { c: { "tool.route": [1, 0], "set.ugf": [1, 0] } });
await call("team", { c: { "plans.dive": [0, 1] } });
await call("free", { c: { "tool.route": [1, 0] } }, "POST", now - DAY);   // yesterday
const keys = [...store.m.keys()], raw = [...store.m.values()].join(" ");
ok(keys.length === 4 && keys.every((k) => /^d\/2026-12-0[78]\/r\d+$/.test(k)), "one record a batch under its UTC day, random name, no time in it: " + keys.join(","));
ok(!/@|tok-|f@x|m@x|t@x|team-1/.test(raw), "no email, token or team id is stored");
ok(JSON.parse(store.m.get(keys[1])).t === "full" && JSON.parse(store.m.get(keys[2])).t === "team", "the plan is stored, and a team seat as Team");
ok(raw.includes(LOCKED_KEY) && !raw.includes("ugf"), "a locked feature is stored only as the bucket");

/* ---------- roll-up ---------- */
let r = await rollUp(store, now);
const today = r.days[r.days.length - 1], y = r.days.find((x) => x.d === "2026-12-07");
ok(today.d === "2026-12-08" && today.partial && today.f["tool.route"].free[0] === 2 && today.f["tool.route"].full[0] === 1, "today is added up live by plan");
ok(today.f["plans.dive"].team[1] === 1 && today.f["use.ask"].free[1] === 1, "uses counted apart from opens");
ok(y && y.f["tool.route"].free[0] === 1, "yesterday closed into its daily total");
ok(![...store.m.keys()].some((k) => k.startsWith("d/2026-12-07/")) && [...store.m.keys()].filter((k) => k.startsWith("d/2026-12-08/")).length === 3, "a closed day's records are deleted, today's kept");
r = await rollUp(store, now);
ok(r.days.find((x) => x.d === "2026-12-07").f["tool.route"].free[0] === 1, "running twice does not count a day twice");
// a run that saved "days" but stopped before deleting: the leftover record is deleted, not added again
await store.setJSON("d/2026-12-07/late", { t: "free", c: { "tool.route": [5, 0] } });
r = await rollUp(store, now);
ok(r.days.find((x) => x.d === "2026-12-07").f["tool.route"].free[0] === 1 && !store.m.has("d/2026-12-07/late"), "a leftover record of a closed day is deleted, not double counted");
const big = {}; for (let i = 0; i < MAX_DAY_KEYS + 20; i++) addRecord(big, { t: "free", c: { ["set.s" + i]: [1, 0] } });
ok(Object.keys(big).length === MAX_DAY_KEYS + 1 && big["other.more"].free[0] === 20, "a day keeps at most " + MAX_DAY_KEYS + " keys, the rest in Other");
ok(Object.keys(addRecord({}, { t: "boss", c: { "tool.route": [1, 0] } })).length === 0, "a record with an unknown plan is ignored");

/* ---------- in the CEO snapshot ---------- */
const noop = { get: () => "", fetchImpl: async () => new Response("", { status: 500 }), listUsers: async () => [], askStore: mem() };
let snap = await snapshot({ ...noop, usageStore: store, now });
ok(snap.usage.connected && snap.usage.days.length >= 2 && snap.usage.names["tool.route"] === "Route" && /No account/.test(snap.usage.basis), "the snapshot carries the daily counts, names and basis");
snap = await snapshot({ ...noop, now });
ok(snap.usage.connected === false && snap.usage.why, "no store: not connected, never zero");
snap = await snapshot({ ...noop, usageStore: { list: async () => { throw new Error("blobs down"); } }, now });
ok(snap.usage.connected === false && /blobs down/.test(snap.usage.why), "a store failure is reported, the rest of the snapshot still made");

/* ---------- the page script ---------- */
const js = readFileSync("assets/osap-usage.js", "utf8");
ok(!/localStorage|sessionStorage|document\.cookie|navigator\.userAgent/.test(js), "the page script keeps nothing on the device and reads no cookie or user agent");
ok(/credentials: "omit"/.test(js) && /owner\(\)/.test(js), "no cookies sent; the owner's page sends nothing");
ok(readFileSync("index.html", "utf8").includes('<script src="assets/osap-usage.js"></script>') && readFileSync("sw.js", "utf8").includes('"assets/osap-usage.js"'), "loaded by the page and cached by the service worker");
ok(/feature use counts/i.test(readFileSync("privacy.html", "utf8")), "the Privacy Policy says so");
ok(/how many news stories and claim trails are opened and how often a data set outside your plan is pressed, never which one/.test(readFileSync("privacy.html", "utf8")), "and names the story, trail and locked data set totals");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
