// The long-term news archive (tools/news_archive_lib.mjs, tools/news_archive.mjs, netlify/functions/osap-news-archive.mjs, rules
// newsarc-v1): sealing a day, never replacing a sealed day, the manifest rebuilt from the release listing, the SHA-256 check, the
// plan the search needs, paid mode and hidden areas, paging by cursor, and the earliest report OSAP holds. No network: the
// release store is a folder and the function reads it through a stand-in fetch.
// Run from the repo root (after npm ci --prefix netlify): node tests/news_archive.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import * as L from "../tools/news_archive_lib.mjs";
import { github, folderStore, sealIndex, putDay, publishBatch, writeManifest, backfill, apiHistory } from "../tools/news_archive.mjs";
import fn, { useDeps } from "../netlify/functions/osap-news-archive.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const quiet = async (f) => { const l = console.log; console.log = () => {}; try { return await f(); } finally { console.log = l; } };

const row = (cc, date, title, link, flags = "", orig = "", outlet = "Outlet") => [cc, date, title, orig, outlet, link, "", flags, "", ""];
const dayFile = (d, rows) => "window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY[" + JSON.stringify(d) + "]=" + JSON.stringify(rows) + ";\n";

/* ---------- the rules ---------- */
const R1 = [row("th", "2026-10-02T08:00", "Bomb hits Pattani market", "https://a.example/1"),
  row("th,my", "2026-10-02T09:30", "Malaysia talks on the southern border", "https://b.example/2", "n"),
  row("us", "2026-10-02T10:00", "Pattani cited in Washington hearing", "https://c.example/3"),
  ["th", "2026-10-02T11:00", "no link", "", "X", "javascript:alert(1)", "", "", "", ""],
  row("th", "2026-10-03T00:10", "dated another day", "https://d.example/4")];
const p = L.parseIndexDay(dayFile("2026-10-02", R1));
ok(p.day === "2026-10-02" && p.rows.length === 5, "an index day file reads back as its day and rows");
let threw = false; try { L.parseIndexDay("window.X=[]"); } catch (e) { threw = true; } ok(threw, "a file that is not an index day is refused");
const now = new Date("2026-12-13T05:00:00Z");
const s = L.sealDay("2026-10-02", p.rows, { kind: "news-index", commit: "not-a-sha" }, now);
ok(s.seal.n === 3 && s.seal.left_out === 2, "a bad link and a row dated another day are left out and counted");
ok(s.seal.source.kind === "news-index" && !s.seal.source.commit, "a source with a malformed commit keeps only its kind");
const doc = L.openDay(s.body, s.seal.sha256);
ok(doc.schema === L.SCHEMA && doc.day === "2026-10-02" && doc.rows.length === 3 && doc.archived_at === "2026-12-13T05:00:00Z", "a sealed day opens with its rows and the time it was sealed");
ok(JSON.stringify(doc.rows[1]) === JSON.stringify(R1[1]), "rows are kept exactly as the index held them (flags included)");
threw = false; try { L.openDay(s.body, "0".repeat(64)); } catch (e) { threw = /SHA-256/.test(e.message); } ok(threw, "a day whose SHA-256 does not match the manifest is refused");
threw = false; try { L.openDay(zlib.gzipSync(Buffer.from(JSON.stringify({ rows: [] })))); } catch (e) { threw = true; } ok(threw, "a gzip that is not an archive day is refused");
const lab = L.labelOf(s.seal), back = L.parseLabel(lab);
ok(back && back.sha256 === s.seal.sha256 && back.n === 3 && back.archived_at === s.seal.archived_at, "the release label carries the seal and reads back");
ok(L.parseLabel(L.labelOf({ ...s.seal, source: { kind: "git-history", commit: "abcdef1234567890" } })).source.commit === "abcdef123456", "a recovered day's label names its commit");
ok(L.parseLabel("sha256:zz n:1 src:x at:y") === null && L.parseLabel("") === null, "a label that is not a seal is ignored");
const sc = L.sealDay("2025-06-14", [], { kind: "gdelt" }, now, { files: 96, missing: 24 }), lc = L.parseLabel(L.labelOf(sc.seal));
ok(sc.seal.n === 0 && / cov:72\/96$/.test(L.labelOf(sc.seal)) && lc.coverage.files === 96 && lc.coverage.missing === 24 && JSON.parse(sc.text).coverage.missing === 24, "a GDELT day's coverage (files GDELT published of those it should have) is in the seal, its label and its file");
ok(!L.parseLabel(lab).coverage && L.parseLabel(lab.replace(/$/, " cov:97/96")) && !L.parseLabel(lab + " cov:97/96").coverage && !L.sealDay("2026-10-02", R1, { kind: "news-index" }, now, { files: 0 }).seal.coverage, "no coverage on OSAP's own days; a nonsense coverage is dropped");
ok(L.rowSha(R1[0]) === L.sha256(JSON.stringify(R1[0])) && L.rowSha(R1[0]).length === 64, "a row's own SHA-256 is of its JSON");

ok(L.daysToSeal(["2026-11-13", "2026-11-14", "2026-11-15", "x", "2026-11-13"], [], now).join() === "2026-11-14",
  "only the day 29 days old is sealed from the index (13 Dec: 14 Nov), while its rows are still whole");
ok(L.daysToSeal(["2026-11-14"], ["2026-11-14"], now).length === 0, "a day already sealed is not sealed again");
ok(L.daysCut(["2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"], ["2026-11-12"], now).join() === "2026-11-13", "an older unsealed index day is already being cut: left for the backfill");
ok(L.wholeUntil("2026-10-02") === "2026-11-01T00:00:00Z", "a day's file is whole in the history until 30 days after the day began");

const lab2 = L.labelOf({ ...s.seal, archived_at: "2026-12-31T00:00:00Z" });
const listing = [{ tag_name: "newsarc-2026-10-02", assets: [
  { name: "news-2026-10-02.json.gz", label: lab, size: 100 },
  { name: "news-2026-10-03.json.gz", label: "hand-made", size: 5 },
  { name: "notes.txt", label: lab, size: 5 }] }, { tag_name: "desktop-v0.1.1", assets: [{ name: "news-2026-10-04.json.gz", label: lab }] },
  { tag_name: "newsarc-2026-10-05", draft: true, assets: [{ name: "news-2026-10-05.json.gz", label: lab, size: 100 }] },
  { tag_name: "newsarc-2026-09-30", assets: [{ name: "news-2026-10-02.json.gz", label: lab2, size: 100 }] },
  { tag_name: "news-archive-2026", assets: [{ name: "news-2026-10-06.json.gz", label: lab, size: 100 }] }];
const mf = L.manifestFrom(listing, now);
ok(mf.days.length === 1 && mf.first === "2026-10-02" && mf.last === "2026-10-02" && mf.n === 3, "the manifest lists only sealed days on published archive releases (no draft, no other release, no hand-made label)");
ok(mf.days[0].tag === "newsarc-2026-10-02", "a day in two releases: the one sealed first counts, whatever the listing order");
ok(L.manifestFrom([...listing].reverse(), now).days[0].tag === "newsarc-2026-10-02", "same answer with the listing reversed");
const mt = L.manifestText(mf);
ok(JSON.parse(mt).days.length === 1 && mt.split("\n").length === 4 && JSON.parse(L.manifestText({ ...mf, days: [] })).days.length === 0, "the manifest file keeps one day per line and reads back");
ok(L.sameManifest(mf, { ...mf, asof: "later" }) && !L.sameManifest(mf, { ...mf, n: 4 }), "a rewrite that changes only the time is skipped");
ok(L.releaseTag("2026-11-14") === "newsarc-2026-11-14" && L.releaseTag("2016-06-15", "gdelt") === "gdeltarc-2016-06-15", "a run's release is named after its first day");

/* ---------- search rules ---------- */
ok(L.parseQuery("a") === null && L.parseQuery("-pattani") === null && L.parseQuery("") === null, "nothing to find: no search");
const q = L.parseQuery('Pattani "southern border" -hearing');
ok(q.length === 3 && q[1].t === "southern border" && q[2].not, "words, a phrase kept together, -word left out");
ok(L.parseQuery("x ".repeat(20) + "ab cd ef gh ij kl mn op qr st").length <= 8, "at most 8 terms");
const o = (qs) => L.parseOpts(new URLSearchParams(qs));
ok(L.matches(R1[0], o("q=pattani")) && L.matches(R1[2], o("q=PATTANI")) && !L.matches(R1[2], o("q=pattani -hearing")), "matches fold case; -word excludes");
ok(L.matches(R1[1], o("q=talks&cc=my")) && !L.matches(R1[0], o("q=pattani&cc=my")), "cc keeps rows filed under that country");
ok(L.matches(row("fr", "2026-10-02T00:00", "Élection à Nouméa", "https://e.example"), o("q=election noumea")), "accents fold away");
ok(o("q=x1&cc=../&from=2026-1&order=bogus&cursor=;drop").cc === "" && o("q=x1&order=bogus").order === "newest" && o("q=x1&cursor=;drop").cursor === "", "bad options fall back to safe values");
ok(!L.shownTo(R1[1], { commercial: true }) && L.shownTo(R1[1], {}), "paid mode never shows a non-commercial row");
ok(L.shownTo(R1[1], { commercial: true, owner: true }), "except to the owner's own unsold account");
ok(!L.shownTo(R1[2], { hidden: ["us"] }) && L.shownTo(R1[2], { hidden: ["us"], owner: true }) && L.shownTo(R1[1], { hidden: ["th"] }), "a row filed only under a hidden area goes to the owner only");
const man3 = { days: ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"].map((d) => ({ d })) };
ok(L.planDays(man3, o("q=ab")).join() === "2026-10-04,2026-10-03,2026-10-02,2026-10-01", "newest first by default");
ok(L.planDays(man3, o("q=ab&order=oldest&from=2026-10-02")).join() === "2026-10-02,2026-10-03,2026-10-04", "oldest first within from");
ok(L.planDays(man3, o("q=ab&cursor=2026-10-02")).join() === "2026-10-02,2026-10-01", "the cursor day and those after it");

/* ---------- the job: sealing into a folder store ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "newsarc-")), idx = path.join(tmp, "index"), out = path.join(tmp, "store");
fs.mkdirSync(idx);
const days = ["2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15", "2026-12-12"];
days.forEach((d, k) => fs.writeFileSync(path.join(idx, d + ".js"), dayFile(d, [
  row("th", d + "T0" + k + ":00", "Pattani report " + d, "https://a.example/" + d), row("us", d + "T09:00", "Hearing on Pattani " + d, "https://c.example/" + d, "n")])));
fs.writeFileSync(path.join(idx, "2026-11-11.js"), "garbage");
const store = folderStore(out);
const n1 = await quiet(() => sealIndex(store, idx, now));
let rels = await store.releases();
const m1 = L.manifestFrom(rels, now);
ok(n1 === 1 && m1.days.map((x) => x.d).join() === "2026-11-14", "seal: the day 29 days old is sealed; older (already cut) and recent days wait");
const manFile = path.join(out, "manifests", "manifest.json");
ok(fs.existsSync(manFile) && JSON.parse(fs.readFileSync(manFile)).days.length === 1, "seal: manifest.json written");
ok(rels.length === 1 && rels[0].tag_name === "newsarc-2026-11-14" && rels[0].draft === false, "seal: the run's draft release is published (locked) once its day is in");
let locked = false; try { await store.upload(rels[0], "news-2026-11-20.json.gz", lab, Buffer.from("x")); } catch (e) { locked = /immutable/.test(e.message); }
ok(locked, "a published release takes no more files (the store behaves like GitHub's immutable releases)");
const before = fs.readFileSync(path.join(out, "newsarc-2026-11-14", "news-2026-11-14.json.gz"));
fs.writeFileSync(path.join(idx, "2026-11-14.js"), dayFile("2026-11-14", [row("th", "2026-11-14T00:00", "changed later", "https://z.example")]));
const n2 = await quiet(() => sealIndex(store, idx, new Date("2026-12-14T05:00:00Z")));
ok(n2 === 1 && before.equals(fs.readFileSync(path.join(out, "newsarc-2026-11-14", "news-2026-11-14.json.gz"))), "seal: a sealed day is never replaced; the next day is sealed the next day");
rels = await store.releases();
ok((await quiet(() => putDay(store, rels, "2026-11-14", [row("th", "2026-11-14T00:00", "again", "https://y.example")], { kind: "news-index" }, now))) === null, "putDay refuses a day already in the archive");
// a lost manifest file is rebuilt from the listing on the next run, even with nothing new to seal
fs.rmSync(manFile);
await quiet(() => sealIndex(store, idx, new Date("2026-12-14T05:00:00Z")));
ok(JSON.parse(fs.readFileSync(manFile)).days.length === 2, "seal: a missing manifest is written again from the listing");
// a run that stopped before publishing leaves a draft: never in the manifest, and a later run with the same first day clears it
rels = await store.releases();
const half = {}; await quiet(() => putDay(store, rels, "2026-11-16", [row("th", "2026-11-16T00:00", "half done", "https://h.example")], { kind: "news-index" }, now, "osap", half));
ok(half.rel && half.rel.draft && !L.manifestFrom(await store.releases()).days.some((x) => x.d === "2026-11-16"), "a draft (run cut off before publishing) is never in the manifest");
const again = {}; await quiet(() => putDay(store, rels, "2026-11-16", [row("th", "2026-11-16T00:00", "whole", "https://h.example")], { kind: "news-index" }, now, "osap", again));
await quiet(() => publishBatch(store, rels, again));
const r16 = (await store.releases()).filter((x) => x.tag_name === "newsarc-2026-11-16");
ok(r16.length === 1 && !r16[0].draft && L.manifestFrom(await store.releases()).days.some((x) => x.d === "2026-11-16"), "the next run clears the stale draft and publishes the day");
const empty = { rel: await store.draft("newsarc-2026-11-17", rels) }; await publishBatch(store, rels, empty);
ok(!(await store.releases()).some((x) => x.tag_name === "newsarc-2026-11-17"), "a draft that got no day is deleted, not published");

/* ---------- backfill from the repository's history ---------- */
const hist = { "2026-10-30": { commit: "1111111111111111111111111111111111111111", text: dayFile("2026-10-30", [row("th", "2026-10-30T10:00", "Pattani old report", "https://o.example/1")]) },
  "2026-10-31": { commit: "2222222222222222222222222222222222222222", text: dayFile("2026-10-29", [row("th", "2026-10-29T10:00", "wrong day inside", "https://o.example/2")]) } };
const asked = [];
hist["2026-11-12"] = { commit: "3333333333333333333333333333333333333333", text: dayFile("2026-11-12", [row("th", "2026-11-12T10:00", "Pattani whole day", "https://o.example/3")]) };
const nb = await quiet(() => backfill(store, async (d) => { asked.push(d); return hist[d] || null; }, "2026-10-30", now));
const mb = L.manifestFrom(await store.releases());
const rec = mb.days.find((x) => x.d === "2026-10-30");
ok(nb === 2 && rec && rec.source.kind === "git-history" && rec.source.commit === "111111111111", "backfill: a rolled-off day is recovered with the commit it came from");
ok(mb.days.some((x) => x.d === "2026-11-12" && x.source.kind === "git-history"), "backfill: an index day already being cut is recovered whole from the history");
ok(!mb.days.some((x) => x.d === "2026-10-31"), "backfill: a file naming another day is refused");
ok(!asked.includes("2026-11-14") && !asked.includes("2026-11-15") && asked[asked.length - 1] === "2026-11-13", "backfill: stops before the seal day and never asks for sealed days");
// apiHistory: the newest commit touching the path, then the file at its parent
const seen = [];
const fake = async (url, o) => { seen.push([url, o.headers.accept]); if (/\/commits\?/.test(url)) return Response.json([{ sha: "ab".repeat(20), parents: [{ sha: "cd".repeat(20) }] }]); return new Response(dayFile("2026-10-30", [])); };
const hgot = await apiHistory("o/r", "tok", fake)("2026-10-30");
ok(hgot.commit === "ab".repeat(20) && seen[0][0].includes("until=2026-11-29T00:00:00Z") && seen[1][0].includes("ref=" + "ab".repeat(20)) && seen[1][1] === "application/vnd.github.raw", "apiHistory reads the day file at the newest commit before the index began cutting it");
ok((await apiHistory("o/r", "tok", async () => Response.json([]))("2026-10-30")) === null, "apiHistory: a path never committed gives null");

/* ---------- the GitHub client: draft, upload, publish (immutable releases) ---------- */
const calls = [];
const gfake = async (url, o) => {
  calls.push(o.method + " " + url.replace(/\?.*$/, "") + (o.body && typeof o.body === "string" ? " " + o.body : ""));
  if (o.method === "GET") return Response.json([{ id: 7, tag_name: "newsarc-2026-11-16", draft: true, created_at: "2026-12-13T04:00:00Z", assets: [] },
    { id: 8, tag_name: "gdeltarc-2016-01-01", draft: true, created_at: "2026-12-12T00:00:00Z", assets: [] }, { id: 9, tag_name: "desktop-v0.1.1", assets: [] }]);
  if (o.method === "DELETE") return new Response(null, { status: 204 });
  if (o.method === "POST" && /uploads/.test(url)) return Response.json({ id: 50, name: "news-2026-11-16.json.gz" }, { status: 201 });
  if (o.method === "POST") return Response.json({ id: 60, tag_name: JSON.parse(o.body).tag_name, draft: true, assets: [] }, { status: 201 });
  if (o.method === "PATCH") return Response.json({ id: 60, tag_name: "newsarc-2026-11-16", draft: false });
};
const gh = github("o/r", "tok", gfake), grels = await gh.releases();
ok(grels.length === 2 && grels.every((x) => x.tag_name !== "desktop-v0.1.1"), "client: only archive releases are listed (drafts included)");
const gb = {}; await quiet(() => putDay(gh, grels, "2026-11-16", [row("th", "2026-11-16T00:00", "Pattani", "https://g.example")], { kind: "news-index" }, now, "osap", gb));
await quiet(() => publishBatch(gh, grels, gb));
ok(calls.some((c) => c === "DELETE https://api.github.com/repos/o/r/releases/7") && calls.some((c) => c === "DELETE https://api.github.com/repos/o/r/releases/8"), "client: a stale draft with the same tag, and any archive draft over 3 hours old, is cleared first");
const made = calls.find((c) => c.startsWith("POST https://api.github.com/repos/o/r/releases "));
ok(made && /"draft":true/.test(made) && /"make_latest":"false"/.test(made) && /"tag_name":"newsarc-2026-11-16"/.test(made), "client: the run's release is made as a draft (files can only be added before publishing), never the latest");
const order = calls.map((c) => c.split(" ")[0] + (/uploads/.test(c) ? "-up" : ""));
ok(order.indexOf("POST-up") > order.lastIndexOf("DELETE") && order.indexOf("PATCH") > order.indexOf("POST-up") && /"draft":false/.test(calls.find((c) => c.startsWith("PATCH"))), "client: files go up first, then the release is published");

/* ---------- the server function ---------- */
const fileOf = (dir, url) => url.startsWith("https://site.test/data/live/news-archive/") ? path.join(dir, "manifests", url.slice("https://site.test/data/live/news-archive/".length)) : path.join(dir, url.replace("https://archive.test/", ""));
const fetchFile = async (url) => {
  const f = fileOf(out, url);
  if (!fs.existsSync(f)) return new Response("no", { status: 404 });
  return new Response(fs.readFileSync(f), { status: 200 });
};
process.env.OSAP_ARCHIVE_BASE = "https://archive.test";
process.env.OSAP_DATA_ORIGIN = "https://site.test";
process.env.OSAP_EARLY_ACCESS = "off";
process.env.OSAP_OWNERS = "owner@example.com";
const users = { free: { email: "f@example.com", app_metadata: { roles: [] } }, mid: { email: "m@example.com", app_metadata: { roles: ["mid"] } },
  full: { email: "u@example.com", app_metadata: { roles: ["full"] } }, owner: { email: "owner@example.com", app_metadata: {} },
  boss: { email: "boss@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["owner"] } },
  staff: { email: "staff@example.com", confirmed_at: "2026-01-01", app_metadata: { roles: ["full", "support", "qa", "locked:radar"] } } };
const call = async (qs, user) => { useDeps({ fetchFile, who: async () => (user ? users[user] : null) }); const r = await quiet(() => fn(new Request("https://osap.test/api/news-archive" + qs))); return { s: r.status, j: await r.json() }; };

let r = await call("", null);
ok(r.s === 200 && r.j.on && r.j.need === "full" && r.j.first === "2026-10-30" && r.j.days === 5, "GET with no words: what the archive holds and the plan it needs, for anyone");
r = await call("?q=pattani", null); ok(r.s === 401, "signed out: refused");
r = await call("?q=pattani", "free"); ok(r.s === 402 && r.j.need === "full", "Free: refused, names Full");
r = await call("?q=pattani", "free"); ok(r.s === 402, "Free: refused (owner 2026-12-13: Full only)");
r = await call("?q=a", "full"); ok(r.s === 400, "no word of 2+ letters: refused");
r = await call("?q=pattani", "full");
ok(r.s === 200 && r.j.searched.join() === "2026-11-16,2026-11-15,2026-11-14,2026-11-12,2026-10-30" && r.j.results.length === 6 && r.j.next === null, "Full: every day searched newest first, all matches");
const top = r.j.results[0];
ok(top.date >= r.j.results[5].date && /^https:/.test(top.link) && top.sha256.length === 64 && top.archived_at && top.source === "news-index", "each result carries its link, date, archive time and its own SHA-256");
ok(/Earliest report OSAP holds/.test(r.j.note) && !/first report/i.test(r.j.note), "the wording is 'earliest report OSAP holds'");
r = await call("?q=pattani&order=oldest", "full");
ok(r.j.results[0].date.startsWith("2026-10-30") && r.j.results[0].title === "Pattani old report" && r.j.results[0].source === "git-history", "oldest first: the earliest report OSAP holds comes first");
r = await call("?q=pattani&cc=th&from=2026-11-12&to=2026-11-14", "full");
ok(r.j.results.length === 2 && r.j.results.every((x) => x.cc.includes("th")) && r.j.searched.length === 2, "cc and from..to narrow the search");
process.env.OSAP_COMMERCIAL = "true";
r = await call("?q=pattani", "full");
ok(r.j.results.length === 4 && r.j.held_back === 2 && r.j.results.every((x) => !/n/.test(x.flags)), "paid mode: non-commercial rows held back");
r = await call("?q=pattani", "staff");
ok(r.j.results.length === 4 && r.j.held_back === 2, "paid mode: staff and named access are not the owner, rows still held back");
r = await call("?q=pattani", "boss");
ok(r.j.results.length === 6 && !r.j.held_back, "paid mode: the owner's own unsold account gets the non-commercial rows too");
delete process.env.OSAP_COMMERCIAL;
// paging: 15 one-row days, MAX_DAYS a call
const out2 = path.join(tmp, "store2"), st2 = folderStore(out2), rels2 = await st2.releases();
const b2 = {};
for (let k = 1; k <= 15; k++) { const d = "2025-01-" + String(k).padStart(2, "0"); await quiet(() => putDay(st2, rels2, d, [row("ua", d + "T12:00", "Kharkiv strike " + d, "https://k.example/" + k)], { kind: "git-history", commit: "abcdef1234567" }, now, "osap", b2)); }
await quiet(() => publishBatch(st2, rels2, b2));
await quiet(() => writeManifest(st2, rels2, now));
const fetch2 = async (url) => { const f = fileOf(out2, url); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response("no", { status: 404 }); };
useDeps({ fetchFile: fetch2, who: async () => users.full });
let page = await (await quiet(() => fn(new Request("https://osap.test/api/news-archive?q=kharkiv&order=oldest")))).json();
ok(page.searched.length === 10 && page.next === "2025-01-11" && page.results[0].source === "git-history", "a call reads at most 10 days and returns the cursor of the next");
page = await (await quiet(() => fn(new Request("https://osap.test/api/news-archive?q=kharkiv&order=oldest&cursor=" + page.next)))).json();
ok(page.searched.length === 5 && page.searched[0] === "2025-01-11" && page.next === null && page.results.length === 5, "the next call picks up at the cursor and ends with no cursor");
// a day whose file was tampered with is skipped and named, the rest still answer
const victim = path.join(out2, "newsarc-2025-01-01", "news-2025-01-15.json.gz");
fs.writeFileSync(victim, zlib.gzipSync(Buffer.from(JSON.stringify({ schema: L.SCHEMA, day: "2025-01-15", rows: [row("ua", "2025-01-15T12:00", "Kharkiv forged", "https://evil.example")] }))));
useDeps({ fetchFile: fetch2, who: async () => users.full });
page = await (await quiet(() => fn(new Request("https://osap.test/api/news-archive?q=kharkiv")))).json();
ok(page.failed.length === 1 && page.failed[0].day === "2025-01-15" && /SHA-256/.test(page.failed[0].why) && !page.results.some((x) => /forged/.test(x.title)), "a tampered day fails its SHA-256 check and none of its rows are shown");
// no manifest: the archive says it is not ready
useDeps({ fetchFile: async () => new Response("no", { status: 404 }), who: async () => users.full });
const nr = await quiet(() => fn(new Request("https://osap.test/api/news-archive?q=kharkiv")));
ok(nr.status === 503, "no manifest yet: 503, not an empty answer");
ok((await quiet(() => fn(new Request("https://osap.test/api/news-archive", { method: "POST" })))).status === 405, "only GET");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
