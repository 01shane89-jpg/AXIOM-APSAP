// Item dates for news (tools/news_date.mjs): time-zone fixes and no item dated in the future (16 Nov 2026 quality check:
// Thai PBS, Tuoi Tre, Al Ghad, Jordan News, The Jerusalem Post, LANA, Yemen Online wrote local time as UTC or with no zone,
// so items showed up to 5 h ahead, e.g. "1730Z" at 15:00Z). Run: node tests/news_date.test.mjs
import { itemDate, firstItems } from "../tools/news_date.mjs";
import { linkDay, parseList } from "../tools/feedparse.mjs";
import fs from "node:fs";
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const NOW = Date.parse("2026-11-16T15:07:00Z");
let r = itemDate("Mon, 16 Nov 2026 22:06:27", { clock: "+07:00" }, undefined, NOW);
ok(r.date === "2026-11-16T15:06" && !r.seen, "Thai PBS local time with no zone, clock +07:00: 22:06 local is 15:06Z (" + r.date + ")");
r = itemDate("11/16/2026 8:36:00 PM", { clock: "+07:00" }, undefined, NOW);
ok(r.date === "2026-11-16T13:36", "Tuoi Tre US-style local time: 8:36 PM local is 13:36Z (" + r.date + ")");
r = itemDate("Mon, 16 Nov 2026 17:58:20 GMT", { clock: "+03:00" }, undefined, NOW);
ok(r.date === "2026-11-16T14:58", "Al Ghad labels local time GMT: read at +03:00 (" + r.date + ")");
r = itemDate("2026-11-16 16:43:20", { tz: "+02:00" }, undefined, NOW);
ok(r.date === "2026-11-16T14:43", "a zone-less ISO date with tz +02:00 (" + r.date + ")");
r = itemDate("Mon, 16 Nov 2026 13:02:06 GMT", {}, undefined, NOW);
ok(r.date === "2026-11-16T13:02" && !r.seen, "a correct UTC date is kept (" + r.date + ")");
r = itemDate("Mon, 16 Nov 2026 15:20:00 GMT", {}, undefined, NOW);
ok(r.date === "2026-11-16T15:20" && !r.seen, "13 minutes ahead (clock skew) is kept");
r = itemDate("Mon, 30 Nov 2026 11:00:00 GMT", {}, undefined, NOW);
ok(r.date === "2026-11-16T15:07" && r.seen, "a date two weeks ahead (scheduled post) gets the run time, marked as seen (" + r.date + ")");
r = itemDate("Mon, 16 Nov 2026 22:06:27", {}, "2026-11-16T14:52", NOW);
ok(r.date === "2026-11-16T14:52" && r.seen, "a future date falls back to when OSAP first saw the item (" + r.date + ")");
r = itemDate("Mon, 16 Nov 2026 22:06:27", {}, "2026-11-16T22:06", NOW);
ok(r.date === "2026-11-16T15:07" && r.seen, "a future time saved by an older run is not reused (" + r.date + ")");
r = itemDate("", {}, undefined, NOW);
ok(r.date === "2026-11-16T15:07" && r.seen, "an undated item gets the run time");
// the seven outlets found on 16 Nov carry their offsets
const F = JSON.parse(fs.readFileSync(new URL("../tools/news_feeds.json", import.meta.url), "utf8"));
const all = JSON.stringify(F);
for (const [u, c] of [["news.thaipbs.or.th/rss/news", "+07:00"], ["tuoitre.vn/rss", "+07:00"], ["alghad.com/rss", "+03:00"], ["jordannews.jo/rss", "+03:00"],
  ["jpost.com/rss/rssfeedsfrontpage", "+02:00"], ["lana.gov.ly/rss/ar/", "+02:00"], ["yemenonline.info/feed", "+03:00"]])
  ok(new RegExp('"url":"https://(www\\.)?' + u.replace(/[.?/]/g, "\\$&") + '[^"]*"[^}]*"clock":"' + c.replace("+", "\\+") + '"').test(all), u + " reads its dates at " + c);
// which items of a long feed are read
const day = (d) => ({ date: "2026-12-" + String(d).padStart(2, "0") }), days = (l) => l.map((i) => i.date.slice(8)).join();
ok(days(firstItems([1, 2, 3, 4, 5].map(day), 2)) === "05,04", "a feed that lists its items oldest first (IranWire) gives its newest");
ok(days(firstItems([5, 3, 4, 1, 2].map(day), 3)) === "05,03,04", "a feed with its newest item near the top keeps the outlet's own order");
ok(days(firstItems([day(1), { date: "" }, day(3)], 2)) === "01,", "undated items: order left alone");
ok(firstItems([day(1), day(2)], 25).length === 2, "a short feed is read whole");
// a day in the article's address is that article's date; the day printed beside the link can be the next item's
ok(linkDay("https://x.example/en/2026/12/19/19627.html") === "2026-12-19" && linkDay("https://x.example/2026/12/story") === "" && linkDay("https://x.example/2026/19/12/a") === "", "the day in an article's address");
ok(parseList('<a href="/en/2026/12/19/1.html">Embassy takes part in conference</a> 23/12/2026', "https://x.example/", "^/en/20")[0].date === "2026-12-19", "a list page's item takes the day in its own address");
{
  const web = F.feeds.filter((f) => f.html && /Mothership|Foroyaa|BioBio|Turkmenistan Today|Sahara Press Service/.test(f.outlet)), hit = { Mothership: "/2026/12/man-arrested-cleaver-pioneer/", Foroyaa: "https://foroyaa.net/article/groundnut-buying-starts-in-north-bank-region",
    BioBioChile: "https://www.biobiochile.cl/noticias/nacional/region-del-bio-bio/2026/12/25/a-b.shtml", "Turkmenistan Today": "/en/post/50826/president-met", "Sahara Press Service (Polisario)": "/en/2026/12/19/19627.html" };
  ok(web.length === 5 && web.every((f) => new RegExp(f.match, "i").test(hit[f.outlet]) && !new RegExp(f.match, "i").test("/about/")), "outlets read from their front page match their own article links and nothing else");
}
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
