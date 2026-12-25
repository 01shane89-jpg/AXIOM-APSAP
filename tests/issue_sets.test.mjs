// Issue data sets (tools/issue_sets.json, tools/issue_lib.mjs, the issue part of tools/refresh_layerfeed.mjs): the rule fires on a
// planted headline and stays quiet on the rest, neighbors' headlines count, earlier matches are carried and dropped with age, and a
// run that cannot work says so instead of looking quiet. Also every set has its health row. No network.
// Usage: node tests/issue_sets.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { compile, selfCheck } from "../tools/issue_lib.mjs";

const root = path.resolve(new URL("..", import.meta.url).pathname), tool = path.join(root, "tools/refresh_layerfeed.mjs");
const cfg = JSON.parse(fs.readFileSync(path.join(root, "tools/issue_sets.json"), "utf8"));
const health = JSON.parse(fs.readFileSync(path.join(root, "tools/health.json"), "utf8"));
for (const s of cfg.sets) {
  assert.deepEqual(selfCheck(s), [], s.id + " passes its own check");
  assert.ok(s.check.no.length >= 2, s.id + " also proves what it must not match");
  assert.ok(s.from.includes(s.cc) && s.days > 0 && s.max > 0, s.id + " is complete");
  assert.ok(fs.existsSync(path.join(root, "data/layers", s.cc, s.layer + ".js")), s.id + " sits on a researched layer");
  assert.ok(health.feeds.some((f) => f.file === "data/live/layerfeed/" + s.cc + ".js" && f.count === "setsok"), s.id + ": a stopped set turns data health amber (tools/health.json)");
}
assert.ok(selfCheck({ ...cfg.sets[0], strong: [], subject: ["zzz"] }).length, "a rule that cannot fire fails its check");
assert.ok(selfCheck({ ...cfg.sets[0], check: { no: ["x"] } }).length, "a set with no planted headline fails its check");
assert.equal(compile({ strong: ["scam cent"] })("The descam centre"), false, "words match at the start of a word only");
// a set with "place": a neighbor's headline must name this country, the country's own press must not be about somewhere else
{ const r = compile({ strong: ["scam cent"], place: ["Zedland"], elsewhere: ["Wyland"] });
  assert.deepEqual([r("Scam centre raided"), r("Wyland scam centre raided"), r("Wyland returns Zedland scam centre staff"), r("Scam centre raided", false), r("Zedland scam centre raided", false)], [true, false, true, false, true]);
  assert.ok(selfCheck({ strong: ["scam cent"], place: ["Zedland"], check: { yes: ["Scam centre raided"], no: ["Rain"] } }).length, "a set with \"place\" also proves how it treats a neighbor's news"); }

const set = { id: "zz-scam", cc: "zz", layer: "scam", name: "Scam compounds", from: ["zz", "yy"], days: 90, max: 50, strong: ["scam cent"], subject: ["scam"], action: ["raid"],
  exclude: ["exam"], check: { yes: ["Scam centre raided"], no: ["Rain alert"] } };
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 16);
function run(rows, set1, old, mutateDir) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "iss-")), out = path.join(dir, "data/live/layerfeed");
  fs.mkdirSync(path.join(dir, "data/live/news-index"), { recursive: true }); fs.mkdirSync(path.join(dir, "data/history"), { recursive: true }); fs.mkdirSync(out, { recursive: true });
  const days = {}; rows.forEach((r) => (days[r[1].slice(0, 10)] = days[r[1].slice(0, 10)] || []).push(r));
  if (!rows.length) days[iso(0).slice(0, 10)] = [];
  for (const [d, l] of Object.entries(days)) fs.writeFileSync(path.join(dir, "data/live/news-index", d + ".js"), `window.X=window.X||{};window.X["${d}"]=` + JSON.stringify(l) + ";\n");
  fs.writeFileSync(path.join(dir, "data/history/yy.js"), 'window.H=window.H||{};window.H["yy"]=' + JSON.stringify({ news: [{ link: "https://y/1", geo: { n: "Border Town", la: 1, lo: 2, p: "approx" } }] }) + ";\n");
  if (old) fs.writeFileSync(path.join(out, "zz.js"), "window.OSAP_LAYERFEED=" + JSON.stringify({ cc: "zz", asof: "x", items: old }) + ";\n");
  fs.writeFileSync(path.join(dir, "sets.json"), JSON.stringify({ sets: [set1] }));
  const p = spawnSync("node", [tool], { cwd: dir, encoding: "utf8", env: { ...process.env, ISSUE_SETS: path.join(dir, "sets.json") } });
  const w = {}; new Function("window", fs.readFileSync(path.join(out, "zz.js"), "utf8"))(w);
  fs.rmSync(dir, { recursive: true, force: true });
  return { feed: w.OSAP_LAYERFEED, code: p.status, err: p.stderr };
}
const row = (cc, at, title, link, views = "", outlet = "Outlet") => [cc, at, title, "", outlet, link, "", "", "", views];
const old = [{ l: "scam", q: 1, d: iso(60), t: "Scam centre found empty", s: "Old", u: "https://z/old" }, { l: "scam", q: 1, d: iso(95), t: "Scam centre too old", s: "Old", u: "https://z/gone" },
  { l: "scam", q: 1, d: iso(50), t: "Exam scam centre", s: "Old", u: "https://z/rule" }, { l: "scam", d: iso(2), t: "Scam centre from the general feed", s: "Old", u: "https://z/general" }];
const a = run([row("yy", iso(0.1), "Police raid scam site", "https://y/1"), row("zz", iso(0.2), "Exam fraud suspect held", "https://z/2", "scam"), row("zz", iso(0.3), "Scam centre raided", "https://z/3", "scam,crime"),
  row("zz", iso(0.25), "Scam centre raided", "https://bing/3", "scam", "Outlet (via Bing News search)"), row("xx", iso(0.1), "Scam centre raided far away", "https://x/1", "scam"), row("zz", iso(0.1), "Bank robbed", "https://z/4", "crime")], set, old);
const q = a.feed.items.filter((i) => i.l === "scam");
assert.equal(a.code, 0);
assert.deepEqual(q.map((i) => i.u), ["https://y/1", "https://z/3", "https://z/old"], "own rule, newest first, one per headline (the outlet's own link), old ones carried, aged or now-excluded ones dropped, other countries left out");
assert.ok(q.every((i) => i.q === 1));
assert.equal(q[0].c, "yy", "a neighbor's headline names its country"); assert.deepEqual(q[0].g, ["Border Town", 1, 2, "approx"], "placed from that country's history");
assert.deepEqual(a.feed.items.filter((i) => i.l === "crime").map((i) => i.u), ["https://z/4"], "a filed headline is not repeated in another layer");
assert.deepEqual([a.feed.sets.scam.state, a.feed.sets.scam.n, a.feed.sets.scam.read, a.feed.setsok], ["ok", 3, 5, ["scam"]]);
// nothing found: the file is still written and says how much was read
const p1 = run([row("yy", iso(0.1), "Scam centre raided", "https://y/5"), row("yy", iso(0.1), "Zedland scam centre raided", "https://y/6"), row("zz", iso(0.2), "Wyland scam centre raided", "https://z/7"), row("zz", iso(0.3), "Scam centre emptied", "https://z/8")],
  { ...set, place: ["Zedland"], elsewhere: ["Wyland"], check: { ...set.check, neighbor: { yes: ["Zedland scam centre"], no: ["Scam centre"] } } }, [{ l: "scam", q: 1, c: "yy", d: iso(40), t: "Scam centre in an earlier neighbor report", s: "Old", u: "https://y/old" }]);
assert.deepEqual(p1.feed.items.filter((i) => i.q).map((i) => i.u).sort(), ["https://y/6", "https://z/8"], "the refresh applies place and elsewhere, to carried reports too");
const b = run([row("zz", iso(0.1), "Rain alert", "https://z/9", "weather")], set);
assert.deepEqual([b.code, b.feed.sets.scam.state, b.feed.sets.scam.n, b.feed.sets.scam.read], [0, "ok", 0, 1]);
// nothing to read, and a rule that fails its planted headline: both are failures, and earlier reports stay
const c = run([], set, old);
assert.deepEqual([c.code, c.feed.sets.scam.state, c.feed.setsok, c.feed.items.length], [1, "noinput", [], 1]);
const d = run([row("zz", iso(0.1), "Scam centre raided", "https://z/3", "scam")], { ...set, strong: ["zzz"], subject: ["zzz"] }, old);
assert.deepEqual([d.code, d.feed.sets.scam.state, d.feed.setsok], [1, "failed", []]); assert.match(d.err, /missed: Scam centre raided/);
assert.equal(d.feed.items.filter((i) => i.q).length, 3, "a broken rule does not wipe what was filed");
console.log("issue data set tests passed");
