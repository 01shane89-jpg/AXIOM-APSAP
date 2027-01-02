// Unit test for tools/refresh_layerfeed.mjs (no network): one layer per headline, newest first, pins from history or the headline,
// Thailand's insurgency skipped, rebuilt byte-identical, stale country files removed, an empty file for a country with news
// but nothing tagged (the page asks for it on every open).
// Usage: node tests/layerfeed.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const tool = path.resolve(new URL("../tools/refresh_layerfeed.mjs", import.meta.url).pathname);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lf-"));
const day = new Date().toISOString().slice(0, 10), now = new Date().toISOString().slice(0, 16);
fs.mkdirSync(path.join(dir, "data/live/news-index"), { recursive: true });
fs.mkdirSync(path.join(dir, "data/history"), { recursive: true });
const row = (cc, title, link, views, flags = "") => [cc, now, title, "", "Outlet", link, "", flags, "", views];
fs.writeFileSync(path.join(dir, "data/live/news-index", day + ".js"), "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" +
  JSON.stringify(day) + "]=" + JSON.stringify([
    row("ng", "Gunmen attack village in Kano", "https://a.ng/1", "security,insurgency,safety"),
    row("ng", "Flood hits Lokoja", "https://a.ng/2", "flood,weather,hazards"),
    row("ng,th", "Joint statement on window.x = 1 security", "https://a.ng/3", "insurgency"),
    row("ng", "Elections update", "https://a.ng/4", "security"),
    row("ng", "Protesters and police clash, curfew declared", "https://a.ng/5", "protest,safety,politics"),
    row("ng", "Parliament passes electoral bill", "https://a.ng/6", "politics,weather"),
    row("ng", "Displaced families return to Borno", "https://a.ng/7", "migration,health"),
  ]) + ";\n");
fs.writeFileSync(path.join(dir, "data/history/ng.js"), "window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST[\"ng\"]=" +
  JSON.stringify({ news: [{ link: "https://a.ng/1", geo: { n: "Kano", la: 12, lo: 8.5, p: "approx" } }] }) + ";\n");
fs.mkdirSync(path.join(dir, "data/live/layerfeed"), { recursive: true });
fs.writeFileSync(path.join(dir, "data/live/layerfeed/zz.js"), "stale");
fs.mkdirSync(path.join(dir, "data/live/news"), { recursive: true });
fs.writeFileSync(path.join(dir, "data/live/news/ki.js"), "window.ASAP_NEWS={};\n");
// the issue data sets have their own test (tests/issue_sets.test.mjs)
fs.writeFileSync(path.join(dir, "sets.json"), '{"sets":[]}');
const run = () => execFileSync("node", [tool], { cwd: dir, encoding: "utf8", env: { ...process.env, ISSUE_SETS: path.join(dir, "sets.json"), LAYERFEED_GAZ: "/nonexistent" } });
run();
const read = (cc) => { const w = {}; new Function("window", fs.readFileSync(path.join(dir, "data/live/layerfeed", cc + ".js"), "utf8"))(w); return w.OSAP_LAYERFEED; };
const ng = read("ng");
assert.deepEqual(ng.items.map((i) => [i.u, i.l]).sort(), [["https://a.ng/1", "insurgency"], ["https://a.ng/2", "flood"], ["https://a.ng/3", "insurgency"],
  ["https://a.ng/5", "protest"], ["https://a.ng/6", "politics"], ["https://a.ng/7", "migration"]]);   // unrest before safety and politics; migration before health
assert.deepEqual(ng.items.find((i) => i.u === "https://a.ng/1").g, ["Kano", 12, 8.5, "approx"]);
assert.equal(ng.items.find((i) => i.u === "https://a.ng/2").g, undefined);
assert.ok(!fs.existsSync(path.join(dir, "data/live/layerfeed/th.js")), "Thailand's insurgency is left to the Deep South feed");
assert.ok(!fs.existsSync(path.join(dir, "data/live/layerfeed/zz.js")), "a stale country file is removed");
assert.deepEqual(read("ki").items, [], "a country with news but nothing tagged gets an empty file, so the page's request never fails");
assert.equal(read("ki").cc, "ki");
const before = fs.readFileSync(path.join(dir, "data/live/layerfeed/ng.js"), "utf8").replace(/"asof":"[^"]+"/, "");
run();
assert.equal(fs.readFileSync(path.join(dir, "data/live/layerfeed/ng.js"), "utf8").replace(/"asof":"[^"]+"/, ""), before, "rebuilt the same");
// ---------- pins from the headline's own words (29 Dec 2026: Cuba had 10 pins on 549 reports) ----------
const root = path.resolve(new URL("..", import.meta.url).pathname);
fs.symlinkSync(path.join(root, "data/basemap"), path.join(dir, "data/basemap"));
fs.symlinkSync(path.join(root, "index.html"), path.join(dir, "index.html"));
const gazDir = path.join(dir, "gaz"); fs.mkdirSync(gazDir);
const town = (id, name, ascii, la, lo, code, a2, a1, pop) => [id, name, ascii, "", la, lo, "P", code, a2, "", a1, "", "", "", pop, "", "", "", ""].join("\t");
fs.writeFileSync(path.join(gazDir, "cities15000.txt"), [town(1, "Havana", "Havana", 23.133, -82.383, "PPLC", "CU", "02", 2163824), town(2, "Baracoa", "Baracoa", 20.347, -74.496, "PPLA2", "CU", "10", 48362),
  town(3, "Florida", "Florida", 21.526, -78.226, "PPLA2", "CU", "05", 53441), town(4, "Miami", "Miami", 25.774, -80.194, "PPLA2", "US", "FL", 5000000)].join("\n") + "\n");
execFileSync("zip", ["-qj", path.join(gazDir, "cities15000.zip"), path.join(gazDir, "cities15000.txt")]);
fs.writeFileSync(path.join(gazDir, "admin1CodesASCII.txt"), "US.FL\tFlorida\tFlorida\t4155751\nCU.05\tCamag\u00fcey\tCamaguey\t3566062\nCU.10\tGuant\u00e1namo Province\tGuantanamo Province\t3557685\n");
const at = (h) => new Date(Date.now() - h * 36e5).toISOString().slice(0, 16);
const cu = [["Floods in Baracoa", 1], ["Lawyer arrested in Florida", 2], ["Storm nears Florida, Camag\u00fcey", 3], ["Rain warning", 4], ["Lluvias en La Habana", 5], ["Held in Florida", 6]]
  .map(([t, h]) => ["cu", at(h), t, "", "Outlet", "https://c.cu/" + h, "", "", "", "flood"]);
for (let i = 0; i < 45; i++) cu.push(["cu", at(10), "River level " + i, "", "Outlet", "https://c.cu/r" + i, "", "", "", "flood"]);
cu.push(["cu", at(20), "Baracoa under water", "", "Outlet", "https://c.cu/old", "", "", "", "flood"]);
const days = {}; for (const r of cu) (days[r[1].slice(0, 10)] = days[r[1].slice(0, 10)] || []).push(r);
for (const f of fs.readdirSync(path.join(dir, "data/live/news-index"))) fs.rmSync(path.join(dir, "data/live/news-index", f));
for (const [d, rows] of Object.entries(days)) fs.writeFileSync(path.join(dir, "data/live/news-index", d + ".js"), "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(d) + "]=" + JSON.stringify(rows) + ";\n");
// the news job pinned a story about the U.S. state on the Cuban town before the rule: that pin is not kept
fs.writeFileSync(path.join(dir, "data/history/cu.js"), "window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST[\"cu\"]=" + JSON.stringify({ news: [{ link: "https://c.cu/6", geo: { n: "Florida", la: 21.526, lo: -78.226, p: "approx" } }] }) + ";\n");
execFileSync("node", [tool], { cwd: dir, encoding: "utf8", env: { ...process.env, ISSUE_SETS: path.join(dir, "sets.json"), LAYERFEED_GAZ: gazDir } });
const pin = (h) => { const i = read("cu").items.find((x) => x.u === "https://c.cu/" + h); return i && (i.g ? i.g[0] : null); };
assert.equal(pin(1), "Baracoa", "the headline names the town, and no history is needed");
assert.equal(pin(2), null, "Florida alone is the U.S. state, not the town in Camag\u00fcey");
assert.equal(pin(3), "Florida", "with its own province named it is the town");
assert.equal(pin(4), null, "no place named, no pin");
assert.equal(pin(5), "Havana", "La Habana is Havana");
assert.equal(pin(6), null, "an older pin on the wrong Florida is dropped");
assert.equal(pin("old"), "Baracoa", "past the 40 newest, a report that names a place is still kept");
assert.equal(read("cu").items.length, 41, "the 40 newest and the one placed older report");
// a pin from the news job stays once the story leaves the history file, and goes when the news job itself drops it (kept there with no geo)
const again = (news) => { fs.writeFileSync(path.join(dir, "data/history/cu.js"), "window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST[\"cu\"]=" + JSON.stringify({ news }) + ";\n");
  execFileSync("node", [tool], { cwd: dir, encoding: "utf8", env: { ...process.env, ISSUE_SETS: path.join(dir, "sets.json"), LAYERFEED_GAZ: gazDir } }); return pin(4); };
assert.equal(again([{ link: "https://c.cu/4", geo: { n: "Havana", la: 23.133, lo: -82.383, p: "approx" } }]), "Havana", "the news job read the summary and placed it");
assert.equal(again([]), "Havana", "out of the history file, the pin stays");
assert.equal(again([{ link: "https://c.cu/4" }]), null, "the news job took the pin off, so it does not come back");
fs.rmSync(dir, { recursive: true, force: true });
console.log("layer feed tests passed");
