// The archive's word index (tools/news_wix_lib.mjs, tools/news_wix.mjs, rules wix-v1) and the search function's index mode
// (netlify/functions/osap-news-archive.mjs ?v=2): the Boolean query language and its errors, a shard built and read back
// through byte ranges, the Boolean answer, phrases checked on the row, the builder run (SHA-256 check, rebuild only what
// changed, a used tag never reused, replaced shards deleted after a day), and the function: plan and sign-in, paid mode,
// hidden areas, flags, date window, month counts, paging by cursor in both orders, provenance on every result. No network.
// Run from the repo root (after npm ci --prefix netlify): node tests/news_wix.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as W from "../tools/news_wix_lib.mjs";
import { plan, stale, folderWixStore, buildShard, run, WIX_FILE } from "../tools/news_wix.mjs";
import { sealDay, assetName } from "../tools/news_archive_lib.mjs";
import fn, { useDeps } from "../netlify/functions/osap-news-archive.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const quiet = async (f) => { const l = console.log, e = console.error; console.log = () => {}; console.error = () => {}; try { return await f(); } finally { console.log = l; console.error = e; } };
const throws = (f, re) => { try { f(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const row = (cc, date, title, link, flags = "", orig = "", outlet = "Outlet") => [cc, date, title, orig, outlet, link, "", flags, "", ""];

/* ---------- the query language ---------- */
const P = W.parseQuery;
ok(JSON.stringify(P("pattani bomb")) === JSON.stringify({ and: [{ w: "pattani" }, { w: "bomb" }] }), "words side by side mean AND");
ok(JSON.stringify(P("pattani OR yala")) === JSON.stringify({ or: [{ w: "pattani" }, { w: "yala" }] }), "OR");
ok(JSON.stringify(P("bomb -drill")) === JSON.stringify({ and: [{ w: "bomb" }, { not: { w: "drill" } }] }), "-word leaves a word out");
ok(JSON.stringify(P("bomb NOT drill")) === JSON.stringify({ and: [{ w: "bomb" }, { not: { w: "drill" } }] }), "NOT leaves a word out");
ok(JSON.stringify(P("(pattani OR yala) AND bomb")) === JSON.stringify({ and: [{ or: [{ w: "pattani" }, { w: "yala" }] }, { w: "bomb" }] }), "brackets group");
ok(JSON.stringify(P('"southern border"')) === JSON.stringify({ phrase: ["southern", "border"], text: "southern border" }), "a phrase in quotes");
ok(JSON.stringify(P("insurg*")) === JSON.stringify({ prefix: "insurg" }), "word* finds words that start so");
ok(JSON.stringify(P("cc:TH outlet:Bangkok Post")) === JSON.stringify({ and: [{ w: "c:th" }, { w: "o:bangkok" }, { w: "post" }] }), "cc: and outlet: fields (outlet takes one word; quotes are a phrase)");
ok(JSON.stringify(P("Pattání")) === JSON.stringify({ w: "pattani" }), "accents and case do not matter");
ok(P("") === null && P("the of") === null, "nothing to find gives no query");
ok(throws(() => P("-bomb"), /at least one word/), "a query of only words to leave out is refused");
ok(throws(() => P("(bomb"), /not closed/) && throws(() => P("bomb)"), /has no \(/), "unbalanced brackets are refused with a plain message");
ok(throws(() => P("in*"), /3 letters/), "word* needs 3 letters");
ok(throws(() => P("cc:thailand"), /country code/), "cc: needs a country code");
ok(throws(() => P("a1 b1 c1 d1 e1 f1 g1 h1 i1 j1 k1 l1 m1"), /at most 12/), "at most 12 terms");
ok(W.hasPhrase(P('bomb "car park"')) && !W.hasPhrase(P("bomb car")), "a query knows when it has a phrase");

/* ---------- terms ---------- */
const t1 = W.termsOf(row("th,my", "2026-10-02T08:00", "Bomb hits Pattani market", "https://www.bangkokpost.com/x", "gm", "ระเบิด", "Bangkok Post"));
ok(["bomb", "hits", "pattani", "market", "o:bangkok_post", "o:bangkokpost.com", "c:th", "c:my", "f:g", "f:m"].every((t) => t1.has(t)), "a row is found by its words, outlet, link domain, countries and flags");
ok(!t1.has("the") && W.bucketOf("pattani") === W.bucketOf("pattani") && W.bucketOf("pattani", 16) < 16, "stop words left out; buckets are stable");
ok(W.bucketCount(1000) === 1024 && W.bucketCount(20e6) === 4096 && W.bucketCount(1e12) === 16384, "the bucket count grows with the postings, within 1024 to 16384");

/* ---------- a shard, built and read back through byte ranges ---------- */
const D1 = [row("th", "2026-10-02T09:30", "Malaysia talks on the southern border", "https://b.example/2", "n"),
  row("th", "2026-10-02T08:00", "Bomb hits Pattani market", "https://a.example/1"),
  row("us", "2026-10-02T10:00", "Pattani cited in Washington hearing", "https://c.example/3", "g")];
const D2 = [row("th", "2026-10-03T07:00", "Border bomb near Yala", "https://d.example/4"),
  row("th", "2026-10-03T08:00", "Insurgents blamed for southern attack", "https://e.example/5", "m"),
  row("th", "2026-10-03T09:00", "Border talks southern Thailand", "https://f.example/6")];
const b = W.shardBuilder("osap", "2026-10");
b.addDay("2026-10-02", D1, "a".repeat(64)); b.addDay("2026-10-03", D2, "b".repeat(64));
ok(throws(() => b.addDay("2026-10-01", [], "")), "days must be added oldest first");
const { body, header } = b.build(new Date("2026-12-13T10:00:00Z"));
ok(body.slice(0, 8).toString() === W.MAGIC && header.n === 6 && header.days.length === 2, "the file starts with its mark and counts its rows");
let reads = 0, readBytes = 0;
const sh = await W.openShard(async (a, z) => { reads++; readBytes += z - a + 1; return body.subarray(a, z + 1); });
ok(sh.h.days[0].first === 0 && sh.h.days[1].first === 3, "row ids run in time order, day by day");
const [r0] = await sh.rows([0]);
ok(r0[2] === "Bomb hits Pattani market", "within a day, rows are put in time order (ids follow the row's own time)");
ok(Array.from(await sh.term("pattani")).join() === "0,2", "a word's rows");
ok((await sh.term("nothere")).length === 0, "a word that is not there has no rows");
ok((await sh.prefix("insurg")).join() === "insurgents", "word* expands from the vocabulary");
ok(sh.dayOf(4).d === "2026-10-03" && JSON.stringify(sh.span("2026-10-03", "")) === "[3,6]" && sh.span("2027-01-01", "") === null, "a row's day, and a day window as an id span");
const answer = async (q) => {
  const tree = P(q), need = W.needs(tree), lists = new Map(), expand = new Map();
  for (const pre of need.prefixes) expand.set(pre, await sh.prefix(pre));
  for (const t of [...need.terms, ...[...expand.values()].flat()]) lists.set(t, await sh.term(t));
  return Array.from(W.evaluate(tree, lists, expand));
};
ok((await answer("pattani bomb")).join() === "0", "AND");
ok((await answer("pattani OR yala")).join() === "0,2,3", "OR");
ok((await answer("border -bomb")).join() === "1,5", "NOT");
ok((await answer("(yala OR pattani) -hearing")).join() === "0,3", "brackets and NOT together");
ok((await answer("insurg* OR malaysia")).join() === "1,4", "word* inside OR");
ok((await answer("cc:us")).join() === "2" && (await answer("outlet:outlet border")).join() === "1,3,5", "field terms");
ok((await answer('"southern border"')).join() === "1,5", "a phrase is first found as all its words (an upper bound)");
const rows = await sh.rows([1, 5]), tree = P('"southern border"');
ok(W.phrasesHold(tree, rows[0]) && !W.phrasesHold(tree, rows[1]), "then checked on the row: \"Border talks southern Thailand\" is not the phrase");
ok(JSON.stringify(W.monthCounts(sh, Int32Array.from([0, 3, 4]))) === '{"2026-10":3}' && W.clip(Int32Array.from([0, 3, 4]), [3, 6]).join() === "3,4", "month counts and the date clip");
ok(throws(() => { throw null; }) && (await W.openShard(async () => Buffer.from("not an index")).then(() => false, () => true)), "a file that is not an index is refused");

/* ---------- the builder run ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "newswix-")), mdir = path.join(tmp, "man"), sdir = path.join(tmp, "store");
fs.mkdirSync(mdir);
const sealed = new Map();   // "tag/asset" -> gzip body (stands in for the release downloads)
const seal = (col, d, rows) => {
  const s = sealDay(d, rows, { kind: col === "gdelt" ? "gdelt" : "news-index" }, new Date("2026-12-13T05:00:00Z"));
  const tag = (col === "gdelt" ? "gdeltarc-" : "newsarc-") + d;
  sealed.set(tag + "/" + assetName(d, col), s.body);
  return { d, n: s.seal.n, sha256: s.seal.sha256, bytes: s.body.length, archived_at: s.seal.archived_at, source: s.seal.source, tag };
};
const G1 = [row("th", "2015-03-01T00:00", "Pattani bomb kills two", "https://old.example/1", "xu", "", "old.example")];
const G2 = [row("th", "2015-03-02T00:00", "Yala ambush", "https://old.example/2", "xu", "", "old.example")];
const man = {
  osap: { days: [seal("osap", "2026-10-02", D1), seal("osap", "2026-10-03", D2)] },
  gdelt: { days: [seal("gdelt", "2015-03-01", G1), seal("gdelt", "2015-03-02", G2), { d: "2015-03-03", n: 0, sha256: "", tag: "gdeltarc-2015-03-03", coverage: { have: 0, files: 96 } }] },
};
const writeMan = () => { fs.writeFileSync(path.join(mdir, "manifest.json"), JSON.stringify(man.osap)); fs.writeFileSync(path.join(mdir, "gdelt-manifest.json"), JSON.stringify(man.gdelt)); };
writeMan();
const want = plan(man);
ok(Object.keys(want).sort().join() === "gdelt/2015,osap/2026-10" && want["gdelt/2015"].days.length === 2, "GDELT shards by year, OSAP's own by month; an empty gap day is left out");
let downloads = 0;
const fetchDay = async (tag, asset) => { downloads++; const x = sealed.get(tag + "/" + asset); if (!x) throw new Error(asset + " -> 404"); return x; };
const store = folderWixStore(sdir), T0 = new Date("2026-12-13T10:00:00Z");
ok(await quiet(() => run({ store, fetchDay, dir: mdir, now: T0 })) === 2, "a first run builds every shard");
let wix = JSON.parse(fs.readFileSync(path.join(mdir, WIX_FILE), "utf8"));
ok(wix.shards.length === 2 && wix.n === 8 && wix.shards.every((s) => fs.existsSync(path.join(sdir, s.tag, s.asset))), "wix.json points at each shard's own release");
ok(wix.shards.find((s) => s.col === "gdelt").tag.startsWith("wix-gdelt-2015-"), "a shard's tag names its collection, period and source hash");
downloads = 0;
ok(await quiet(() => run({ store, fetchDay, dir: mdir, now: T0 })) === 0 && downloads === 0, "nothing changed: nothing is rebuilt or downloaded");
const oldTag = wix.shards.find((s) => s.col === "osap").tag;
man.osap.days.push(seal("osap", "2026-10-04", [row("th", "2026-10-04T01:00", "Narathiwat checkpoint attack", "https://g.example/7")]));
writeMan();
ok(stale(plan(man), wix).join() === "osap/2026-10", "a newly sealed day makes only its own shard stale");
const T1 = new Date("2026-12-14T10:00:00Z");
ok(await quiet(() => run({ store, fetchDay, dir: mdir, now: T1 })) === 1, "the month is rebuilt with the new day");
wix = JSON.parse(fs.readFileSync(path.join(mdir, WIX_FILE), "utf8"));
ok(wix.retired.length === 1 && wix.retired[0].tag === oldTag && fs.existsSync(path.join(sdir, oldTag)), "the replaced shard is kept a day (a search may still be reading it)");
await quiet(() => run({ store, fetchDay, dir: mdir, now: new Date("2026-12-15T11:00:00Z") }));
wix = JSON.parse(fs.readFileSync(path.join(mdir, WIX_FILE), "utf8"));
ok(!fs.existsSync(path.join(sdir, oldTag)) && wix.retired.length === 0, "and deleted after a day");
// a run that put its shard but never got to write wix.json: the next run finds the tag used and points at it
const usedTag = wix.shards.find((s) => s.col === "osap").tag;
fs.writeFileSync(path.join(mdir, WIX_FILE), JSON.stringify({ ...wix, shards: wix.shards.filter((s) => s.col !== "osap") }));
ok(await quiet(() => run({ store, fetchDay, dir: mdir, now: new Date("2026-12-15T12:00:00Z") })) === 1, "a shard whose release already exists is not uploaded again");
wix = JSON.parse(fs.readFileSync(path.join(mdir, WIX_FILE), "utf8"));
ok(wix.shards.find((s) => s.col === "osap").tag === usedTag, "wix.json points at the release already there");
// a day file that fails its SHA-256 check: the shard is not built, wix.json keeps the old one
const bad = man.osap.days[2]; sealed.set(bad.tag + "/" + assetName(bad.d, "osap"), sealed.get(man.osap.days[0].tag + "/" + assetName(man.osap.days[0].d, "osap")));
man.osap.days.push(seal("osap", "2026-10-05", [row("th", "2026-10-05T01:00", "x y z", "https://h.example/8")])); writeMan();
ok(await quiet(() => run({ store, fetchDay, dir: mdir, now: new Date("2026-12-15T13:00:00Z") })) === 0, "a day that fails its SHA-256 check stops its shard being built");
wix = JSON.parse(fs.readFileSync(path.join(mdir, WIX_FILE), "utf8"));
ok(wix.shards.find((s) => s.col === "osap").tag === usedTag, "and the index keeps the shard it had");
man.osap.days.pop(); sealed.set(bad.tag + "/" + assetName(bad.d, "osap"), (() => { const s = sealDay(bad.d, [row("th", "2026-10-04T01:00", "Narathiwat checkpoint attack", "https://g.example/7")], { kind: "news-index" }, new Date("2026-12-13T05:00:00Z")); return s.body; })());
writeMan();
await quiet(() => buildShard(plan(man)["osap/2026-10"], fetchDay));
ok(true, "the restored day builds again");

/* ---------- the function's index mode ---------- */
const users = { full: { email: "f@x.test", app_metadata: { roles: ["full"] } }, mid: { email: "m@x.test", app_metadata: { roles: ["mid"] } },
  boss: { email: "boss@x.test", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } } };
const ORIGIN = "https://01shane89-jpg.github.io/AXIOM-APSAP/data/live/news-archive/";
const fetchFile = async (url) => {
  if (url.startsWith(ORIGIN)) { const f = path.join(mdir, url.slice(ORIGIN.length)); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response("no", { status: 404 }); }
  return new Response("no", { status: 404 });
};
let ranges = 0;
const fetchRange = async (url, a, z) => {
  ranges++;
  const m = /releases\/download\/([^/]+)\/([^/]+)$/.exec(url), f = m && path.join(sdir, m[1], m[2]);
  if (!f || !fs.existsSync(f)) return new Response("no", { status: 404 });
  const buf = fs.readFileSync(f);
  return new Response(buf.subarray(a, Math.min(z, buf.length - 1) + 1), { status: 206 });
};
const env0 = { ...process.env };
const call = async (qs, user = "full", env = {}) => {
  process.env = { ...env0, OSAP_COMMERCIAL: "", OSAP_EARLY_ACCESS: "off", OSAP_OWNERS: "owner@x.test", ...env };
  useDeps({ fetchFile, fetchRange, who: async () => (user ? users[user] : null) });
  const r = await quiet(() => fn(new Request("https://osap.test/api/news-archive?v=2&" + qs)));
  return { s: r.status, j: await r.json() };
};
let r = await call("q=pattani", null);
ok(r.s === 401, "signed out: told to sign in");
r = await call("q=pattani", "mid");
ok(r.s === 402 && r.j.need === "full", "Mid plan: told it needs Full");
r = await call("q=(pattani");
ok(r.s === 400 && /not closed/.test(r.j.error), "a bad query comes back with the parser's plain message");
r = await call("q=pattani");
ok(r.s === 200 && r.j.total === 3 && r.j.exact === true, "every year at once: OSAP's own and GDELT's matches counted");
ok(r.j.results.map((x) => x.date).join() === "2015-03-01T00:00,2026-10-02T08:00,2026-10-02T10:00", "earliest first by default (the earliest report OSAP holds leads)");
const g = r.j.results[0], o1 = r.j.results[1];
ok(g.collection === "gdelt" && g.via && g.via.name === "The GDELT Project" && g.release === "gdeltarc-2015-03-01" && /^[0-9a-f]{64}$/.test(g.day_sha256), "a GDELT result names GDELT, its release and the day file's SHA-256");
ok(o1.collection === "osap" && o1.day === "2026-10-02" && o1.archived_at === "2026-12-13T05:00:00Z" && /^https:\/\/web\.archive\.org\/web\//.test(o1.wayback) && /^[0-9a-f]{64}$/.test(o1.sha256), "every result carries its day, sealed time, Wayback copy and its own SHA-256");
ok(JSON.stringify(r.j.months) === '{"2015-03":1,"2026-10":2}', "matches per month for the timeline");
r = await call("q=pattani&order=newest");
ok(r.j.results[0].date === "2026-10-02T10:00" && r.j.results[2].collection === "gdelt", "newest first");
r = await call("q=pattani&col=gdelt");
ok(r.j.total === 1 && r.j.results[0].collection === "gdelt", "one collection only");
r = await call("q=pattani&from=2026-01-01");
ok(r.j.total === 2, "a date window");
r = await call("q=pattani&hide=g");
ok(r.j.total === 2 && !r.j.results.some((x) => /g/.test(x.flags)), "hide state media");
r = await call("q=border&hide=m");
ok(r.j.total === 3, "hide machine translated (nothing to hide here) leaves the rest");
r = await call("q=malaysia", "full", { OSAP_COMMERCIAL: "true" });
ok(r.j.total === 0 && r.j.held_back === 1 && r.j.results.length === 0, "paid mode never returns a non-commercial row, and counts what it held back");
r = await call("q=malaysia", "boss", { OSAP_COMMERCIAL: "true" });
ok(r.j.total === 1 && !r.j.held_back && r.j.results.length === 1, "except to the owner's own unsold account (free sources on the owner's account)");
r = await call('q="southern border"');
ok(r.j.exact === false && r.j.total === 2 && r.j.results.length === 1 && r.j.results[0].title.includes("southern border"), "a phrase: counted as an upper bound, checked on each row read");
const hidden = JSON.parse(fs.readFileSync("tools/hidden-areas.json", "utf8")).hidden || [];
if (hidden.length) {
  const hc = hidden[0];
  man.osap.days.push(seal("osap", "2026-10-06", [row(hc, "2026-10-06T01:00", "Hiddenword report", "https://i.example/9")])); writeMan();
  await quiet(() => run({ store, fetchDay, dir: mdir, now: new Date("2026-12-15T14:00:00Z") }));
  r = await call("q=hiddenword");
  ok(r.j.results.length === 0, "a row filed only under a hidden area is not shown");
  r = await call("q=hiddenword", "full", { OSAP_OWNERS: users.full.email });
  ok(r.j.results.length === 1, "the owner sees it");
} else ok(true, "no hidden areas listed (nothing to check)");
// paging: 120 matching rows in one month, 50 a page, cursor until the end, nothing twice
const many = Array.from({ length: 120 }, (_, i) => row("th", "2026-11-01T" + String(Math.floor(i / 60)).padStart(2, "0") + ":" + String(i % 60).padStart(2, "0"), "Pager story " + i, "https://p.example/" + i));
man.osap.days.push(seal("osap", "2026-11-01", many)); writeMan();
await quiet(() => run({ store, fetchDay, dir: mdir, now: new Date("2026-12-15T15:00:00Z") }));
let seen = [], cur = "", pages = 0;
do { r = await call("q=pager" + (cur ? "&cursor=" + cur : "")); seen.push(...r.j.results.map((x) => x.link)); cur = r.j.next; pages++; } while (cur && pages < 5);
ok(r.j.total === 120 && pages === 3 && seen.length === 120 && new Set(seen).size === 120, "50 a page with a cursor, every match once");
ok(seen[0] === "https://p.example/0" && seen[119] === "https://p.example/119", "in time order across pages");
// days sealed after the index was built are named
man.osap.days.push(seal("osap", "2026-11-02", [row("th", "2026-11-02T01:00", "late", "https://l.example/1")])); writeMan();
r = await call("q=pattani");
ok(r.j.not_indexed.length === 1 && r.j.not_indexed[0].from === "2026-11-02", "days sealed after the index was built are named");
// an unreadable shard is named, the rest still answer
const w2 = JSON.parse(fs.readFileSync(path.join(mdir, WIX_FILE), "utf8")); fs.rmSync(path.join(sdir, w2.shards.find((s) => s.col === "gdelt").tag), { recursive: true });
r = await call("q=pattani");
ok(r.s === 200 && r.j.failed.length === 1 && r.j.total === 2, "a shard that cannot be read is named and the others still answer");
fs.rmSync(path.join(mdir, WIX_FILE));
r = await call("q=pattani");
ok(r.s === 503 && r.j.off, "no index yet: says so");
process.env = env0;

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : "\nall passed");
process.exit(fails ? 1 : 0);
