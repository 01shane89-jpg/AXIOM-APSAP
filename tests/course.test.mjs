// The OSAP course (tools/course.mjs, netlify/edge-functions/osap-course.js, the guide's Course section).
// Run from the repo root: node tests/course.test.mjs
// The edge gate runs here in Node against stand-ins for Netlify Identity and for the release that holds the videos, so who may
// watch which lesson is checked without a Netlify account.
import fs from "node:fs";
import vm from "node:vm";
import { COURSE, coursePath, courseAnswer, courseForPage, COURSE_ORIGIN } from "../tools/course.mjs";
import { TIERS, TOOLS } from "../tools/tiers.mjs";
import { LOCKED } from "../tools/locked.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }

/* ---------- the list ---------- */
ok(COURSE.length >= 6, "the course lists its lessons");
ok(new Set(COURSE.map((l) => l.id)).size === COURSE.length, "lesson ids are unique");
ok(COURSE.every((l) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(l.id)), "lesson ids are plain (no path characters)");
ok(COURSE.every((l, i) => l.n === i + 1), "lessons are numbered in order");
ok(COURSE.every((l) => TIERS.includes(l.tier)), "every lesson names a real plan");
// owner's card 2026-12-07 "Intro free, rest by feature": lesson 1 is free, every other lesson needs Full (two plans since 30 Dec 2026)
ok(COURSE[0].tier === "free", "lesson 1 (the intro) is free");
ok(COURSE.slice(1).every((l) => l.tier !== "free"), "every lesson after the intro needs a paid plan");
// a lesson never needs less than the tool it teaches: Area and Watch are Full (tools/tiers.mjs TOOLS)
ok(COURSE.find((l) => l.id === "c2-report").tier === TOOLS.rbuild, "the SITREP lesson needs the plan the Report builder needs");
ok(COURSE.find((l) => l.id === "b4-area").tier === TOOLS.area, "the area and watch lesson needs the plan Area needs");
// public material: no owner-only feature is taught or named
const lockedWords = /radar|emitter|jamm|gnss|gps interference|dark ship|dark aircraft|sentinel-1 rfi|triangulat|orbit|underground/i;
ok(COURSE.every((l) => !lockedWords.test(l.title + " " + l.about)), "no lesson names a locked feature");
ok(COURSE.every((l) => !LOCKED.some((f) => l.id === f.id)), "no lesson id is a locked feature id");

/* ---------- what the page gets ---------- */
const page = courseForPage();
ok(page.length === COURSE.length && page.every((l) => l.id && l.tier && typeof l.ready === "boolean"), "the page gets each lesson's id, plan and status");
ok(!JSON.stringify(page).includes("github.com") && !JSON.stringify(page).includes(".mp4"), "the page never gets where the videos are kept");
const acct = fs.readFileSync("netlify/functions/osap-account.mjs", "utf8");
ok(/course:\s*courseForPage\(\)/.test(acct), "api/osap-account sends the course list with the plan's rules");

/* ---------- paths ---------- */
ok(coursePath("/api/course/a1-today.mp4").kind === "video", "a lesson video path is read");
ok(coursePath("api/course/a1-today.jpg").kind === "poster", "a poster path is read");
ok(coursePath("/api/course/../data/x.mp4") === null, "a path that climbs out is refused");
ok(coursePath("/api/course/nope.mp4") === null, "a lesson that is not on the list is refused");
ok(coursePath("/api/course/a1-today.mp4?x") === null && coursePath("/api/course/a1-today.webm") === null, "only .mp4 and .jpg are served");

/* ---------- who may watch ---------- */
const save = COURSE.map((l) => l.ready);
const out = { signedIn: false, tier: "free", owner: false }, free = { signedIn: true, tier: "free", owner: false };
const mid = { signedIn: true, tier: "mid", owner: false }, full = { signedIn: true, tier: "full", owner: false }, owner = { signedIn: true, tier: "full", owner: true };
COURSE.forEach((l) => { l.ready = false; });
ok(courseAnswer("/api/course/a1-today.mp4", full).status === 404, "a lesson not yet OK'd is 404 even on Full");
ok(courseAnswer("/api/course/a2-map.jpg", mid).status === 404, "its poster too");
ok(courseAnswer("/api/course/a2-map.mp4", owner).fetch === "a2-map.mp4", "the owner can watch a lesson before it is published");
COURSE.forEach((l) => { l.ready = true; });
ok(courseAnswer("/api/course/a1-today.mp4", out).status === 401, "signed out: sign in first, even for the free lesson");
ok(courseAnswer("/api/course/a1-today.jpg", out).status === 401, "signed out: no poster either");
ok(courseAnswer("/api/course/a1-today.mp4", free).fetch === "a1-today.mp4", "Free can watch lesson 1");
ok(courseAnswer("/api/course/a2-map.mp4", free).status === 402 && courseAnswer("/api/course/a2-map.mp4", free).need === "full", "Free cannot watch a paid lesson (402, needs Full)");
ok(courseAnswer("/api/course/a2-map.jpg", free).fetch === "a2-map.jpg", "Free sees the paid lesson's poster (what it is missing)");
ok(COURSE.every((l) => courseAnswer("/api/course/" + l.id + ".mp4", mid).fetch), "an old Mid account watches every lesson");
ok(COURSE.every((l) => courseAnswer("/api/course/" + l.id + ".mp4", full).fetch), "Full (and a Team seat, which gives Full) watches every lesson");
COURSE.forEach((l, i) => { l.ready = save[i]; });

/* ---------- the edge gate itself ---------- */
// a stand-in for Netlify: Identity answers for two tokens, the release answers with a body and honours Range
const users = { tokFree: { email: "f@example.com", app_metadata: { roles: [] } }, tokMid: { email: "m@example.com", app_metadata: { roles: ["mid"] } } };
const asked = [];
globalThis.Netlify = { env: { get: (k) => ({ OSAP_OWNERS: "", OSAP_EARLY_ACCESS: "off" })[k] } };
globalThis.fetch = async (u, init = {}) => {
  u = String(u); const h = init.headers || {};
  if (u.endsWith("/.netlify/identity/user")) {
    const tok = String(h.authorization || "").replace(/^Bearer /, "");
    return users[tok] ? new Response(JSON.stringify(users[tok]), { status: 200 }) : new Response("no", { status: 401 });
  }
  asked.push({ u, range: h.range || null, method: init.method });
  if (!u.startsWith(COURSE_ORIGIN + "/")) return new Response("wrong origin", { status: 500 });
  if (h.range) return new Response("01234", { status: 206, headers: { "content-range": "bytes 0-4/100", "content-length": "5" } });
  return new Response("x".repeat(100), { status: 200, headers: { "content-length": "100" } });
};
const gate = (await import("../netlify/edge-functions/osap-course.js")).default;
const cfg = (await import("../netlify/edge-functions/osap-course.js")).config;
ok(cfg.path === "/api/course/*", "the gate answers /api/course/* (under /api/, which the service worker never saves)");
const req = (p, tok, extra = {}) => new Request("https://osap.example" + p, { method: extra.method || "GET", headers: { ...(tok ? { cookie: "nf_jwt=" + tok } : {}), ...(extra.range ? { range: extra.range } : {}) } });
COURSE.forEach((l) => { l.ready = true; });
let r = await gate(req("/api/course/a1-today.mp4"));
ok(r.status === 401, "gate: signed out gets 401");
r = await gate(req("/api/course/a2-map.mp4", "tokFree"));
ok(r.status === 402 && r.headers.get("x-osap-tier-needed") === "full", "gate: Free asking for a paid lesson gets 402");
ok(!asked.length, "gate: nothing is fetched from the release for a refused request");
r = await gate(req("/api/course/a1-today.mp4", "tokFree"));
ok(r.status === 200 && r.headers.get("content-type") === "video/mp4" && (await r.text()).length === 100, "gate: Free streams lesson 1");
ok(r.headers.get("cache-control") === "private, no-store", "gate: a lesson is never cached on the way");
r = await gate(req("/api/course/b1-trail.mp4", "tokMid", { range: "bytes=0-4" }));
ok(r.status === 206 && r.headers.get("content-range") === "bytes 0-4/100" && asked.at(-1).range === "bytes=0-4", "gate: an old Mid account can seek (Range passes through, 206 back)");
r = await gate(req("/api/course/b1-trail.mp4", "tokMid", { method: "POST" }));
ok(r.status === 405, "gate: only GET and HEAD");
r = await gate(req("/api/course/b1-trail.jpg", "tokFree"));
ok(r.status === 200 && r.headers.get("content-type") === "image/jpeg", "gate: a poster is served to any signed-in account");
COURSE.forEach((l) => { l.ready = false; });
const n = asked.length;
r = await gate(req("/api/course/b1-trail.mp4", "tokMid"));
ok(r.status === 404 && asked.length === n, "gate: an unpublished lesson is 404 and never fetched");
COURSE.forEach((l, i) => { l.ready = save[i]; });

/* ---------- the guide ---------- */
const guide = fs.readFileSync("assets/osap-guide.js", "utf8");
new vm.Script(guide);
ok(/id: "course"/.test(guide), "the user guide has a Course section");
ok(/api\/course\//.test(guide) && !/github\.com/.test(guide), "the guide plays lessons through the gate, never from the release");
ok(/T\.allows\(l\.tier\)/.test(guide), "the guide shows a video only where the plan allows the lesson");
const tierJs = fs.readFileSync("assets/osap-tier.js", "utf8");
ok(/course: function \(\)/.test(tierJs), "OSAP_TIER.course() hands the guide the lesson list");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
