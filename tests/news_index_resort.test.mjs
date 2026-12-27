// Headlines the news pool (tools/news_index.mjs) carries over from its earlier days are sorted into tabs again when the tab word
// lists (tools/view_reports.json) have changed since the last index, and only then: a corrected list must not leave its old
// mistakes up for 30 days, and a million rows are too slow to sort on every run. Runs the tool in a scratch folder (no network).
// Usage: node tests/news_index_resort.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "newsix-"));
fs.cpSync(path.join(repo, "tools"), path.join(dir, "tools"), { recursive: true });
fs.mkdirSync(path.join(dir, "data/history"), { recursive: true });
fs.mkdirSync(path.join(dir, "data/live/news-index"), { recursive: true });
const D = path.join(dir, "data/live/news-index"), M = path.join(dir, "data/live/news-index.js");
const at = new Date(Date.now() - 30 * 36e5).toISOString().slice(0, 16), day = at.slice(0, 10);
const row = (cc, en, orig, link, topics, views) => [cc, at, en, orig, "Outlet", link, "", "", topics, views];
const seed = () => fs.writeFileSync(path.join(D, day + ".js"), "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(day) + "]=" + JSON.stringify([
  row("vn", "Lu Shuyan names the president", "", "https://e.x/lu", "", "flood"),          // an old list's mistake
  row("vn", "Floods cut the highway", "", "https://e.x/flood", "", ""),                   // missed by an old list
  row("vn", "Officials meet in the capital", "", "https://e.x/set", "floods", "flood,hazards"),   // in the tab by its data set, not its words
]) + ";\n");
const run = () => {
  const log = execFileSync(process.execPath, ["tools/news_index.mjs"], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const t = fs.readFileSync(path.join(D, day + ".js"), "utf8"), rows = JSON.parse(t.slice(t.indexOf("]=") + 2).trim().replace(/;$/, ""));
  const m = fs.readFileSync(M, "utf8");
  return { log, man: JSON.parse(m.slice(m.indexOf("=") + 1).trim().replace(/;$/, "")), tabs: Object.fromEntries(rows.map((r) => [r[5], r[9].split(",")])), rows };
};

// an index written before the fingerprint existed: every carried row is sorted again
seed();
let r = run();
assert.ok(!r.tabs["https://e.x/lu"].includes("flood"), "an old list's false tag is cleared");
assert.ok(r.tabs["https://e.x/flood"].includes("flood"), "a headline the old list missed is added");
assert.ok(r.tabs["https://e.x/set"].includes("flood"), "a headline there by its data set stays");
assert.equal(r.rows.find((x) => x[5] === "https://e.x/set")[8], "floods", "data sets are kept as first written");
assert.match(r.log, /tab word lists changed since the last index: 2 carried headlines moved/);
assert.match(r.man.view_rules, /^[0-9a-f]{12}$/);
assert.equal(r.man.views.find((v) => v.id === "flood").n, 2, "the tab's count follows the new tags");

// same lists as last time: carried rows are left alone
seed();
r = run();
assert.deepEqual(r.tabs["https://e.x/lu"], ["flood"], "not sorted again when the lists have not changed");
assert.doesNotMatch(r.log, /tab word lists changed/);

// the lists change: sorted again
const cfg = path.join(dir, "tools/view_reports.json"), c = JSON.parse(fs.readFileSync(cfg, "utf8"));
c.views.find((v) => v.id === "flood").words.push("shuyan$");
fs.writeFileSync(cfg, JSON.stringify(c));
const was = r.man.view_rules;
r = run();
assert.notEqual(r.man.view_rules, was);
assert.ok(r.tabs["https://e.x/lu"].includes("flood") && r.tabs["https://e.x/flood"].includes("flood"), "sorted by the new list");
fs.rmSync(dir, { recursive: true, force: true });
console.log("news index re-sort on changed tab lists ok");
