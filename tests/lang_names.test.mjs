// Every language a news feed is tagged with has an English name in index.html (LANGN). A missing one showed readers its code:
// "fr report from Le Nouvelliste, not translated yet" (found 27 Dec 2026 in a customer walk of the Area report).
// Run from the repo root: node tests/lang_names.test.mjs
import { readFileSync } from "node:fs";
const html = readFileSync("index.html", "utf8"), m = /var LANGN = (\{[\s\S]*?\});/.exec(html);
if (!m) { console.log("FAIL LANGN not found in index.html"); process.exit(1); }
const names = new Function("return " + m[1])();
const langs = new Set(), walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === "object") { if (typeof v.lang === "string" && v.url) langs.add(v.lang); Object.values(v).forEach(walk); } };
walk(JSON.parse(readFileSync("tools/news_feeds.json", "utf8")));
let fails = 0; const ok = (c, t) => { console.log((c ? "PASS " : "FAIL ") + t); if (!c) fails++; };
ok(langs.size > 40, "read the feed list (" + langs.size + " languages)");
const missing = [...langs].filter((l) => !/^en\b/i.test(l) && !names[l]);
ok(!missing.length, "every feed language has a name" + (missing.length ? "; missing: " + missing.join(", ") : ""));
ok(names.fr === "French" && names.th === "Thai", "names are English words");
console.log(fails ? fails + " FAILED" : "ALL PASSED"); process.exit(fails ? 1 : 0);
