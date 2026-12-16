// SITREP gap fixes (16 Dec 2026): legacy Chinese page encodings, honest user agent for The Guardian, new official feeds.
import assert from "node:assert/strict";
import fs from "node:fs";
import { charsetOf } from "../tools/feedparse.mjs";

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
console.log("news gap source tests passed");
