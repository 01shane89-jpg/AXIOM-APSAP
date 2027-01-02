// A trail for every report in every country (tools/trails_lib.mjs, tools/trails_past.mjs, assets/osap-followtrail.js; owner 1 Jan 2027, on the
// top United States story saying "No trail yet": "Fix that for all reports"). First the rules on a few made-up reports. Then the real thing:
// the trails are worked out for every country's page as it is in this checkout, and the test fails if any report on any of them is left without one.
// No network. Run from the repo root: node tests/trails.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { buildTrails, keyOf, lookup, likeness, split, small, KEEP_ROWS } from "../tools/trails_lib.mjs";
const F = createRequire(import.meta.url)("../assets/osap-followtrail.js");
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + m); };

/* ---------- the rules ---------- */
const T0 = Date.parse("2027-01-01T00:00Z"), rep = (outlet, title, h, link) => ({ outlet, title, link: link || "https://" + outlet.toLowerCase().replace(/\W/g, "") + ".example/" + h, date: new Date(T0 + h * 36e5).toISOString().slice(0, 16), ms: T0 + h * 36e5, kind: "other", home: "dom", occ: "us", flags: "", orig: "" });
const LINKS = ["https://a.example/1", "https://www.cbsnews.com/video/world-leaders-condemn-trumps-strike-on-cuba/", "https://ไทย.example/ข่าว?x=1", "", "x"];
ok(LINKS.every((u) => keyOf(u) === F.mark(u) && keyOf(u).length === 8), "the page and the job mark a link the same way");
const cbs = rep("CBS News", "World leaders condemn Trump's strike on Cuba", 1), nbc = rep("NBC News", "World leaders condemn strike on Cuba by Trump", 2), far = rep("Herald", "Cuba baseball league names new chairman", 3);
const a1 = rep("Alpha", "Bridge collapse in Ohio injures four workers", 4), b1 = rep("Beta", "Four workers injured in Ohio bridge collapse", 5), b2 = rep("Beta", "Ohio bridge collapse injures four, Reuters reports", 6), solo = rep("Gamma", "Mayor opens library in Dayton, sources say", 7), dup = "https://gamma.example/copy";
const US = [cbs, a1, b1, b2, solo, far], CU = [cbs, nbc, far], like = likeness([...US, ...CU, ...Array.from({ length: 20 }, (_, i) => rep("Z" + i, "Unrelated item number " + i + " about weather", 20 + i))]);
const row = (r) => [r.outlet, r.kind, r.home, r.occ, r.date, r.link, r.title, 0, 0];
const out = buildTrails(new Map([["us", { R: US, like, copies: [[dup, solo]], threads: [], rest: [[a1, b1, b2, far], [solo], [cbs]] }], ["cu", { R: CU, like, threads: [{ id: "aaaaaaaaaaaa", n: 2, t: nbc.title, u: nbc.link, reps: CU, rows: CU.map(row) }], rest: [] }]])), us = out.get("us");
ok(us.at[keyOf(cbs.link)] === "cu:aaaaaaaaaaaa" && us.big["cu:aaaaaaaaaaaa"].join("|") === `2|${nbc.title}|${nbc.link}|3`, "a report whose story is filed under another country leads there, with the story's size and headline");
ok(typeof us.at[keyOf(a1.link)] === "number" && us.at[keyOf(a1.link)] === us.at[keyOf(b2.link)] && us.g[us.at[keyOf(a1.link)]].n === 2 && us.g[0].rows.map((r) => r[0]).join() === "Alpha,Beta,Beta", "a smaller story is kept whole, earliest first");
ok(lookup(us, far.link) === "one" && lookup(us, solo.link) === "one" && us.cite[keyOf(solo.link)] === "" && lookup(us, dup) === "one", "a headline only put beside others, not like any of them, stands alone; so does a second link of one article; unnamed sources are marked");
ok(lookup(us, "https://nowhere.example/") === null && !Object.keys(out.get("cu").at).length && !out.get("cu").one, "a report never read is in no list, and one Go deeper's own file shows is not repeated");
ok(split([a1, b1, far], like).length === 1 && split([b1, b2], like).length === 0, "a story takes two outlets: one outlet repeating itself is not one");
const many = small(Array.from({ length: 40 }, (_, i) => rep("O" + i, "Dam breach near Lansing floods town " + i, i)));
ok(many.rows.length === KEEP_ROWS && many.r === 40 && many.n === 40 && many.rows[0][0] === "O0" && many.rows[KEEP_ROWS - 1][0] === "O39", "a long one keeps its earliest and newest, and says the whole count");
ok(F.place(us, [solo.link]).one === 1 && F.place(us, [cbs.link]).cc === "cu" && F.place(us, [a1.link]).g.n === 2 && F.place(us, [solo.link, cbs.link]).cc === "cu" && F.place(us, ["https://nowhere.example/"]) === null, "the page reads the same answers, and a card's other links can find its story");

/* ---------- every report on every country's page ---------- */
const HEAD = /^(?:window\.\w+=window\.\w+\|\|\{\};)?window\.\w+(?:\["[^"]+"\])?=/, read = (f) => { const t = fs.readFileSync(f, "utf8"); return JSON.parse(t.slice(t.match(HEAD)[0].length).trim().replace(/;$/, "")); };
const D = fs.mkdtempSync(path.join(os.tmpdir(), "trails-")), pages = fs.readdirSync("data/history").filter((f) => /^[a-z]{2,3}\.js$/.test(f));
console.log(execFileSync(process.execPath, ["tools/trails_past.mjs"], { encoding: "utf8", env: { ...process.env, PAST_OUT: D, PAST_NEAR: "-24" } }).trim());
let all = 0; const bare = new Map(), count = {};
for (const f of pages) {
  const t = read(D + "/" + f), ones = new Set(); for (let i = 0; i < t.one.length; i += 8) ones.add(t.one.slice(i, i + 8));
  for (const r of read("data/history/" + f).news || []) {
    if (!r || !r.link) continue; all++;
    const k = F.mark(r.link), v = t.at[k], p = typeof v === "number" ? (t.g[v] ? { g: t.g[v] } : null) : ones.has(k) ? { one: 1, n: t.n, past: true, cite: t.cite[k] } : null;
    const st = F.state({ cc: f.slice(0, -3), u: r.link, place: p, read: true }); count[st] = (count[st] || 0) + 1;
    const says = st === "small" ? p.g.n > 1 && p.g.rows.length > 1 && p.g.rows.every((x) => x[0] && x[4] && x[5]) : st === "one" && F.steps({ s: r.outlet }, st, p, r.date).length === 2;
    if (!says) bare.set(f.slice(0, -3), (bare.get(f.slice(0, -3)) || 0) + 1);
  }
}
fs.rmSync(D, { recursive: true, force: true });
ok(pages.length > 150 && all > 50000, `${all} reports on ${pages.length} countries' pages were looked at ${JSON.stringify(count)}`);
ok(!bare.size, "every one of them has a trail; without one: " + (JSON.stringify([...bare]) || "none"));
ok(!/No trail/i.test(fs.readFileSync("assets/osap-followtrail.js", "utf8").replace(/\/\*[\s\S]*?\*\//g, "")), "nothing on the page says there is no trail");
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
