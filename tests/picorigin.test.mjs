// Where this picture ran before (assets/osap-picorigin.js, tools/prints_reuse.mjs rules reuse-v1): the dates a picture's web
// address carries, the age against the story, what a picture group says about a story, and the print job's grouping: matches
// joined, unlike pictures never joined, no chaining through near matches, an outlet's standard picture left out, the scan carried
// on across runs with the same result, and the published files the page reads. No network, no native modules.
// Run: node tests/picorigin.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
const P = createRequire(import.meta.url)("../assets/osap-picorigin.js");
const RU = await import("../tools/prints_reuse.mjs");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const NOW = Date.parse("2026-12-14T12:00Z");

// ---------- dates in a picture's web address ----------
const d = (u) => { const r = P.urlDate(u, NOW); return r ? r.date + (r.time ? " " + r.time : "") + " " + r.how : null; };
ok(d("https://media.mehrnews.com/d/2019/06/17/4/3191234.jpg?ts=1") === "2019-06-17 folder", "Mehr /d/2019/06/17/ is a day");
ok(d("https://images.assettype.com/x/2026-07-23/abc/photo.jpg") === "2026-07-23 folder", "a /2026-07-23/ folder is a day");
ok(d("https://site.example/wp-content/uploads/2023/05/tanker.jpg") === "2023-05 folder", "WordPress /uploads/2023/05/ is a month");
ok(d("https://cloudfront-us-east-2.images.arcpublishing.com/reuters/2026-12-02T070925Z_1_LYNXMPEMB10A2_RTRMADP_3_IRAN.JPG") === "2026-12-02 07:09 file name", "a Reuters file name gives the UTC time");
ok(d("https://cdn.example/resize/1200/800/photo.jpg") === null, "picture sizes in the address are not dates");
ok(d("https://cdn.example/2026/02/30/x.jpg") === null && d("https://cdn.example/2026/13/x.jpg") === null, "impossible days and months are not dates");
ok(d("https://cdn.example/2027/01/05/x.jpg") === null, "a date after now is not a date");
ok(d("https://cdn.example/1999/01/05/x.jpg") === null, "dates before 2000 are left out");
ok(d("https://cdn.example/images/photo-123.jpg") === null && d("") === null && d(null) === null, "no date, no answer");
ok(d("https://news.example.com/2019/06/17/x.jpg") === "2019-06-17 folder", "the host is never read as a date");

// ---------- the file against the story ----------
let a = P.fileAge("https://media.mehrnews.com/d/2019/06/17/4/1.jpg", "2026-12-06T10:00", NOW);
ok(a && a.old && a.days > 2700 && P.span(a.days) === "7 years", "a 2019 file on a Dec 2026 story is called out (" + (a && P.span(a.days)) + ")");
a = P.fileAge("https://site.example/wp-content/uploads/2026/11/x.jpg", "2026-12-06", NOW);
ok(a && !a.old && a.days === 5, "a month-only date counts from the month's end (Nov 2026 vs 6 Dec: 5 days, not old)");
a = P.fileAge("https://site.example/wp-content/uploads/2026/10/x.jpg", "2026-12-06", NOW);
ok(a && a.old && a.days === 35, "October file, 6 Dec story: 35 days after the month ends, old");
a = P.fileAge("https://cdn.example/2026/12/06/x.jpg", "2026-12-06T22:00", NOW);
ok(a && !a.old && a.days === 0, "same-day file is not old");
a = P.fileAge("https://cdn.example/2026/12/01/x.jpg", "", NOW);
ok(a && a.days === null && !a.old, "no story date: the file date is given, never called old");

// ---------- what a group says about a story ----------
const g = { n: 4, o: 3, std: 0, m: [
  ["2026-11-18T09:00", "in", "Hindustan Times", "https://ht.example/a", "Missile attack on tanker", "https://img/a.jpg"],
  ["2026-11-29T10:00", "ar", "El Destape", "https://ed.example/b", "Tankers hit mines", "https://img/b.jpg"],
  ["2026-11-29T18:00", "jo", "Al Ghad", "https://ag.example/c", "Fire on a fourth tanker", "https://img/c.jpg"],
  ["2026-12-02T08:00", "il", "Jerusalem Post", "https://jp.example/d", "Striking a mine", "https://img/d.jpg"]] };
let s = P.summary(g, "https://jp.example/d", "2026-12-02T08:00");
ok(s && s.earliest[2] === "Hindustan Times" && s.earlier.length === 3 && !s.ownFirst, "a later story: earliest use OSAP holds is the first story, three earlier uses");
s = P.summary(g, "https://ed.example/b", "2026-11-29T10:00");
ok(s && s.earlier.length === 1 && s.earlier[0][2] === "Hindustan Times", "a story the same day as another: only the one more than a day earlier counts as earlier");
s = P.summary(g, "https://ht.example/a", "2026-11-18T09:00");
ok(s && s.ownFirst && s.earlier.length === 0 && s.others.length === 3, "the earliest story itself: own first, no earlier use");
ok(P.summary({ n: 30, o: 1, std: 1, m: [] }, "x", "2026-12-01") === null, "an outlet's standard picture says nothing");
ok(P.summary(null, "x", "2026-12-01") === null && P.summary({ n: 1, o: 1, std: 0, m: [g.m[0]] }, "https://ht.example/a", "") === null, "no group or only this story: nothing");
s = P.summary(g, "https://other.example/z", "");
ok(s && s.earlier.length === 0 && !s.dated, "an undated story never gets an 'earlier' claim");

// ---------- the job's grouping ----------
function rnd64(seed) { let x = seed >>> 0; const out = []; for (let i = 0; i < 4; i++) { x = (Math.imul(x ^ (x >>> 15), 2246822519) + 0x9e3779b9) >>> 0; out.push(x); } return out; }
function flip(w, bits) { const o = w.slice(); for (const b of bits) o[b >> 5] ^= 1 << (b & 31); return o; }
// a made-up archive in index order: refs + whole-view words ([p hi, p lo, d hi, d lo])
function archive(list) {
  const words = new Uint32Array(list.length * 4); list.forEach((e, i) => words.set(e.w, i * 4));
  return { refs: list.map((e) => e.ref), words, n: list.length };
}
const ref = (date, outlet, link, title) => [date, "xx", outlet, link, title, "", 0, "https://img.example/" + link.slice(-2) + ".jpg"];
const A = rnd64(1), B = rnd64(2), Cc = rnd64(3);
// near: p differs by 3 bits, d by 5 (near-identical); far: p 12 bits apart
const list = [
  { w: A, ref: ref("2026-11-20T10:00", "Outlet One", "https://one.example/a1", "first use of A") },
  { w: B, ref: ref("2026-11-21T10:00", "Outlet Two", "https://two.example/b1", "B") },
  { w: flip(A, [1, 9, 40, 70, 75, 80, 90, 100]), ref: ref("2026-12-02T10:00", "Outlet Three", "https://three.example/a2", "A again, re-saved") },
  { w: flip(A, [0, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13]), ref: ref("2026-12-03T10:00", "Outlet Four", "https://four.example/xx", "unlike A: 12 bits off") },
  { w: Cc, ref: ref("2026-12-03T11:00", "Outlet Five", "https://five.example/c1", "C") },
];
// chain: A2 is 9 p-bits from A (very close only with small d), A3 is 9 bits from A2 but 18 from A: must not join A's group
const A2 = flip(A, [0, 1, 2, 3, 4, 5, 6, 7, 8]), A3 = flip(A2, [20, 21, 22, 23, 24, 25, 26, 27, 28]);
list.push({ w: A2, ref: ref("2026-12-04T10:00", "Outlet Six", "https://six.example/a3", "A, 9 bits off") });
list.push({ w: A3, ref: ref("2026-12-05T10:00", "Outlet Seven", "https://seven.example/a4", "18 bits from A, 9 from the last") });
let flat = archive(list), reuse = RU.emptyReuse();
let sc = RU.scan(reuse, flat, 60000);
ok(sc.done === list.length && sc.compared === list.length, "every story compared once");
let G = RU.groups(reuse, flat);
const gA = G.get(0);
ok(gA && gA.n === 3 && gA.mem.map((i) => list[i].ref[3]).join(",") === "https://one.example/a1,https://three.example/a2,https://six.example/a3", "A's group: the first use, the re-saved copy, the 9-bit copy (earliest first)");
ok(![...G.values()].some((v) => v.mem.includes(3)), "a picture 12 bits off is never joined");
ok(![...G.values()].some((v) => v.mem.includes(6)), "no chaining: a picture like a member but unlike the group's first story stays out");
ok(![...G.values()].some((v) => v.mem.includes(1) || v.mem.includes(4)), "pictures used once have no group");

// carried on across runs: a budget of zero stops at once, the next run finishes, same groups
const r2 = RU.emptyReuse(); let t = 0; const clock = () => (t += 1);
RU.scan(r2, flat, 0, clock);
ok(r2.done < list.length, "a run out of time stops and records how far it got (" + r2.done + ")");
RU.scan(r2, flat, 1e9);
ok(r2.done === list.length && JSON.stringify(r2.lead) === JSON.stringify(reuse.lead), "the next run carries on to the same result");
// running again with nothing new changes nothing; a new story joins the existing group
RU.scan(reuse, flat, 60000);
ok(JSON.stringify(RU.groups(reuse, flat).get(0).mem) === JSON.stringify(gA.mem), "nothing new: the groups do not change");
list.push({ w: flip(A, [33]), ref: ref("2026-12-10T10:00", "Outlet Eight", "https://eight.example/a5", "A once more") });
flat = archive(list); sc = RU.scan(reuse, flat, 60000);
ok(sc.compared === 1 && RU.groups(reuse, flat).get(0).n === 4, "a new story is compared once and joins A's group");

// the same story link twice counts once
list.push({ w: A, ref: ref("2026-12-10T10:00", "Outlet Eight", "https://eight.example/a5", "A once more, read from a second page") });
flat = archive(list); RU.scan(reuse, flat, 60000);
ok(RU.groups(reuse, flat).get(0).n === 4, "the same story link read twice counts once");

// an outlet's standard picture: 25 stories, 24 from one outlet
const L = rnd64(9), std = [{ w: L, ref: ref("2026-12-01T00:00", "Logo Times", "https://logo.example/0", "s0") }];
for (let i = 1; i < 25; i++) std.push({ w: L, ref: ref("2026-12-01T0" + (i % 10) + ":00", i === 7 ? "Other" : "Logo Times", "https://logo.example/" + i, "s" + i) });
const fs2 = archive(std), rs = RU.emptyReuse(); RU.scan(rs, fs2, 60000);
const gs = RU.groups(rs, fs2).get(0);
ok(gs && gs.std === 1 && gs.n === 25, "an outlet's standard picture (24 of 25 stories) is marked std");

ok(RU.site("https://www.nieuwsblad.be/x") === "nieuwsblad.be" && RU.site("https://en.yna.co.kr/a") === "yna.co.kr" && RU.site("https://news.bbc.co.uk/a") === "bbc.co.uk", "an outlet is its site: subdomains and www are one outlet");
const two = [{ w: L, ref: ref("2026-12-01T00:00", "Het Nieuwsblad", "https://www.nieuwsblad.be/0", "n0") }];
for (let i = 1; i < 25; i++) two.push({ w: L, ref: ref("2026-12-01T01:00", i % 2 ? "nieuwsblad.be" : "Het Nieuwsblad", "https://www.nieuwsblad.be/" + i, "n" + i) });
const ft = archive(two), rt = RU.emptyReuse(); RU.scan(rt, ft, 60000);
ok(RU.groups(rt, ft).get(0).std === 1, "one outlet under two names is still one outlet's standard picture");

// published files: every bucket written; the page finds a story's group by its link
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reuse-"));
const meta = RU.write(reuse, flat, dir);
ok(fs.readdirSync(path.join(dir, "u/k")).length === 256 && fs.readdirSync(path.join(dir, "u/g")).length === 256, "256 key files and 256 group files, empty or not");
const k = crypto.createHash("sha1").update("https://three.example/a2").digest("hex").slice(0, 16);
ok(k === RU.storyKey("https://three.example/a2"), "the story key is SHA-1 of the link, 16 hex (the page computes the same)");
const K = JSON.parse(fs.readFileSync(path.join(dir, "u/k", k.slice(0, 2) + ".json"), "utf8"));
const gid = K[k], GG = JSON.parse(fs.readFileSync(path.join(dir, "u/g", (gid % 256).toString(16).padStart(2, "0") + ".json"), "utf8"))[gid];
ok(gid === 0 && GG.n === 4 && GG.m[0][3] === "https://one.example/a1" && GG.m[0][4] === "first use of A" && GG.m.length === 4, "the story's group file lists the uses, earliest first, with headlines");
ok(meta.groups === 1 && meta.stories === 4 && meta.done === flat.n, "index summary: groups, stories, how far compared");
const s2 = P.summary(GG, "https://three.example/a2", "2026-12-02T10:00");
ok(s2 && s2.earliest[2] === "Outlet One" && s2.earlier.length === 1, "page summary on the published group: earliest use Outlet One, 12 days before");
// a Thai headline in an MSN link is percent-encoded and can pass 600 characters: the report still gets its check
const thai = "https://www.msn.com/th-th/news/other/" + encodeURIComponent("ก".repeat(80)) + "/ar-AA2k5pUs";
ok(thai.length > 600 && P.okUrl(thai), "a long percent-encoded link is accepted (" + thai.length + " characters)");
ok(!P.okUrl("http://a.example/x12345678") && !P.okUrl("https://a.example/\"onload=x") && !P.okUrl("https://a.example/" + "x".repeat(2100)), "plain http, quotes and endless links are still refused");
fs.rmSync(dir, { recursive: true, force: true });

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
