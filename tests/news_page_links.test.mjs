// Outlets read from a web page (tools/news_feeds.json "html"): the pattern must know the links the outlet uses today, and a page with no
// such link must be listed as failed, not "ok, 0 items" (tools/refresh_news.mjs). No network. Usage: node tests/news_page_links.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseList } from "../tools/feedparse.mjs";

const cfg = JSON.parse(fs.readFileSync(new URL("../tools/news_feeds.json", import.meta.url), "utf8")), feeds = cfg.feeds || Object.values(cfg).find(Array.isArray);
for (const f of feeds.filter((x) => x.html)) assert.ok(f.match && new RegExp(f.match, "i"), f.outlet + ": a web page source needs a link pattern");

// Al Ittihad: its links lost the site's address some time before 26 Dec 2026, and the time printed with a headline is not part of it
const f = feeds.find((x) => x.outlet === "Al Ittihad");
const page = '<a href="/news/الإمارات/4714201/رئيس"><h3>رئيس الدولة يبحث هاتفياً تعزيز التعاون</h3></a><a href="https://www.aletihad.ae/news/عربي-ودولي/4714202/وفاة">أكثر من 7 آلاف وفاة جراء إيبولا في الكونغو اليوم 17:19</a><a href="/news/الرياضي/4714203/كرة">خبر رياضي</a>';
const got = parseList(page, f.url, f.match).map((i) => ({ ...i, title: i.title.replace(new RegExp(f.title_cut), "").trim() }));
assert.deepEqual(got.map((i) => i.title), ["رئيس الدولة يبحث هاتفياً تعزيز التعاون", "أكثر من 7 آلاف وفاة جراء إيبولا في الكونغو"]);
assert.ok(got.every((i) => i.link.startsWith("https://www.aletihad.ae/news/")));

const src = fs.readFileSync(new URL("../tools/refresh_news.mjs", import.meta.url), "utf8");
assert.match(src, /if \(f\.html && !found\.length\) throw new Error\(/, "a page with no story link must fail, not read as ok with nothing");
console.log("news_page_links: ok");
