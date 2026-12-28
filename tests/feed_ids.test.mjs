// Feed addresses stay out of the published files and the job logs (tools/feed_ids.mjs): every listed feed has its own id, the
// jobs' source lines carry it in place of the address, and the quiet-source memory survives the change of key.
import assert from "node:assert/strict";
import fs from "node:fs";
import { listedFeeds, feedId, publicSource, migrateSeen } from "../tools/feed_ids.mjs";
import { updateSeen, sourceKey } from "../tools/health_lib.mjs";
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; };

const ids = JSON.parse(fs.readFileSync("tools/feed_ids.json", "utf8")), feeds = listedFeeds();
const missing = feeds.filter((f) => !Object.hasOwn(ids, f.url));
ok(feeds.length > 2000 && !missing.length, `${missing.length} listed feeds have no id: run "node tools/feed_ids.mjs" and commit tools/feed_ids.json (${missing.slice(0, 3).map((f) => f.name).join(", ")})`);
ok(new Set(Object.values(ids)).size === Object.keys(ids).length, "no two feeds share an id");
ok(Object.values(ids).every((i) => /^[a-z0-9]{5}$/.test(i)), "ids are five letters or digits");

const u = feeds[0].url, real = feeds.find((f) => !/bing\.com/.test(f.url)), line = publicSource({ cc: "fr", source: "Outlet", url: real.url, ok: true, n: 3 }, "fr");
ok(line.fid === ids[real.url] && !("url" in line) && line.source === "Outlet" && line.n === 3 && !line.search, "a source line has the id, not the address");
const s = publicSource({ cc: "us", st: "TX", source: "Bing News search", url: "https://www.bing.com/news/search?q=planted&format=rss", ok: true, n: 1 }, "us-tx");
ok(s.fid === "search-us-tx" && s.search === true && !JSON.stringify(s).includes("planted"), "a search made up in the run is named by place");
ok(feedId("https://planted.example/rss", "zz") === "unlisted-zz", "a feed with no id yet never falls back to its address");
ok(JSON.stringify(publicSource({ id: "news", ok: true })) === '{"id":"news","ok":true}', "a line with no address is unchanged");

const old = { ["news|" + u]: { f: "news", first: "2026-12-01", item: "2026-12-20" }, "news|https://gone.example/rss": { f: "news" }, "warnings|https://agency.example/cap": { f: "warnings" }, "social|x|th": { f: "social" } };
const now = migrateSeen(old);
ok(now["news|" + ids[u]].item === "2026-12-20" && Object.keys(now).length === 3 && now["warnings|https://agency.example/cap"] && now["social|x|th"], "the memory moves to the id; a dropped feed is forgotten; other feeds keep their keys");
ok(sourceKey("news", { fid: ids[u], url: "https://x" }) === "news|" + ids[u], "health keys a source by its id");
const up = updateSeen(now, [{ feed: "news", sources: [{ cc: "xx", source: "A", fid: ids[u], ok: true, n: 1 }] }], "2026-12-28");
ok(up.seen["news|" + ids[u]].first === "2026-12-01" && up.seen["news|" + ids[u]].item === "2026-12-28", "and goes on under it");

// the jobs that publish or log a source line do it through the helper
for (const [f, re] of [["refresh_news", /sources: status(?![^\n]*\.map\(pub\))/], ["refresh_topics", /sources: status(?!\.map\(\(s\) => publicSource)/], ["refresh_deepsouth", /sources: status(?!\.map\(\(s\) => publicSource)/]])
  ok(!re.test(fs.readFileSync(`tools/${f}.mjs`, "utf8")), `tools/${f}.mjs writes source lines without feed addresses`);
ok(!/log\([^\n]*(hostOf|\.f\.url\))[^\n]*failed/.test(fs.readFileSync("tools/flash_news.mjs", "utf8").replace(/feedId\(s\.f\.url, s\.f\.cc\)/g, "")), "the fast lane logs a failing feed by id");
console.log(`feed_ids: ok (${n} checks, ${Object.keys(ids).length} feeds)`);
