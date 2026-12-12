// The original one tap away on every screen (Shane's 11 Dec 2026 brief rule). Static check over the page and every script in
// assets/: each place that writes a translated headline into the page (an item's title_en, a news-index row's English r[2]
// beside its original r[3], a record's title) must also give its original, through OSAP_ORIG (assets/osap-orig.js) or its own
// original line, within the same statement. A new screen that shows a translated headline with no original fails here.
// Uses that never show the headline (word matching, sorting, issue titles, symbol picks) are listed in NOT_SHOWN with why.
import fs from "node:fs";
import assert from "node:assert/strict";

const FILES = ["index.html", ...fs.readdirSync("assets").filter((f) => f.endsWith(".js")).map((f) => "assets/" + f)];
// a headline written out: esc(...) of a translated title, or a display object's title field taken from title_en
const SHOWN = [
  /esc\([^)]*\btitle_en\b/,                          // esc(i.title_en || i.title)
  /esc\(titleOf\(/,                                  // analyst
  /esc\(r\[2\] \|\| r\[3\]\)/,                       // a news-index row: English, else original
  /\br\[5\] \|\| r\[4\]/,                            // a seen-it story line: English, else original
  /\b(?:title|t): (?:txt\()?\w+\.title_en \|\| \w+\.title\b/,   // a display row built from an item
  /\bvar t = \w+\.title_en \|\| \w+\.title\b/,          // a headline line built from an item
];
// lines that use a translated title without showing it as a headline
const NOT_SHOWN = [
  [/toLowerCase\(\)|encodeURIComponent|\.test\(|words\(|classify\(|textOf|function text\(|function title\(/, "matching, sorting or an issue title"],
  [/title="' \+ esc\(\(x\.title_en/, "a tooltip on a link labelled by the outlet's name (assets/osap-conflicts.js), the headline is not shown"],
  [/osap-cf-iran|osap-space/, "map data, not a headline line"],
];
// the original given: the helper, or the screen's own original line (osap-conflicts.js writes orig under the headline)
const GIVES = /OSAP_ORIG|origOf\(|\borig\b/;

const bad = [];
for (const f of FILES) {
  const lines = fs.readFileSync(f, "utf8").split("\n");
  lines.forEach((ln, k) => {
    if (!SHOWN.some((re) => re.test(ln))) return;
    if (NOT_SHOWN.some(([re]) => re.test(ln) || re.test(f))) return;
    const near = lines.slice(Math.max(0, k - 1), k + 6).join("\n");
    if (!GIVES.test(near)) bad.push(f + ":" + (k + 1) + "  " + ln.trim().slice(0, 140));
  });
}
assert.deepEqual(bad, [], "translated headlines shown with no original one tap away:\n" + bad.join("\n"));
console.log("ok - every translated headline in " + FILES.length + " files has its original one tap away");

// the helper: escaped, nothing when there is no original or it is the English, the item form only for a real translation
globalThis.window = {};
await import("../assets/osap-orig.js");
const O = globalThis.window.OSAP_ORIG;
assert.equal(O.html("", "th", "x"), "");
assert.equal(O.html("Same", "", "Same"), "");
const h = O.html('<img src=x onerror="alert(1)">ВСУ', "ru", "Ukrainian Armed Forces");
assert.match(h, /^<details class="oorig" data-orig="1"><summary>Original<\/summary><span class="oorig-t" lang="ru" dir="auto">/);
assert.doesNotMatch(h, /<img/);
assert.equal(O.ofItem({ title: "ВСУ", title_en: "Ukrainian Armed Forces", lang: "ru" }).includes("ВСУ"), true);
assert.equal(O.ofItem({ title: "Same", title_en: "Same", lang: "ru" }), "");
assert.equal(O.ofItem({ title: "An English headline", title_en: "An English headline!", lang: "en" }), "");
assert.equal(O.ofItem({ title: "ВСУ", lang: "ru" }), "", "no English shown: the original is the headline already");
console.log("ok - OSAP_ORIG gives an escaped Original toggle only for a real translation");
