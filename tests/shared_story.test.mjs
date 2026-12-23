// The story behind a shared link (tools/shared_story_lib.mjs, netlify/functions/osap-shared-story.mjs, rules shared-v1): the hashes
// equal the page's, the right story is found in the feed, the index and the sealed archive, and nothing else ever comes out.
// Run from the repo root: node tests/shared_story.test.mjs
import fs from "node:fs";
import * as S from "../tools/shared_story_lib.mjs";
import { sealDay, assetName } from "../tools/news_archive_lib.mjs";
import fn, { useDeps } from "../netlify/functions/osap-shared-story.mjs";
let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };

// the page's own copies of the hashing, cut out of the files that ship
const share = fs.readFileSync("assets/osap-share.js", "utf8"), cut = (n) => { const i = share.indexOf("  function " + n + "("); return share.slice(i, share.indexOf("\n  }", i) + 4); };
const page = new Function(cut("fnv") + cut("titleKey") + cut("urlKey") + cut("marks") + "return { titleKey, urlKey, marks };")();
const T = "Café owners' “strike” enters third day in Naha - Okinawa Times", U = "https://www.example.com/a/b/amp/?utm_source=x&z=1&a=2";
ok(page.titleKey(T) && page.titleKey(T) === S.titleKey(T), "headline hash: page and server agree");
ok(page.urlKey(U) === S.urlKey(U) && S.urlKey(U) === S.urlKey("https://example.com/a/b?a=2&z=1"), "article hash: page and server agree, tracking tags left out");
ok(S.titleKey("Too short") === "" && page.urlKey("javascript:alert(1)") === "" && S.urlKey("javascript:alert(1)") === "", "no hash for a short headline or an address that is not http");
const un = page.marks({ layer: "news", untr: true, title: "Thai report from Khaosod, not translated yet", url: U, ts: "2026-12-20T10:00" });
ok(un.t === "" && un.u && un.d === "2026-12-20", "an untranslated report's stand-in headline is never hashed");
const lk = page.marks({ layer: "sof", title: "One two three four five six", url: U, ts: "2026-12-20" });
ok(!lk.u && !lk.d, "a record that is not news gives no article hash or day");

const now = Date.parse("2026-12-23T12:00:00Z"), O = "https://o.test", A = "https://a.test";
const row = (cc, d, t, link, f = "", orig = t) => [cc, d, t, orig, "Test Outlet", link, "SECRET SUMMARY", f, "", ""];
const N1 = "Ferry service between islands resumes after storm damage", N2 = "Committee publishes hearing notes on port contract award", N3 = "Paid only outlet story about harbour works tender", N4 = "Archived story about bridge inspection results released";
const js = (d, rows) => `window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["${d}"]=${JSON.stringify(rows)};`;
const arc = sealDay("2026-11-02", [row("oki", "2026-11-02T01:00", N4, "https://example.com/bridge")], { kind: "news-index" }, new Date(now));
const files = {
  [O + "/data/live/news/oki.js"]: "window.ASAP_NEWS=" + JSON.stringify({ asof: "x", items: { oki: [{ title: "原題", title_en: N1 + " &amp; more", mt: "M", date: "2026-12-23T09:00", link: "https://example.com/ferry", outlet: "Test Outlet", summary: "SECRET SUMMARY", geo: { la: 1, lo: 2 } }] } }) + ";",
  [O + "/data/history/oki.js"]: 'window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST["oki"]=' + JSON.stringify({ news: [], social: [{ title: "Social post words that should never come out here", link: "https://x.test/1", date: "2026-12-22" }] }) + ";",
  [O + "/data/live/news-index/2026-12-20.js"]: js("2026-12-20", [row("jp", "2026-12-20T05:00", N2, "https://other.test/copy"), row("oki,jp", "2026-12-20T04:00", N2, "https://example.com/hearing", "g"), row("oki", "2026-12-20T03:00", N3, "https://nc.test/1", "n")]),
  [O + "/data/live/news-archive/manifest.json"]: JSON.stringify({ days: [{ d: "2026-11-02", sha256: arc.seal.sha256, tag: "newsarc-2026-11-02" }] }),
  [A + "/newsarc-2026-11-02/" + assetName("2026-11-02", "osap")]: arc.body,
};
let asked = [], down = false;
const fetchFile = async (u) => { asked.push(u); if (down) return new Response("no", { status: 503 }); return files[u] ? new Response(files[u]) : new Response("no", { status: 404 }); };
Object.assign(process.env, { OSAP_DATA_ORIGIN: O, OSAP_ARCHIVE_BASE: A, OSAP_COMMERCIAL: "true" });
const reset = () => { asked = []; useDeps({ fetchFile, now: () => now }); };
const logs = [], log = console.log;
const call = async (qs, ctx) => { console.log = (m) => logs.push(m); try { const r = await fn(new Request("https://osap.test/api/shared-story" + qs), ctx); return { s: r.status, j: await r.json() }; } finally { console.log = log; } };
reset();
let r = await call("?cc=oki&t=" + S.titleKey(N1 + " & more"));
ok(r.j.found && r.j.story.link === "https://example.com/ferry" && r.j.story.mt && r.j.story.title === N1 + " & more", "a link made before today's change (headline hash only) finds a story in the current feed");
ok(Object.keys(r.j.story).sort().join() === "date,link,mt,orig,outlet,state,title" && !JSON.stringify(r.j).includes("SECRET"), "only headline, outlet, date and the original's address are sent");
const n0 = asked.length; await call("?cc=oki&t=" + S.titleKey(N1 + " & more"));
ok(asked.length === n0, "the same link opened again is answered without reading the files again");
r = await call("?cc=oki&t=" + S.titleKey(N2) + "&d=2026-12-20");
ok(r.j.found && r.j.story.link === "https://example.com/hearing" && r.j.story.state, "gone from the feed: found in the news index by its day, the link's own country first");
r = await call("?cc=oki&u=" + S.urlKey("https://example.com/bridge") + "&d=2026-11-02");
ok(r.j.found && r.j.story.title === N4, "older than 30 days: found in the sealed archive");
r = await call("?cc=oki&t=" + S.titleKey(N3) + "&d=2026-12-20");
ok(!r.j.found && r.j.checked, "paid mode never returns a non-commercial outlet's story");
r = await call("?cc=oki&t=" + S.titleKey("Social post words that should never come out here"));
ok(!r.j.found, "a social post never comes out");
r = await call("?cc=oki&t=zzzz9999"); ok(r.s === 200 && !r.j.found && r.j.checked, "an unknown story: not found, and checked");
for (const q of ["", "?cc=oki", "?cc=../x&t=abc", "?t=abc", "?cc=oki&t=<script>"]) { r = await call(q); ok(r.s === 400, "refused: " + (q || "(nothing)")); }
r = await call("?cc=oki&t=abc", { geo: { country: { code: "IR" } } }); ok(r.s === 451, "refused in a place under embargo");
reset(); down = true; r = await call("?cc=oki&t=abc123"); down = false;
ok(!r.j.found && r.j.checked === false, "files that cannot be read: it does not claim the story is gone");
r = await call("?cc=oki&t=" + S.titleKey(N1 + " & more")); ok(r.j.found, "and it is not remembered as missing");
ok(!S.findRow([row("us", "2026-12-20", N1, "https://h.test/1")], { cc: "us", t: S.titleKey(N1), u: "", d: "" }, { hidden: ["us"] }), "a story filed only under a hidden area never comes out");
ok(!S.findRow([row("oki", "2026-12-20", N1, "javascript:alert(1)")], { cc: "oki", t: S.titleKey(N1), u: "", d: "" }, {}), "an address that is not http never comes out");
ok(logs.length && !logs.some((l) => /ferry|hearing|SECRET|http/i.test(l)), "logs hold counts only");
if (fails) { console.log(fails + " failed"); process.exit(1); }
console.log("all passed");
