// "Named in this report" and every report naming an entity (owner 2026-12-21, "this is a full only feature"):
// the name matching rules (assets/osap-entity-lib.js), the catalogue (data/entities/catalogue.json), the hourly index
// (tools/entity_index_lib.mjs), the Full-plan gate (netlify/edge-functions/osap-data.js), and the analyst's decisions
// (tools/entity_decisions.mjs, netlify/functions/osap-entities.mjs). Run from the repo root: node tests/entity_reports.test.mjs
import fs from "node:fs";
import L from "../assets/osap-entity-lib.js";
import { build, whyNot, INPUTS, MAX_ROWS } from "../tools/entity_index_lib.mjs";
import { run, read, readLog, forget, accountKey, ownKey } from "../tools/entity_decisions.mjs";
import { tierOfPath, FEATURES, rulesForPage } from "../tools/tiers.mjs";
import { LOCKED, lockedData } from "../tools/locked.mjs";
import { seal, b64u, isSealed } from "../tools/seal_lib.mjs";
import { memoryStore } from "./codes_store.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const cat = JSON.parse(fs.readFileSync("data/entities/catalogue.json", "utf8")), M = L.compile(cat);
const names = (t, ccs = []) => M.find(t, ccs).map((h) => M.byId.get(h.id).name);

/* ---------- the catalogue ---------- */
ok(cat.entities.length > 2000 && new Set(cat.entities.map((e) => e.id)).size === cat.entities.length, `the list holds ${cat.entities.length} entities, each id once`);
ok(cat.entities.every((e) => /^ent:(wd:Q\d+|ds:[a-z0-9-]+)$/.test(e.id) && L.KINDS.some((k) => k[0] === e.kind) && /^https:\/\//.test(e.src) && e.read), "every entity has a kind, a source link and the day it was read");
ok(cat.entities.filter((e) => e.kind === "person").every((e) => e.office), "every person on the list holds a public office, and the list says which");
{ const own = new Map(); let two = [];
  for (const e of cat.entities) for (const n of [e.name, ...e.aliases].filter((n) => !(e.local || []).includes(n))) { const k = n.toLowerCase(); if (own.has(k) && own.get(k) !== e.id) two.push(n); own.set(k, e.id); }
  ok(!two.length, "no name points to two entities, unless each is read only in its own country's reports " + two.slice(0, 5).join(", ")); }

/* ---------- finding names ---------- */
const F = (t, want, ccs) => { const g = names(t, ccs).sort().join("|"); ok(g === [...want].sort().join("|"), `"${t.slice(0, 64)}" names ${want.join(", ") || "nobody"}` + (g === [...want].sort().join("|") ? "" : "; got " + g)); };
F("IRGC says it seized a tanker in the Strait of Hormuz", ["Islamic Revolutionary Guard Corps", "Strait of Hormuz"]);
F("Iran's Revolutionary Guard warns Israel", ["Iran", "Islamic Revolutionary Guard Corps", "Israel"]);
F("Patrols grow in the South China Sea", ["South China Sea"]);
F("HEZBOLLAH FIRES ROCKETS", ["Hezbollah"]);
F("ООН: Украина получит помощь", ["United Nations", "Ukraine"]);
F("البنك الدولي يدعم المغرب", ["World Bank", "Morocco"]);
F("The guard at the gate felt nice", []);
F("Michael Jordan returns to the court", [], ["us"]);
F("Jordan opens the border", ["Jordan"], ["jo"]);
F("Congress must act", ["United States Congress"], ["us"]);
F("Congress wins in Kerala", ["Kerala"].filter((n) => names("Kerala").includes(n)), ["in"]);
F("Arkansas Supreme Court suspends its chief justice", names("Arkansas"), ["us"]);
F("Dan 35 años de cárcel en EU a un hombre", [], ["mx"]);
F("La EU aprueba el pacto", ["European Union"], ["es2"]);
F("Actress Marlyne Barrett dies; Sturm Graz win; Type 2 diabetes; George and Jill marry", []);
F("PM Modi meets Rubio on Friday", ["Narendra Modi", "Marco Rubio"]);
F("Karina Milei speaks at the rally", []);
F("Javier Milei speaks at the rally", ["Javier Milei"]);
F("Mahama Ayariga urges assemblies to hire", []);
F("Rally for Mahama. Ayariga stays away", ["John Mahama"]);
F("PM Albanese defends the trip", ["Anthony Albanese"], ["au"]);
F("Francesca Albanese speaks at the rally", [], ["au"]);
F("Albanese speaks at the rally", [], ["it"]);
F("Local baker Jane Exampleperson wins a prize", []);

/* ---------- suggestions: proposals, and never a possibly private person ---------- */
const S = (t) => L.suggest(t, M.find(t, []));
{
  const a = S("Talks were held at the Ministry of Marine Works on Tuesday. The MV Sea Example ran aground, and Governor Nadia Exampleson visited.");
  ok(a.names.some((n) => n.kind === "org" && /Ministry of Marine Works/.test(n.name)), "an organization word makes a name a suggestion");
  ok(a.names.some((n) => n.kind === "ship" && n.name === "MV Sea Example"), "a ship's prefix makes a name a suggestion");
  ok(a.names.some((n) => n.kind === "person" && n.name === "Nadia Exampleson" && /Governor/.test(n.why)), "a public office before it makes a name a suggestion, and says why");
  const p = S("Neighbors said Jane Exampleperson was asleep when the fire began, and that Tom Sampleman called for help.");
  ok(!p.names.length && p.left === 2, "a name with nothing to say what it is may be a private person: counted, not listed (" + p.left + ")");
  ok(!S("They fear that Iran's Revolutionary Guard and the European Commission will not talk").names.length, "names joined by and, or by 's, are not suggested as one more name");
  ok(!S("Iran and NATO talk").names.length, "a name the list holds is not suggested again");
}

/* ---------- the index ---------- */
const R = (cc, d, t, link, flags = "", o = "") => [cc, d, t, o, "Outlet", link, "", flags];
{
  const rows = [R("ir", "2026-12-20T10:00", "Iran holds a drill", "https://a.test/1"), R("il", "2026-12-21T10:00", "Israel and Iran trade threats", "https://a.test/2", "gst"),
    R("il", "2026-12-21T10:00", "Israel and Iran trade threats", "https://a.test/2"), R("us", "2026-12-21T11:00", "Iran in a non-commercial outlet", "https://a.test/3", "n"),
    R("zz", "2026-12-21T12:00", "Iran named in a hidden area", "https://a.test/4"), R("us,zz", "2026-12-21T12:30", "Iran, shared with a hidden area", "https://a.test/5"),
    R("us", "2026-12-21", "Iran with a bad link", "javascript:alert(1)"), R("us", "2026-12-21T13:00", "Nothing to see", "https://a.test/6")];
  const o = build(cat, rows, { hidden: ["zz"], built: "2026-12-21T14:00:00Z" }), id = cat.entities.find((e) => e.name === "Iran").id, e = o.shards[L.shard(id)].entities[id];
  ok(o.index.n[id] === 3 && e.n === 3, "each report counts once, and the count and the reports come from the same rule");
  ok(e.rows.map((r) => r[4].slice(-1)).join("") === "521", "newest first");
  ok(!JSON.stringify(o).includes("a.test/3"), "a non-commercial source's report is not in it");
  ok(!JSON.stringify(o).includes("a.test/4") && !JSON.stringify(e.ccs).includes("zz"), "a hidden area's report is not in it, and a shared one does not name the area");
  ok(!JSON.stringify(o).includes("javascript:"), "a link that is not a web address is not in it");
  ok(e.days["2026-12-21"] === 2 && e.ccs.il === 1 && e.rows[1][5] === "g", "with its days, countries and the state media flag");
  const many = build(cat, Array.from({ length: 1000 }, (_, i) => R("ir", "2026-12-" + String(1 + (i % 21)).padStart(2, "0") + "T10:00", "Iran " + i, "https://a.test/m" + i)));
  const m = many.shards[L.shard(id)].entities[id];
  ok(m.n === 1000 && m.rows.length === MAX_ROWS && m.rows.every((r) => r[1] >= "2026-12-18"), "the count is of every report even when only the newest are listed");
  ok(JSON.stringify(build(cat, rows, { built: "x" })) === JSON.stringify(build(cat, rows, { built: "x" })), "building it again gives the same index");
  // silent zero: a job that found nothing must fail, not publish an empty index
  ok(/only 6 reports read|reports read/.test(whyNot(build(cat, rows), cat) || ""), "a build that read almost nothing is not published");
  const big = { read: 1e6, named: 3e5, index: { n: Object.fromEntries(cat.entities.slice(0, 900).map((x) => [x.id, 1])) } };
  ok(whyNot(big, cat) === null, "a normal build is published, with the planted headline read");
  ok(/planted/.test(whyNot(big, { entities: [] }) || ""), "a build that cannot find the planted names is not published");
  ok(/name an entity/.test(whyNot({ ...big, named: 10 }, cat) || "") && /entities named/.test(whyNot({ ...big, index: { n: {} } }, cat) || ""), "nor one that names too little");
}

/* ---------- locked features: nothing from a locked source is an input, so none can show for anyone ---------- */
{
  ok(INPUTS.every((p) => !lockedData(p) && !lockedData(p + "/x.js")), "no input of the index is owner-only data");
  const code = ["tools/entity_index_lib.mjs", "tools/refresh_entities.mjs", "assets/osap-entities.js", "assets/osap-entity-lib.js"].map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const bad = LOCKED.flatMap((f) => [...(f.assets || []), ...(f.files || [])]).filter((x) => typeof x === "string" && x.length > 6 && code.includes(x));
  ok(!bad.length && !/\/locked\/|live-ais|live-air|live-quiet|live-drones|openFiles|OSAP_OWNER_KEY/.test(code), "the job and the page read no locked branch, file or key " + bad.join(", "));
  const wf = fs.readFileSync(".github/workflows/refresh-entities.yml", "utf8");
  ok(!/OSAP_OWNER_KEY|--open/.test(wf) && /seal_owner\.mjs \/tmp\/entities\n/.test(wf) && /seal_owner\.mjs --check/.test(wf), "the job holds no key, seals what it writes and checks that it did before pushing");
}

/* ---------- Full plan only, on the server ---------- */
ok(FEATURES.entities === "full" && rulesForPage().features.entities === "full" && tierOfPath("data/entities/catalogue.json") === "full" && tierOfPath("data/live/entities/_index.json") === "full", "the feature and its files are Full");
{
  const { subtle } = globalThis.crypto, kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const pub = b64u(new Uint8Array(await subtle.exportKey("spki", kp.publicKey))), priv = b64u(new Uint8Array(await subtle.exportKey("pkcs8", kp.privateKey)));
  const sealed = await seal(Buffer.from('{"n":{"x":1}}'), [pub], "_index.json"), roles = { free: [], mid: ["mid"], full: ["full"], early: [] }, asked = [];
  const env = { OSAP_OWNER_KEY: priv, OSAP_OWNERS: "", OSAP_EARLY_ACCESS: "off" }; globalThis.Netlify = { env: { get: (k) => env[k] } };
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o = {}) => {
    u = String(u); asked.push(u);
    if (u.includes("/.netlify/identity/user")) { const t = String((o.headers || {}).authorization).replace("Bearer ", ""); return roles[t] ? Response.json({ id: t, email: t + "@x.test", app_metadata: { roles: roles[t] } }) : new Response("{}", { status: 401 }); }
    if (u.endsWith("/live-entities/_index.json")) return new Response(sealed);
    if (u.endsWith("/live-entities/00.json")) return new Response("{\"plain\":1}");
    return new Response("nf", { status: 404 });
  };
  const gate = (await import("../netlify/edge-functions/osap-data.js")).default;
  const ask = (p, t) => gate(new Request("https://osap.test" + p, { headers: t ? { cookie: "nf_jwt=" + t } : {} }));
  for (const [who, st] of [[null, 401], ["forged", 401], ["free", 402], ["mid", 402]]) for (const p of ["/data/live/entities/_index.json", "/data/entities/catalogue.json"]) {
    asked.length = 0; const r = await ask(p, who); ok(r.status === st && !asked.some((u) => /live-entities|catalogue/.test(u)), `${who || "signed out"}: ${p.slice(5)} is refused with ${st}, and never read`);
  }
  const r = await ask("/data/live/entities/_index.json", "full"); ok(r.status === 200 && (await r.text()) === '{"n":{"x":1}}' && /no-store/.test(r.headers.get("cache-control")), "Full: the index arrives, opened");
  ok(isSealed(sealed) && !sealed.includes('"n":'), "on the public branch it is unreadable");
  ok((await ask("/data/live/entities/00.json", "full")).status === 500, "a file on the branch that is not sealed is not served");
  ok((await ask("/data/live/entities/3f.json", "full")).status === 404, "an index not built yet is a 404");
  ok((await ask("/data/live/entities/..%2f..%2fx.json", "full")).status === 400, "a path that climbs out is refused");

  /* the decisions function */
  const fn = await import("../netlify/functions/osap-entities.mjs"), store = memoryStore(); let who = null;
  fn.useStore(() => store); fn.useWho(async () => who); const logs = [], log = console.log; 
  const call = async (body, q = "") => { console.log = (...a) => logs.push(a.join(" ")); try { const x = await fn.default(new Request("https://osap.test/api/osap-entities" + q, body ? { method: "POST", body: JSON.stringify(body) } : {})); return { s: x.status, j: await x.json() }; } finally { console.log = log; } };
  const U = (id, ...rs) => ({ id, email: id + "@x.test", app_metadata: { roles: rs } });
  const conf = { cmd: "confirm", op: "op-00000001", target: { kind: "org", name: "Ministry of Marine Works" } };
  who = null; ok((await call(conf)).s === 401, "decisions: signed out is 401");
  who = U("a", "mid"); ok((await call(conf)).s === 402 && (await call(null)).s === 402 && store.m.size === 0, "decisions: Mid is refused, to read and to write, and nothing is saved");
  who = U("a", "full"); let c = await call(conf); ok(c.s === 200 && c.j.items[0].status === "confirmed", "decisions: Full can confirm a suggested name");
  who = U("b", "full"); c = await call({ ...conf, uid: "a", account: "a", op: "op-00000002", cmd: "revert" }); ok(c.s === 409, "decisions: another account cannot touch it, even naming the first account");
  c = await call(null); ok(c.s === 200 && !c.j.items.length && !(await call(null, "?log=1")).j.log.length, "decisions: nor see it or its record");
  who = U("a", "full"); ok((await call(null, "?log=1")).j.log.length === 1, "decisions: its own account reads the record");
  ok(!logs.some((l) => /Marine|@x|\ba\b/.test(l)), "decisions: no name or account in the logs");
  globalThis.fetch = real;
}

/* ---------- the decisions themselves ---------- */
{
  const st = memoryStore(), iran = "ent:wd:Q794", T0 = Date.parse("2026-12-21T00:00:00Z"); let n = 0;
  const go = (cmd, target, more = {}) => run(st, "u1", { cmd, op: more.op || "op-test-" + String(++n).padStart(4, "0"), target, ...more }, T0);
  const no = async (p, status, m) => { try { await p; ok(false, m); } catch (e) { ok(e.status === status, m + (e.status === status ? "" : ": " + e.message)); } };
  const A = { kind: "armed", name: "Guard Navy Command" }, B = { kind: "armed", name: "Revolutionary Navy" };
  await go("confirm", A, { op: "op-same-001" });
  const again = await go("confirm", A, { op: "op-same-001" });
  ok(again.repeat && (await readLog(st, "u1")).length === 1, "the same command sent twice makes one decision");
  await no(go("merge", A, { into: { id: iran, name: "Iran" } }), 400, "a merge needs a reason");
  const m = await go("merge", A, { into: { id: iran, name: "Iran", kind: "place" }, reason: "Same body in the text" });
  const d = m.decision;
  ok(d.actor === "u1" && d.authority && d.target === ownKey("armed", A.name) && d.reason === "Same body in the text" && d.before.status === "confirmed" && d.before.version === 1 && d.after.status === "merged" && d.after.version === 2 && d.at === "2026-12-21T00:00:00.000Z", "a decision record has the actor, authority, target, reason, versions before and after, and time");
  await no(go("merge", B, { into: A, reason: "x" }), 409, "nothing merges into a name that is itself merged");
  await no(go("merge", { id: iran, name: "Iran" }, { into: B, reason: "x" }), 409, "a name others are merged into cannot be merged away");
  await no(go("merge", B, { into: B, reason: "x" }), 400, "a name cannot be merged into itself");
  await no(go("confirm", { id: iran }), 400, "OSAP's own list is not changed from here");
  await no(go("approve", A), 400, "an unknown command is refused");
  await no(go("confirm", { kind: "org", name: "x" }), 400, "a one-letter name is refused");
  await no(go("revert", B), 409, "nothing to take back is said");
  await go("revert", A); ok((await read(st, "u1")).items[0].status === "none" && (await readLog(st, "u1")).length === 3, "taking a merge back undoes it and keeps every record");
  await go("reject", B); ok((await read(st, "u1")).items.some((x) => x.status === "rejected"), "a name can be marked as not an entity");
  // two tabs at once: neither is lost
  await Promise.all([go("confirm", { kind: "org", name: "Tab One Agency" }), go("confirm", { kind: "org", name: "Tab Two Agency" })]);
  ok((await read(st, "u1")).items.filter((x) => /Tab/.test(x.name)).length === 2 && (await readLog(st, "u1")).length === 6, "two tabs saving at once lose nothing");
  await run(st, "u2", { cmd: "confirm", op: "op-other-01", target: A }, T0);
  await forget(st, "u1"); ok(!st.m.has(await accountKey("u1")) && (await read(st, "u2")).items.length === 1, "deleting an account deletes its decisions and no one else's");
  ok(![...st.m.keys()].join().includes("u2"), "the store's keys do not show account ids");
}
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
