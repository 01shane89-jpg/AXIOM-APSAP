// Short ids for news feed addresses. The published files (data/live/news.js "sources", topics.js, deepsouth.js, source-seen.json)
// and the job logs name a feed by this id, never by its address, so the exact list of what OSAP reads is not printed in public.
// An outlet's name still stands beside each headline: that is attribution and stays.
//   tools/feed_ids.json   { "<address>": "<id>" }, ids are random (an id cannot be worked out from a guessed address). It belongs
//                         wherever the feed lists are kept: it moves with them.
//   node tools/feed_ids.mjs            give every listed feed that has no id one (run after adding a feed)
//   node tools/feed_ids.mjs k3f2a ...  which feed is this? (for reading a job log)
import fs from "node:fs";
import { randomInt } from "node:crypto";
import { pathToFileURL } from "node:url";

const FILE = new URL("./feed_ids.json", import.meta.url);
const read = (f) => JSON.parse(fs.readFileSync(new URL("./" + f, import.meta.url), "utf8"));
/** every feed the news, topic, Deep South, fact-check and cyber jobs read -> [{ url, name, cc }] */
export function listedFeeds() {
  const out = [];
  for (const f of read("news_feeds.json").feeds) out.push({ url: f.url, name: f.outlet, cc: f.cc });
  for (const f of read("deepsouth_feeds.json").feeds) out.push({ url: f.url, name: f.outlet, cc: "th" });
  for (const t of read("topics.json").topics) for (const f of t.feeds || []) out.push({ url: f.url, name: f.name, cc: t.id });
  for (const f of read("factcheck_feeds.json").feeds) for (const u of [f.url, ...(f.alt || [])]) out.push({ url: u, name: f.name, cc: f.cc });
  { const c = read("cyber_sources.json"); for (const f of c.feeds) out.push({ url: f.url, name: f.name, cc: "cyber" }); }
  return out;
}
let ids = {};
try { ids = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { console.error("feed ids unreadable: feeds are listed without one (" + e.code + ")"); }
/** the id of a feed address; a search made up during the run and a feed with no id yet are named by kind and place */
export function feedId(url, where) {
  if (Object.hasOwn(ids, url)) return ids[url];
  return (/^https:\/\/www\.bing\.com\/news\/search/.test(url || "") ? "search" : "unlisted") + (where ? "-" + where : "");
}
/** a source line as it is published: its id in place of its address */
export function publicSource(s, where) {
  const { url, ...rest } = s;
  if (!url) return rest;
  return { ...rest, fid: feedId(url, where), ...(/^https:\/\/www\.bing\.com\/news\/search/.test(url) ? { search: true } : {}) };
}
/** source-seen.json keys written before ids ("news|https://...") -> the same memory under the id; other feeds' keys stay */
export function migrateSeen(seen) {
  const out = {};
  for (const [k, o] of Object.entries(seen || {})) {
    const m = /^(news|topics|deepsouth)\|(https?:.*)$/.exec(k);
    if (!m) { out[k] = o; continue; }
    if (Object.hasOwn(ids, m[2])) out[m[1] + "|" + ids[m[2]]] = o;   // an address no list holds any more is forgotten
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const feeds = listedFeeds(), ask = process.argv.slice(2);
  if (ask.length) {
    for (const a of ask) { const f = feeds.find((x) => ids[x.url] === a); console.log(a, f ? `${f.cc} ${f.name} ${f.url}` : "not a listed feed"); }
  } else {
    const used = new Set(Object.values(ids)), abc = "abcdefghijkmnpqrstuvwxyz23456789"; let n = 0;
    for (const { url } of feeds) if (!Object.hasOwn(ids, url)) {
      let id; do id = Array.from({ length: 5 }, () => abc[randomInt(abc.length)]).join(""); while (used.has(id));
      used.add(id); ids[url] = id; n++;
    }
    const keys = Object.keys(ids).sort();
    fs.writeFileSync(FILE, "{\n" + keys.map((k) => JSON.stringify(k) + ": " + JSON.stringify(ids[k])).join(",\n") + "\n}\n");
    console.log(`${n} feeds given an id, ${keys.length} in the list`);
  }
}
