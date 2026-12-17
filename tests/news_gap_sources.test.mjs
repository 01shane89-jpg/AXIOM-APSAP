// SITREP gap fixes (16 Dec 2026): legacy Chinese page encodings, honest user agent for The Guardian, new official feeds.
import assert from "node:assert/strict";
import fs from "node:fs";
import { charsetOf } from "../tools/feedparse.mjs";
import { ADAPTERS, ADAPTER_V } from "../tools/news_adapters.mjs";

const b = (s) => Buffer.from(s, "latin1");
assert.equal(charsetOf("text/html; charset=gb2312", b("")), "gb18030");
assert.equal(charsetOf("text/html; charset=GBK", b("")), "gb18030");
assert.equal(charsetOf("text/html", b('<html><head><meta charset="gb2312">')), "gb18030");
assert.equal(charsetOf("text/html", b('<meta http-equiv="Content-Type" content="text/html; charset=big5">')), "big5");
assert.equal(charsetOf("application/rss+xml; charset=utf-8", b("")), "utf-8");
assert.equal(charsetOf("text/xml; charset=ISO-8859-1", b("")), "utf-8");   // unchanged from before: everything else read as UTF-8
assert.equal(charsetOf(null, b("<rss>")), "utf-8");
// "台湾" in GBK decodes with the chosen decoder
assert.equal(new TextDecoder(charsetOf("text/html; charset=gb2312", b(""))).decode(Buffer.from([0xcc, 0xa8, 0xcd, 0xe5])), "台湾");

const { feeds } = JSON.parse(fs.readFileSync("tools/news_feeds.json", "utf8"));
const by = (o) => feeds.find((f) => f.outlet === o);
for (const o of ["Taiwan Affairs Office (press conferences)", "Taiwan Affairs Office (statements)", "PLA Eastern Theater Command (China Military Online)"]) {
  const f = by(o); assert.ok(f, o); assert.equal(f.cc, "tw"); assert.equal(f.tier, "official"); assert.ok(f.html && f.match);
}
const mod = by("Ministry of National Defense of China (spokesperson)");
assert.deepEqual(mod.covers, ["cn", "tw"]);
assert.ok(new RegExp(mod.cover_titles.tw).test("国防部新闻发言人陈曦就赖清德发表所谓“双十”讲话答记者问"));
assert.ok(!new RegExp(mod.cover_titles.tw).test("国防部新闻发言人蒋斌就日本政要参拜靖国神社答记者问"));
assert.ok(new RegExp(by("PLA Eastern Theater Command (China Military Online)").title_has).test("东部战区新闻发言人发表谈话"));
assert.ok(!new RegExp(by("PLA Eastern Theater Command (China Military Online)").title_has).test("西部战区搭建无人运输保障体系"));
// date_from_link reads the TAO link's day, so a pinned 2020 item is not dated today
const dl = /\/t(20\d\d)(\d\d)(\d\d)_\d+\.s?html?$/.exec("https://www.gwytb.gov.cn/xwdt/xwfb/wyly/202012/t20201218_12312596.htm");
assert.deepEqual(dl.slice(1), ["2020", "12", "18"]);
assert.ok(new RegExp(by("Taiwan Affairs Office (statements)").match).test("https://www.gwytb.gov.cn/xwdt/xwfb/wyly/202612/t20261216_12830310.htm"));

// The Guardian gets the plain user agent in both fetchers; other hosts keep theirs
for (const f of ["tools/refresh_news.mjs", "tools/refresh_conflicts.mjs"]) {
  const t = fs.readFileSync(f, "utf8");
  assert.match(t, /theguardian\\\.com\$\/i/, f);
  assert.match(t, /"user-agent": uaFor\(url\)/, f);
}
const cf = JSON.parse(fs.readFileSync("tools/conflicts.json", "utf8"));
const iran = (cf.conflicts || cf).find((c) => c.id === "iran-war");
assert.ok(iran.feeds.some((f) => f.url === "https://www.dvidshub.net/rss/unit/72"), "CENTCOM via DVIDS");
const etc = by("PLA Eastern Theater Command (China Military Online)");
assert.equal("东部战区陆军某陆航旅紧贴实战锻造全域制胜精兵 多媒体稿件，阅读全文约需 3 分钟  06:16".replace(new RegExp(etc.title_cut), "").trim(), "东部战区陆军某陆航旅紧贴实战锻造全域制胜精兵");
assert.equal("国防部新闻发言人蒋斌就日本政要参拜靖国神社答记者问  17:38".replace(new RegExp(mod.title_cut), "").trim(), "国防部新闻发言人蒋斌就日本政要参拜靖国神社答记者问");
// Taiwan MND daily page: zones named in the statement and the ministry's track map are kept (v3)
const page = '<main><p>1.Date： 6 a.m. Dec. 15 (Tue.) to 6 a.m. Dec. 16 (Wed.) (UTC+8)</p><p>2.PLA activities： 2 sorties of PLA aircraft, 7 PLAN ships and 1 official ship operating around Taiwan were detected as of 6 a.m. (UTC+8) today. 2 out of 2 sorties entered Taiwan’s southwestern ADIZ.</p><p>Keywords：</p>'
  + '<img src="/NewUpload/202612/1151216_PLA_air_activities_in_the_vicinity_of_Taiwan_105482.jpg"></main>';
const d = ADAPTERS["mnd-pla"](page);
assert.equal(ADAPTER_V["mnd-pla"], 3);
assert.deepEqual([d.counts.aircraft, d.counts.adiz, d.counts.ships, d.counts.official], [2, 2, 7, 1]);
assert.deepEqual(d.counts.zones, ["southwestern ADIZ"]);
assert.equal(d.counts.map, "https://www.mnd.gov.tw/NewUpload/202612/1151216_PLA_air_activities_in_the_vicinity_of_Taiwan_105482.jpg");
console.log("news gap source tests passed");

// SITREP gap 17 Dec 2026: the feed reader (tools/news_fetch.mjs getFeed) read TAO pages as UTF-8, so all 8 of its 16 Dec posts
// came out as mojibake and the relevance check dropped them; it now decodes by charset too, and TAO posts skip the word lists
// (an official cross-strait body: "台独势力胆敢铤而走险，必遭迎头痛击" matched no relevance word)
{
  const { decodeBody } = await import("../tools/news_fetch.mjs");
  const gbk = Buffer.from([0xb9, 0xfa, 0xcc, 0xa8, 0xb0, 0xec]);   // 国台办 in GBK
  assert.equal(decodeBody("text/html; charset=gb2312", gbk), "国台办");
  assert.equal(decodeBody("text/html", Buffer.concat([Buffer.from('<meta charset="gb2312">', "latin1"), gbk])).slice(-3), "国台办");
  assert.equal(decodeBody("application/rss+xml; charset=utf-8", Buffer.from("台灣 news", "utf8")), "台灣 news");
  assert.equal(decodeBody(null, Buffer.from("\ufeff<rss>", "utf8")), "<rss>");   // a UTF-8 byte-order mark is dropped, as r.text() did
  for (const o of ["Taiwan Affairs Office (press conferences)", "Taiwan Affairs Office (statements)"]) assert.equal(by(o).relevance, "exempt", o);
}
