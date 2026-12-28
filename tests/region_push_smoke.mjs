// One alert over several countries, through the real push job (tools/push_watches.mjs) and the real page, with planted stories: a
// new watch only notes what is there; a story in another of its countries sends one alert that names and opens that country; a
// story filed under two of them is sent once, also when the second copy comes later; a country added to a saved watch is noted,
// not announced; a one-country watch beside it behaves as before. Nothing leaves this machine (PUSH_DRY).
// Run from the repo root: node tests/region_push_smoke.mjs   (needs the playwright package and Chromium)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const root = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "regpush-")), CCS = ["my", "sg", "bn"];
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const link = (rel, skip = []) => { fs.mkdirSync(path.join(dir, rel), { recursive: true }); for (const n of fs.readdirSync(path.join(root, rel))) if (!skip.includes(n) && n !== ".git") fs.symlinkSync(path.join(root, rel, n), path.join(dir, rel, n)); };
link("", ["data"]); link("data", ["live"]); link("data/live", ["news"]); link("data/live/news", CCS.map((c) => c + ".js"));
const at = (min) => new Date(Date.now() - min * 6e4).toISOString().slice(0, 16);
const story = (title, link, min = 5) => ({ title, title_en: title, date: at(min), link, outlet: "Planted outlet", lang: "en", tier: "local", sum_rel: "strong" });
const has = {};
const put = (cc, ...s) => { has[cc] = (has[cc] || []).concat(s); fs.writeFileSync(path.join(dir, `data/live/news/${cc}.js`), fs.readFileSync(path.join(root, `data/live/news/${cc}.js`), "utf8") +
  `\n;(function(){var i=window.ASAP_NEWS.items;i[${JSON.stringify(cc)}]=(i[${JSON.stringify(cc)}]||[]).concat(${JSON.stringify(has[cc])});})();\n`); };
const w = (id, o) => ({ id, name: "Planted " + id, cc: "my", topic: "osap-0123456789abcdef01", minSev: 1, kw: ["zzplanted"], ...o });
const list = (...l) => fs.writeFileSync(path.join(dir, "list.json"), JSON.stringify({ watches: l }));
const run = () => new Promise((done) => {
  const c = spawn(process.execPath, [path.join(root, "tools/push_watches.mjs")], { cwd: dir, env: { ...process.env, PUSH_LIST: path.join(dir, "list.json"), PUSH_STATE: path.join(dir, "state/s.json"), PUSH_BRIEF: "0", PUSH_TEST: "", PUSH_DRY: "1", OSAP_PAID_BRANCH: "", OSAP_PAID_DIR: "" } });
  let out = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", (code) => done({ code, out, reg: out.split("\n").filter((l) => /\[dry\] wregion/.test(l)), one: out.split("\n").filter((l) => /\[dry\] wsingle/.test(l)) }));
});
const show = (r) => r.reg.concat(r.one).map((l) => "     " + l.slice(0, 300)).join("\n");

put("my", story("Zzplanted opening story held before the watch was made", "https://example.org/a0", 90)); put("sg", story("Zzplanted second opening story held before the watch was made", "https://example.org/b0", 90));
put("bn", story("Zzplanted Brunei story held before that country was added", "https://example.org/c0", 90));
list(w("wregion", { also: ["sg"] }), w("wsingle"));
let r = await run();
ok(r.code === 0 && /wregion \(my \+1\): 2 matching, first check, noted only/.test(r.out) && /wsingle \(my\): 1 matching, first check, noted only/.test(r.out), "a new alert over two countries matches both and only notes them" + (r.code ? "\n" + r.out : ""));

put("sg", story("Zzplanted patrol boats leave the harbor before dawn today", "https://example.org/b1"));
r = await run(); console.log(show(r));
ok(r.reg.length === 1 && /Singapore/.test(r.reg[0]) && /#sg\/timeline/.test(r.reg[0]) && !r.one.length, "a story in the other country: one alert that names it and opens it there; the one-country alert stays silent");

put("my", story("Zzplanted joint exercise begins in the strait this morning", "https://example.org/x1")); put("sg", story("Zzplanted joint exercise begins in the strait this morning", "https://example.org/x1"));
r = await run(); console.log(show(r));
ok(r.reg.length === 1 && r.one.length === 1 && /#my\/timeline/.test(r.reg[0]), "a story filed under both countries is sent once");

put("my", story("Zzplanted minister speaks about the new naval base plan", "https://example.org/y1")); r = await run();
put("sg", story("Zzplanted minister speaks about the new naval base plan", "https://other.example.net/y2")); const r2 = await run();
ok(r.reg.length === 1 && !r2.reg.length, "the same headline arriving later under the other country is not sent again");

list(w("wregion", { also: ["sg", "bn"] }), w("wsingle"));
r = await run();
ok(r.code === 0 && !r.reg.length && /wregion \(my \+2\)/.test(r.out), "a country added to a saved alert is noted first, not announced");
put("bn", story("Zzplanted Brunei news that arrived after it was added", "https://example.org/c1")); r = await run();
ok(r.reg.length === 1 && /Brunei/.test(r.reg[0]), "and its next story is sent");
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
