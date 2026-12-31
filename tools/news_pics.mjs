// News pictures: the outlet's own picture for a story, kept as a link to the outlet's copy (never downloaded or re-hosted).
// ogImage(url) reads the first 96 KB of the article page for its og:image / twitter:image (8 s timeout, the job's own honest
// user agent, no proxy, no retry past a refusal: a page that answers 401/403 simply has no picture here).
// The picture cache (data/live/news-pics.json, { link: [img, "YYYY-MM-DD"] }) remembers each page read, with or without a
// picture, so a page is read once rather than every hour: found pictures are kept 30 days, misses 2 days, then read again.
// Used by tools/refresh_news.mjs (country news) and tools/world_pictures.mjs (the World list).
import fs from "node:fs";
import { pageDate } from "./news_pagedate.mjs";
import { pool } from "./pool.mjs";
import { clientFor } from "./client_name.mjs";
import { cleanPic } from "./pic_link.mjs";

export const PICS = process.env.NEWS_PICS || "data/live/news-pics.json";
const KEEP_HIT = 30, KEEP_MISS = 2, MAX = 40000;
export const okPic = (u) => typeof u === "string" && /^https:\/\/[^\s<>"']{8,600}$/i.test(u);

// What an article page's head gives (its first 96 KB, up to </head>): { img, date } (date: tools/news_pagedate.mjs pageDate),
// or empty strings when it cannot be read. One read per link a run, shared by the picture and the publication date; only the
// two short answers are kept, never the page.
const pages = new Map();
export function readPage(url) {
  if (!pages.has(url)) pages.set(url, fetchHead(url).then((html) => ({ img: pageImage(html), date: pageDate(html) })));
  return pages.get(url);
}
async function fetchHead(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: "follow", headers: { "user-agent": clientFor(url), accept: "text/html" } });
    if (!r.ok || !r.body) return "";
    const rd = r.body.getReader(), dec = new TextDecoder(); let html = "", n = 0;
    while (n < 98304) { const { done, value } = await rd.read(); if (done) break; n += value.length; html += dec.decode(value, { stream: true }); if (/<\/head>/i.test(html)) break; }
    try { await rd.cancel(); } catch (e) {}
    return html;
  } catch (e) { return ""; } finally { clearTimeout(t); }
}
export async function ogImage(url) { return (await readPage(url)).img; }
// the og:image (or twitter:image) a page's head names, in either attribute order, https only
export function pageImage(html) {
  const m = String(html).match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["'][^>]*content=["']([^"']+)["']/i) ||
    String(html).match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["']/i);
  const u = m ? cleanPic(m[1].replace(/&amp;/g, "&").trim()) : "";
  return okPic(u) ? u : "";
}

// An outlet's site-wide share card (the same og:image on every page, e.g. a "Social Share Card" logo) is not a picture of the
// story: one picture address on min or more different articles is taken off all of them, so each falls back to no picture
// rather than the same one on every headline (QA note 19 Dec 2026: "It is using the same picture for every news headline").
// Returns the number of items whose picture was taken off. index.html sharedPics applies the same rule to stored history.
export function dropSharedPics(list, min = 3) {
  const by = new Map();
  for (const i of list) if (i && i.img && i.link) { if (!by.has(i.img)) by.set(i.img, new Set()); by.get(i.img).add(i.link); }
  let n = 0;
  for (const i of list) if (i && i.img && (by.get(i.img) || new Set()).size >= min) { delete i.img; n++; }
  return n;
}

export function loadPics(file = PICS) {
  try { return new Map(Object.entries(JSON.parse(fs.readFileSync(file, "utf8"))).map(([k, e]) => [k, Array.isArray(e) ? [cleanPic(e[0]), ...e.slice(1)] : e])); } catch (e) { return new Map(); }
}
// the cached answer for a link: the picture, "" for a recent miss (do not read again yet), or undefined (not known or stale)
export function cachedPic(cache, link, today = new Date()) {
  const e = cache.get(link); if (!Array.isArray(e)) return undefined;
  const age = (today - Date.parse(e[1] + "T00:00Z")) / 864e5;
  if (e[0] ? age > KEEP_HIT : age > KEEP_MISS) return undefined;
  return e[0] || "";
}
export function savePics(cache, file = PICS, today = new Date()) {
  const rows = [...cache.entries()].filter(([, e]) => Array.isArray(e) && (today - Date.parse(e[1] + "T00:00Z")) / 864e5 <= (e[0] ? KEEP_HIT : KEEP_MISS))
    .sort((a, b) => (b[1][1] > a[1][1] ? 1 : b[1][1] < a[1][1] ? -1 : 0)).slice(0, MAX);
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries(rows)));
  return rows.length;
}
// read the pages of these items (each { link, img? }) that have no picture yet, newest first, at most max pages, 16 at a time;
// a picture found or a miss goes into the cache. No page is started after until (tools/pool.mjs); those wait for the next run.
// Returns { cached, read, found }.
export async function fillPics(list, cache, max, today = new Date(), until = Infinity) {
  const day = today.toISOString().slice(0, 10);
  let cached = 0, found = 0;
  const lack = [...new Set(list.filter((i) => i && !i.img && /^https:\/\//.test(i.link || "")))];
  const todo = [];
  for (const i of lack) { const c = cachedPic(cache, i.link, today); if (c) { i.img = c; cached++; } else if (c === undefined) todo.push(i); }
  const need = todo.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0)).slice(0, max);
  const read = await pool(need, 16, async (i) => { const u = await ogImage(i.link); cache.set(i.link, [u || "", day]); if (u) { i.img = u; found++; } }, until);
  return { cached, read, found };
}
