// Count jumps through the real push job (tools/push_watches.mjs) and the real page, with planted daily counts: a new watch only
// notes what is there; a quiet day sends no count alert; when the count jumps, one alert goes out even though that report was
// already seen; the next check does not repeat it; a flash-only watch is left alone. Nothing leaves this machine (PUSH_DRY).
// Run from the repo root: node tests/count_jump_smoke.mjs   (needs the playwright package and Chromium)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const root = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "cjump-"));
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const link = (rel, skip = []) => { fs.mkdirSync(path.join(dir, rel), { recursive: true }); for (const n of fs.readdirSync(path.join(root, rel))) if (!skip.includes(n) && n !== ".git") fs.symlinkSync(path.join(root, rel, n), path.join(dir, rel, n)); };
// the repo as it stands, except the news index and every file of this country that carries the real count
const CC = "tw", URLN = (i) => "https://www.mnd.gov.tw/en/News/PLAAct/" + (99000 + i);
link("", ["data"]); link("data", ["live", "layers"]); link("data/live", ["news", "news-index", "layerfeed", "stories"]); link("data/live/news", [CC + ".js"]); link("data/layers", [CC]); link("data/layers/" + CC);
for (const d of ["layerfeed", "stories"]) if (fs.existsSync("data/live/" + d)) link("data/live/" + d);
const hide = (rel) => { const f = path.join(dir, rel), t = fs.readFileSync(path.join(root, rel), "utf8"); fs.rmSync(f, { force: true }); fs.writeFileSync(f, t.replace(/News\/PLAAct\//gi, "News/hidden/")); };
for (const n of fs.readdirSync("data/layers/" + CC)) if (/PLAAct/i.test(fs.readFileSync(`data/layers/${CC}/${n}`, "utf8"))) hide(`data/layers/${CC}/${n}`);
for (const d of ["layerfeed", "stories"]) for (const n of [CC + ".js"]) if (fs.existsSync(`data/live/${d}/${n}`)) hide(`data/live/${d}/${n}`);
const day = (i) => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), title = (n) => `Taiwan MND: ${n} PLA aircraft, 6 PLAN ships, 1 official ship detected around Taiwan`;
fs.mkdirSync(path.join(dir, "data/live/news-index"));
for (let i = 1; i <= 20; i++) fs.writeFileSync(path.join(dir, `data/live/news-index/${day(i)}.js`), `window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["${day(i)}"]=${JSON.stringify([[CC, day(i) + "T00:00", title(i % 5), "", "x", URLN(i), "", "g", "", ""]])};\n`);
const today = (n) => { hide(`data/live/news/${CC}.js`); fs.appendFileSync(path.join(dir, `data/live/news/${CC}.js`),
  `\n;(function(){var i=window.ASAP_NEWS.items;i[${JSON.stringify(CC)}]=(i[${JSON.stringify(CC)}]||[]).concat(${JSON.stringify([{ title: title(n), title_en: title(n), date: day(0) + "T00:00", link: URLN(0), outlet: "Ministry of National Defense (PLA activities)", lang: "en", state: true, tier: "official", sum_rel: "strong" }])});})();\n`); };
const w = (id, o) => ({ id, name: "Planted " + id, cc: CC, topic: "osap-0123456789abcdef01", minSev: 1, kw: ["detected around"], ...o });
fs.writeFileSync(path.join(dir, "list.json"), JSON.stringify({ watches: [w("wjump"), w("wflash", { flash: true }), w("wother", { kw: ["zzqxnothing"] })] }));
const run = () => new Promise((done) => {
  const c = spawn(process.execPath, [path.join(root, "tools/push_watches.mjs")], { cwd: dir, env: { ...process.env, PUSH_LIST: path.join(dir, "list.json"), PUSH_STATE: path.join(dir, "state/s.json"), PUSH_BRIEF: "0", PUSH_TEST: "", PUSH_DRY: "1", OSAP_PAID_BRANCH: "" } });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", (code) => done({ code, out, jumps: out.split("\n").filter((l) => /\[dry\].*Count jump/.test(l)) }));
});
today(3);
let r = await run();
ok(r.code === 0 && /wjump \(tw\): [1-9]\d* matching, first check, noted only/.test(r.out) && !r.jumps.length, "a new watch matches the daily count and only notes it" + (r.code ? "\n" + r.out : ""));
r = await run();
ok(r.code === 0 && !r.jumps.length && !/count jumps/.test(r.out), "a quiet day: no count alert");
today(40);
r = await run();
ok(r.jumps.length === 1 && /wjump/.test(r.jumps[0]), "the count jumps: one alert, on the watch that matches it and takes every report" + (r.jumps.length === 1 ? "" : "\n" + r.out));
ok(/Well above recent normal: 40 aircraft \(usually about 2\)\./.test(r.jumps[0] || "") && /not a finding/.test(r.jumps[0] || ""), "it gives the number, its usual level and that it is not a finding");
if (r.jumps[0]) console.log("     " + r.jumps[0]);
ok(/count jumps \(cjump-v1\): 1 watch\(es\) on a jump day, 1 sent, 0 not judged/.test(r.out), "the log counts it");
r = await run();
ok(r.code === 0 && !r.jumps.length && /1 watch\(es\) on a jump day, 0 sent/.test(r.out), "the next check does not send it again");
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
