// Unit test for which links get the "Leaving OSAP" card (assets/osap-leave.js): the country web endings and the named state
// outlets and platforms, with look-alike names and ordinary outlets left alone. No browser.
// Run: node tests/leave.test.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const L = require("../assets/osap-leave.js");

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

const flagged = {
  "https://www.globaltimes.cn/page/202612/1.shtml": "China", "http://english.news.cn/x": "China", "https://www.fmprc.gov.cn/": "China",
  "https://tass.ru/politika/1": "Russia", "https://ria.ru/x": "Russia", "https://xn--80aswg.xn--p1ai/": "Russia", "https://old.su/": "Russia",
  "https://www.presstv.ir/Detail/1": "Iran", "https://en.irna.ir/news/1": "Iran", "https://kcna.kp/en": "North Korea", "https://www.belta.by/": "Belarus",
  "https://sana.sy/en/": "Syria", "https://tass.com/world/1": "Russia", "https://www.rt.com/news/1/": "Russia", "https://news.cgtn.com/news/1": "China",
  "https://www.tehrantimes.com/news/1": "Iran", "https://en.mehrnews.com/news/1": "Iran", "https://weibo.com/u/1": "China", "https://news.rthk.hk/x": "China",
  "https://CGTN.COM/x": "China", "https://tass.com./x": "Russia", "https://2gis.ae/dubai": "Russia",
};
for (const [u, c] of Object.entries(flagged)) { const r = L.risk(u); ok(!!r && r.country === c, "flagged (" + c + "): " + u + (r ? " — " + r.why : "")); }

for (const u of ["https://www.bbc.com/news", "https://www.reuters.com/world/", "https://apnews.com/", "https://notrt.com/", "https://rt.com.example.org/",
  "https://tass.com.evil.net/", "https://cnn.com/", "https://www.scmp.com/news", "https://hongkongfp.com/", "https://charter97.org/", "https://example.org/ru",
  "https://web.archive.org/web/https://tass.ru/x", "https://osap.axiom-intelligence-systems.com/", "javascript:alert(1)", "mailto:a@b.cn", "", "not a url"])
  ok(L.risk(u) === null, "left alone: " + (u || "(empty)"));

ok(L.archived("https://tass.ru/a?b=1") === "https://web.archive.org/web/https://tass.ru/a?b=1", "the archived copy is the Wayback Machine's newest copy of the same address");
ok(Object.keys(L.HOSTS).every((h) => !L.ENDINGS[h.split(".").pop()]), "the named hosts list holds only names the web endings do not already catch");

console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
