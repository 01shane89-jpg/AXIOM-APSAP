// The local news job writes everything at its very end, so its slow stages must stop before the workflow's limit does it for them
// (tools/refresh_news.mjs; 12 of 58 runs lost on 23-24 Dec 2026). Run: node tests/news_time_budget.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pool } from "../tools/pool.mjs";
import { fillPics } from "../tools/news_pics.mjs";
const repo = process.cwd(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ok = 0; const t = async (name, f) => { await f(); ok++; console.log("ok -", name); };

await t("pool: every item once, never more than n open, a slow one holds up nobody", async () => {
  let open = 0, most = 0; const seen = [], t0 = Date.now();
  const n = await pool([...Array(40).keys()], 4, async (x) => { most = Math.max(most, ++open); await sleep(x === 0 ? 300 : 10); seen.push(x); open--; });
  assert.equal(n, 40); assert.equal(most, 4);
  assert.deepEqual([...seen].sort((a, b) => a - b), [...Array(40).keys()]);
  assert.equal(seen.at(-1), 0, "the slow one finishes last while the others go on");
  assert.ok(Date.now() - t0 < 1500);
  assert.equal(await pool([], 4, async () => assert.fail("nothing to run")), 0);
});
await t("pool: nothing new after the deadline, what is running finishes", async () => {
  let done = 0; const n = await pool([...Array(100).keys()], 2, async () => { await sleep(40); done++; }, Date.now() + 100);
  assert.ok(n > 0 && n < 20, "started " + n); assert.equal(done, n);
});
await t("pictures: past the deadline no page is read, and an unread page is not remembered as having no picture", async () => {
  const real = globalThis.fetch; globalThis.fetch = () => assert.fail("a page was read after the deadline");
  const cache = new Map();
  assert.deepEqual(await fillPics([{ link: "https://a.test/1", date: "2026-12-24T08:00" }], cache, 10, new Date(), Date.now() - 1), { cached: 0, read: 0, found: 0 });
  assert.equal(cache.size, 0); globalThis.fetch = real;
});

// a stand-in for the model: writes down the seconds it was given and translates nothing
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "osap-budget-")), log = path.join(dir, "given");
fs.writeFileSync(path.join(dir, "model.bin"), "");
fs.writeFileSync(path.join(dir, "py"), "#!/bin/sh\ncat >/dev/null\necho \"$MT_BUDGET\" >> " + log + "\necho '{\"out\":[null]}'\n", { mode: 0o755 });
process.chdir(dir);
delete process.env.MT; delete process.env.MT_BUDGET;
Object.assign(process.env, { MT_DIR: dir, PYTHON: path.join(dir, "py"), MT_VERIFY: "0" });
const { translateAll } = await import(path.join(repo, "tools/translate.mjs"));
const given = () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").map(Number); } catch (e) { return []; } finally { fs.rmSync(log, { force: true }); } };
const text = [{ text: "น้ำท่วมหลายจุดในแม่ฮ่องสอน", lang: "th" }];
await t("translation: its usual time with no deadline, and never more than the time left with one", async () => {
  await translateAll(text); assert.deepEqual(given(), [300]);
  await translateAll(text, { until: Date.now() + 600000 }); assert.deepEqual(given(), [300]);
  await translateAll(text, { until: Date.now() + 100000 }); const [g] = given(); assert.ok(g >= 98 && g <= 100, "given " + g);
  process.env.MT_BUDGET = "50"; await translateAll(text, { until: Date.now() + 100000 }); assert.deepEqual(given(), [50]); delete process.env.MT_BUDGET;
});
await t("translation: with no time left the model is not started and the headline is left as written", async () => {
  const r = await translateAll(text, { until: Date.now() + 5000 });
  assert.deepEqual(given(), []); assert.equal(r[0].en, null);
});
await t("the news step's own stops leave at least two minutes before the workflow's limit", async () => {
  const src = fs.readFileSync(path.join(repo, "tools/refresh_news.mjs"), "utf8"), wf = fs.readFileSync(path.join(repo, ".github/workflows/refresh-flood.yml"), "utf8");
  const limit = 60 * Number(/id: news\n[\s\S]{0,200}?timeout-minutes: (\d+)\n\s+run: node tools\/refresh_news\.mjs/.exec(wf)[1]);
  const pics = Number(/NEWS_PICS_BY_S \|\| (\d+)/.exec(src)[1]), mt = Number(/NEWS_MT_BY_S \|\| (\d+)/.exec(src)[1]);
  assert.ok(pics < mt, "pictures stop first"); assert.ok(limit - mt >= 120, "left: " + (limit - mt) + " s");
});
console.log(ok + " tests passed");
