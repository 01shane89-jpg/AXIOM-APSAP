// The event summaries' files (tools/evsum_store.mjs): one per country and a small index. Checks that the single file of every
// country's summaries (99.4 MB on 30 December 2026, GitHub refuses 100 MiB) moves over with nothing lost, that a neighbour's page
// keeps a summary it shares, and that the hourly job commits the country files. Run from the repo root: node tests/evsum_store.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readStore, writeStore, writeIndex, markShared, restoreLost } from "../tools/evsum_store.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "evsum-")), F = path.join(dir, "evsum.js"), P = path.join(dir, "evsum");
const it = (cc, ...keys) => ({ cc, title: "t " + keys[0], keys, seen: "2030-01-01 00:00Z", method: "extract", refs: [] });

ok(readStore(F) === null, "no index: nothing to read");
const items = { a: it("th", "k1", "k2", "k3"), b: it("mm", "k9", "k8"), c: it("oki", "k5", "k6") };
fs.writeFileSync(F, "window.OSAP_EVSUM=" + JSON.stringify({ asof: "2030-01-01 00:00Z", ran: "2030-01-01 00:00Z", day: { date: "2030-01-01", n: 3 }, items }) + ";\n");
const old = readStore(F);
ok(JSON.stringify(old.items) === JSON.stringify(items), "the old single file is read whole");
const ix = writeStore(F, old);
ok(JSON.stringify(ix.files) === '{"mm":1,"oki":1,"th":1}' && fs.readdirSync(P).sort().join() === "mm.js,oki.js,th.js", "one file per country, named in the index");
ok(!/"items"/.test(fs.readFileSync(F, "utf8")) && /"ran":"2030/.test(fs.readFileSync(F, "utf8")), "the index carries the run's time and no summaries");
const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
ok(sorted(readStore(F).items) === sorted(items) && readStore(F).day.n === 3, "read back: every summary and the day's count, unchanged");

// the same reports are an event in Myanmar too; one shared report is not enough
const ev = (cc, ...keys) => ({ cc, reports: keys.map((key) => ({ key })) });
markShared(items, [ev("th", "k1", "k2", "k3"), ev("mm", "k1", "k3", "k7"), ev("la", "k1"), ev("la", "k2")]);
ok(JSON.stringify(items.a.also) === '["mm"]' && !items.b.also, "a summary sharing two reports with a neighbour's event is marked for it, one report is not");
delete items.c;
writeStore(F, { ...old, items });
const mm = fs.readFileSync(path.join(P, "mm.js"), "utf8");
ok(/^window\.OSAP_EVSUM_CC=\{"cc":"mm"/.test(mm) && /"a":/.test(mm) && /"b":/.test(mm), "the neighbour's file carries the shared summary");
ok(!fs.existsSync(path.join(P, "oki.js")), "a country with no summary left has no file");
ok(Object.keys(readStore(F).items).sort().join() === "a,b" && readStore(F).items.a.cc === "th", "a shared summary is read once, for its own country");
writeIndex(F, { ...readStore(F), files: ix.files, day: { date: "2030-01-01", n: 4 } });
ok(readStore(F).day.n === 4 && !/"items"/.test(fs.readFileSync(F, "utf8")), "the index alone can be rewritten");

// 30 December 2026: the index was saved without its country files; the older summaries come back once, under the newer ones
const single = "window.OSAP_EVSUM=" + JSON.stringify({ items: { a: { ...it("th", "k1"), title: "older" }, z: it("kr", "k4") } }) + ";\n";
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };
fs.rmSync(P, { recursive: true });
const lost = await quiet(() => readStore(F));
ok(Object.keys(lost.items).length === 0, "an index without its country files holds no summaries");
const failed = await quiet(() => restoreLost(lost, async () => { throw new Error("HTTP 502"); }));
ok(failed === lost && !failed.restored, "a failed read changes nothing and is tried again");
const back = await restoreLost({ ...lost, items: { a: items.a } }, async () => single);
ok(Object.keys(back.items).sort().join() === "a,z" && back.items.a === items.a && back.restored, "older summaries come back, a newer one is not overwritten");
writeStore(F, back);
let asked = 0;
await restoreLost(readStore(F), async () => { asked++; return single; });
ok(asked === 0 && Object.keys(readStore(F).items).length === 2, "it is done once: the saved index says so");
fs.rmSync(dir, { recursive: true });

const wf = fs.readFileSync(".github/workflows/refresh-flood.yml", "utf8"), job = wf.slice(wf.indexOf("\n  evsum:"), wf.indexOf("\n  daily:"));
ok(/git add -A data\/live\/evsum\.js data\/live\/evsum data\/live\/aiwatch\.js/.test(job) && /git diff --quiet -- data\/live\/evsum\.js data\/live\/evsum /.test(job), "the hourly job commits the country files, removed ones too");
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
