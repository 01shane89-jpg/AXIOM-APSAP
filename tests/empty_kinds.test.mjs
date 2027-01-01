// Every empty screen says which kind of empty it is (owner 2026-12-25; assets/osap-empty.js why()).
// 1. The message itself: "none" only when every source was read recently, "down" for missing, failed, stale or half-read, "locked" for
//    a file outside the plan or signed out; the text is escaped.
// 2. A bare blank fails: a "No ...", "None ..." or "Nothing ..." message written straight into the markup, without why(), is refused
//    unless it is one of the older ones in tests/empty_kinds_baseline.json. That list only ever gets shorter: convert the
//    message, then `node tests/empty_kinds.test.mjs --write` drops it. --write never adds one.
// 3. Owner-only features (tools/locked.mjs) never use the message: their screens stay absent, with no word that they exist.
// Run from the repo root: node tests/empty_kinds.test.mjs
import fs from "node:fs";
import vm from "node:vm";
import { LOCKED_ASSETS, lockedData, lockedLive } from "../tools/locked.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const read = (p) => fs.readFileSync(p, "utf8");

/* ---------- 1. the message ---------- */
const win = { addEventListener() {} };
const doc = { createElement: () => ({}), head: { appendChild() {} }, addEventListener() {} };
vm.runInNewContext(read("assets/osap-empty.js"), { window: win, document: doc, Date, Math, location: {}, console });
const E = win.OSAP_EMPTY, NOW = Date.now(), min = (n) => new Date(NOW - n * 6e4).toISOString();
const kind = (h) => (/data-empty="(\w+)"/.exec(h) || [])[1];
const base = { what: "tsunami bulletin near Japan", topic: "Tsunami bulletins" };
const say = (o) => E.why({ ...base, ...o });
let h = say({ src: [{ name: "A", asof: min(5) }, { name: "B", asof: min(20) }] });
ok(kind(h) === "none" && /We looked and found nothing\./.test(h) && /Checked: A, B, up to /.test(h), "every source read: looked and found nothing, with what was checked");
ok(h.includes(min(20).slice(0, 16).replace("T", " ")), "the time given is the oldest read, not the newest");
h = say({ src: [{ name: "A", asof: min(5) }, { name: "B", ok: false, asof: min(5) }] });
ok(kind(h) === "down" && /We couldn(&#39;|')t look everywhere\./.test(h) && /Not checked: B\./.test(h), "one source failed: not all clear, and it is named");
h = say({ src: [{ name: "A", ok: false, asof: min(5) }] });
ok(kind(h) === "down" && /A could not be read/.test(h) && /does not mean nothing is happening/.test(h), "the only source failed: couldn't look");
h = say({ src: [{ name: "A", asof: min(3000) }] });
ok(kind(h) === "down" && /last good read of A was .*too long ago/.test(h), "a source read two days ago does not count as looking");
ok(kind(say({ src: [{ name: "A", asof: min(3000) }], maxMin: 4320 })) === "none", "unless that feed is a slow one");
ok(kind(say({ src: [{ name: "A" }] })) === "down" && kind(say({ src: [{ name: "A", asof: "rubbish" }] })) === "down", "a source with no time, or one nobody can read, is not counted as read");
ok(kind(say({})) === "down", "no source at all can never say nothing was found");
ok(kind(say({ cant: "No feed is set up." })) === "down", "a plain reason why nothing could be looked at");
win.OSAP_DATA = { ok: () => false, need: () => "full", dark: () => false };
h = say({ file: "data/live/x.js", src: [{ name: "A", asof: min(5) }] });
ok(kind(h) === "locked" && /Tsunami bulletins come with the Full plan/.test(h), "a file outside the plan: which plan has it");
win.OSAP_DATA.dark = () => true;
h = say({ file: "data/live/x.js" });
ok(kind(h) === "locked" && /Sign in to see it/.test(h), "signed out: sign in to see it");
delete win.OSAP_DATA;
ok(!/<img/.test(E.why({ what: "<img src=x>", src: [{ name: "<img src=y>", asof: min(1) }] })), "text and names are escaped");

/* ---------- 2. no bare blank ---------- */
const LOCKED = new Set(LOCKED_ASSETS);
const files = ["index.html", ...fs.readdirSync("assets").filter((f) => /^osap-.*\.js$/.test(f)).map((f) => "assets/" + f)].filter((f) => !LOCKED.has(f) && f !== "assets/osap-empty.js");
const BARE = [/>\s*(?:No|None|Nothing)\b(?! (?:thanks|longer))[^<"'`]{3,90}/g, /(?:textContent|innerHTML|innerText)\s*=\s*["'`](?:No|None|Nothing)\b[^<"'`]{3,90}/g];
export function bareIn(text) {
  const out = [];
  for (const re of BARE) for (const m of text.matchAll(re)) out.push(m[0].replace(/^(?:>|\w+\s*=\s*["'`])\s*/, "").replace(/\s+/g, " ").trim());
  return out;
}
ok(bareIn(`x.innerHTML = '<p class="obs">No flood warning near here.</p>'; y.textContent = "Nothing yet today";`).length === 2, "the check does catch a bare blank (planted)");
ok(bareIn(`x.innerHTML = window.OSAP_EMPTY.why({ what: "flood warning near here" });`).length === 0, "and leaves why() alone");
const BASE = "tests/empty_kinds_baseline.json", old = JSON.parse(read(BASE)), now = {}, fresh = [];
for (const f of files) {
  const found = [...new Set(bareIn(read(f)))].sort();
  for (const t of found) if (!(old[f] || []).includes(t)) fresh.push(f + ': "' + t + '"');
  const keep = found.filter((t) => (old[f] || []).includes(t));
  if (keep.length) now[f] = keep;
}
const count = (o) => Object.values(o).reduce((n, a) => n + a.length, 0);
if (process.argv.includes("--write")) fs.writeFileSync(BASE, JSON.stringify(now, null, 1) + "\n");
ok(!fresh.length, "no new bare blank: write it with OSAP_EMPTY.why() so it says which kind of empty it is" + (fresh.length ? "\n  " + fresh.join("\n  ") : ""));
console.log(`     ${count(now)} older messages still to convert${count(now) < count(old) ? ` (${count(old) - count(now)} fewer than listed: run with --write)` : ""}`);

/* ---------- 3. owner-only features stay unmentioned ---------- */
ok(LOCKED_ASSETS.filter((a) => fs.existsSync(a)).every((a) => !/OSAP_EMPTY\.why/.test(read(a))), "no owner-only app file uses the message");
const named = files.flatMap((f) => [...read(f).matchAll(/file: "((?:data|locked)\/[^"]+)"/g)].map((m) => m[1]));
const isLocked = (p) => /^locked\//.test(p) || !!lockedData(p) || !!lockedLive(p);
ok(isLocked("data/live/gnss/latest.json"), "an owner-only path is recognized (planted)");
ok(named.length > 10 && !named.some(isLocked), `none of the ${named.length} files named in a message is owner-only`);
ok(named.every((p) => fs.existsSync(p) || p.startsWith("data/live/")), "and each is a real file of the site");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
