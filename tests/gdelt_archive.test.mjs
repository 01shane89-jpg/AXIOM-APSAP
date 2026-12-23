// GDELT article links in the long-term news archive (tools/gdelt_lib.mjs, tools/gdelt_archive.mjs, collection "gdelt" in
// netlify/functions/osap-news-archive.mjs): which files hold a day, both event formats, a source name instead of a link, actor
// countries, conflict events only, a headline read from the link (flagged), the zip reader, newest-first days back to 1 Apr 2013,
// a day GDELT never published sealed empty with its coverage, a download failure retried, both collections searched together, GDELT named on its rows, a Wayback link on every
// result. No network: GDELT and the release store are stand-ins.
// Run from the repo root (after npm ci --prefix netlify): node tests/gdelt_archive.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import * as G from "../tools/gdelt_lib.mjs";
import * as L from "../tools/news_archive_lib.mjs";
import { folderStore, putDay, publishBatch, writeManifest } from "../tools/news_archive.mjs";
import { run } from "../tools/gdelt_archive.mjs";
import fn, { useDeps } from "../netlify/functions/osap-news-archive.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const quiet = async (f) => { const l = console.log, e = console.error; console.log = () => {}; console.error = () => {}; try { return await f(); } finally { console.log = l; console.error = e; } };

/* event lines: v=1 (58 columns) or 2 (61) */
function ev(v, { a1 = "", a1cc = "", a2 = "", a2cc = "", root = "14", quad = "3", added, url }) {
  const f = new Array(v === 1 ? 58 : 61).fill("");
  f[0] = "1"; f[5] = a1; f[7] = a1cc; f[15] = a2; f[17] = a2cc; f[28] = root; f[29] = quad;
  f[v === 1 ? 56 : 59] = added; f[v === 1 ? 57 : 60] = url;
  return f.join("\t");
}
// a one-file zip, as GDELT ships them (deflated, sizes in the central directory, a data descriptor flag on the local header)
function zip(name, text) {
  const data = zlib.deflateRawSync(Buffer.from(text)), n = Buffer.from(name), raw = Buffer.from(text);
  const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 6); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(n.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(0, 42);
  const off = 30 + n.length + data.length, eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(1, 8); eo.writeUInt16LE(1, 10); eo.writeUInt32LE(46 + n.length, 12); eo.writeUInt32LE(off, 16);
  return Buffer.concat([lh, n, data, cd, n, eo]);
}

/* ---------- the rules ---------- */
ok(G.dayFiles("2014-06-01").join() === "https://data.gdeltproject.org/events/20140601.export.CSV.zip", "before 19 Feb 2015: one GDELT 1.0 daily file");
const f2 = G.dayFiles("2016-06-15");
ok(f2.length === 96 && f2[0].endsWith("/gdeltv2/20160615000000.export.CSV.zip") && f2[95].endsWith("/20160615234500.export.CSV.zip"), "from 19 Feb 2015: 96 fifteen-minute GDELT 2.0 files");
const a3 = G.a3Map([{ id: "th", a3: "THA" }, { id: "my", a3: "MYS" }, { id: "zw", a3: "ZWE" }, { id: "us", a3: "USA" }]);
const arts = new Map();
const text2 = [
  ev(2, { a1cc: "THA", a2cc: "MYS", root: "19", quad: "4", added: "20160615081500", url: "https://www.bangkokpost.com/news/security/1234/bomb-hits-pattani-market-two-hurt" }),
  ev(2, { a1cc: "THA", root: "05", quad: "1", added: "20160615070000", url: "https://www.bangkokpost.com/news/security/1234/bomb-hits-pattani-market-two-hurt" }),
  ev(2, { a1: "ZWEGOV", root: "11", quad: "3", added: "20160615100000", url: "http://www.thezimbabwean.co/2016/06/your-excellency-president-robert-gabriel-mugabe/" }),
  ev(2, { a1cc: "USA", root: "04", quad: "1", added: "20160615110000", url: "https://e.example/2016/06/talks-held-in-geneva-today" }),
  ev(2, { root: "14", quad: "3", added: "20160615120000", url: "BBC Monitoring" }),
  ev(2, { root: "14", quad: "3", added: "20140101000000", url: "https://f.example/123456/987654" }),
  "short\tline"].join("\n");
const st = G.addEvents(text2, arts, a3, "2016-06-15");
ok(st.read === 6 && st.bad === 1, "both formats read by column count; a malformed line is counted, not read");
ok(!arts.has("BBC Monitoring") && arts.size === 4, "a source name in place of a link is left out");
const pat = arts.get("https://www.bangkokpost.com/news/security/1234/bomb-hits-pattani-market-two-hurt");
ok(pat.seen === "2016-06-15T07:00" && [...pat.cc].sort().join() === "my,th" && pat.conflict && [...pat.roots].sort().join() === "05,19", "one article, many events: earliest time seen, every actor country, any conflict event, all root codes");
ok([...arts.get("http://www.thezimbabwean.co/2016/06/your-excellency-president-robert-gabriel-mugabe/").cc].join() === "zw", "a CAMEO actor code's opening country counts when the country field is empty");
ok(arts.get("https://f.example/123456/987654").seen === "2016-06-15T00:00", "a time outside the file's day is held to that day");
const rows = G.rowsOf(arts);
ok(rows.length === 3 && !rows.some((r) => r[5].includes("geneva")), "only articles with a conflict event (quad class 3 or 4) are kept");
const pr = rows.find((r) => r[5].includes("pattani"));
ok(pr[0] === "my,th" && pr[1] === "2016-06-15T07:00" && pr[2] === "Bomb hits pattani market two hurt" && pr[4] === "bangkokpost.com" && pr[7] === "xu" && /GDELT event codes 05,19/.test(pr[6]) && pr.length === 10,
  "a row in the index's fields: countries, time, headline from the link, outlet's domain, flags x and u, event codes: " + JSON.stringify(pr));
ok(rows.find((r) => r[5].includes("f.example"))[2] === "f.example report", "a link of ids only: the outlet's name stands in for a headline");
ok(G.titleFromUrl("http://a.example/%E0%A4%A/war-in-the-north-flares") === "War in the north flares", "a malformed escape in a link does not stop the day");
ok(G.titleFromUrl("not a url") === "" && G.titleFromUrl("https://a.example/index.html") === "", "no words, no headline");
ok(G.daysTodo(["2013-04-02"], "2013-04-03", 10).join() === "2013-04-03,2013-04-01", "days newest first, sealed days skipped, nothing before 1 Apr 2013");
ok(G.unzipFirst(zip("x.CSV", "a\tb\nc")).toString() === "a\tb\nc", "the zip reader opens a GDELT-style file");
let threw = false; try { G.unzipFirst(Buffer.from("nope nope nope nope nope nope")); } catch (e) { threw = true; } ok(threw, "a file that is not a zip is refused");
const v1 = ev(1, { a1cc: "THA", root: "18", quad: "4", added: "20130401", url: "http://www.bangkokpost.com/news/local/343522/attack-in-yala-kills-ranger" });
const a1m = new Map(); G.addEvents(v1, a1m, a3, "2013-04-01");
ok(G.rowsOf(a1m)[0][1] === "2013-04-01T00:00" && G.rowsOf(a1m)[0][0] === "th", "GDELT 1.0 lines read too (day only)");

/* ---------- the job ---------- */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gdelt-")), out = path.join(tmp, "store"), store = folderStore(out);
const served = new Map();
served.set(G.dayFiles("2013-04-02")[0], zip("20130402.export.CSV", ev(1, { a1cc: "THA", root: "19", quad: "4", added: "20130402", url: "http://www.bangkokpost.com/news/local/1/clash-in-narathiwat-leaves-two-dead" })));
// 2013-04-03: GDELT never published it (404) -> sealed empty, coverage 0/1; 2013-04-01: the download fails (500) -> retried later
const fakeFetch = async (u) => (served.has(u) ? new Response(served.get(u)) : u === G.dayFiles("2013-04-01")[0] ? new Response("busy", { status: 500 }) : new Response("no", { status: 404 }));
const n = await quiet(() => run(store, { last: "2013-04-03", max: 5, minutes: 5, f: fakeFetch, now: new Date("2026-12-13T00:00:00Z") }));
const rels = await store.releases(), gm = L.manifestFrom(rels, new Date(), "gdelt");
ok(n === 2 && gm.days.map((x) => x.d).join() === "2013-04-02,2013-04-03" && gm.days[0].source.kind === "gdelt", "job: the days GDELT has (or never had) are sealed; a day whose download failed is not");
const g3 = gm.days.find((x) => x.d === "2013-04-03"), g2 = gm.days.find((x) => x.d === "2013-04-02");
ok(g3.n === 0 && g3.coverage && g3.coverage.files === 1 && g3.coverage.missing === 1, "job: a day GDELT never published is sealed empty, its coverage 0 of 1, so no run asks for it again");
ok(g2.coverage && g2.coverage.missing === 0, "job: a whole day records full coverage");
ok(fs.existsSync(path.join(out, "gdeltarc-r2-2013-04-03", "gdelt-2013-04-02.json.gz")) && fs.existsSync(path.join(out, "manifests", "gdelt-manifest.json")), "job: gdelt-<day>.json.gz on the run's own release (gdeltarc-r2-<first day>), gdelt-manifest.json beside OSAP's manifest");
ok(rels.every((x) => !x.draft), "job: the run publishes its release, so GitHub locks the days");
ok(L.manifestFrom(rels, new Date(), "osap").days.length === 0, "job: GDELT days never appear in OSAP's own collection");
const n2 = await quiet(() => run(store, { last: "2013-04-03", max: 5, minutes: 5, f: fakeFetch }));
ok(n2 === 0, "job: a sealed day is not fetched again; the failed day is tried again (and fails again here)");

/* ---------- revision 2: every country's code; rev 1 days are sealed again, rev 1 files stay locked ---------- */
ok(gm.days.every((x) => x.source.rev === 2) && g2.n === 1, "job: days are sealed at revision 2");
const tmpR = fs.mkdtempSync(path.join(os.tmpdir(), "gdelt-rev-")), storeR = folderStore(path.join(tmpR, "store"));
const r1rels = await storeR.releases(), b1 = {};
await quiet(() => putDay(storeR, r1rels, "2013-04-02", [["", "2013-04-02T00:00", "Clash in narathiwat leaves two dead", "", "bangkokpost.com", "http://www.bangkokpost.com/news/local/1/clash-in-narathiwat-leaves-two-dead", "GDELT event codes 19", "xu", "", ""]], { kind: "gdelt" }, new Date("2026-12-13T01:00:00Z"), "gdelt", b1, { files: 1, missing: 0 }));
await quiet(() => publishBatch(storeR, r1rels, b1));
const before = L.manifestFrom(await storeR.releases(), new Date(), "gdelt").days[0];
ok(L.revOf(before) === 1 && before.tag === "gdeltarc-2013-04-02", "a rev 1 day (no country code) as sealed before");
await quiet(() => run(storeR, { last: "2013-04-02", max: 1, minutes: 5, f: fakeFetch, now: new Date("2026-12-13T12:00:00Z") }));
const relsR = await storeR.releases(), after = L.manifestFrom(relsR, new Date(), "gdelt").days[0];
ok(L.revOf(after) === 2 && after.tag === "gdeltarc-r2-2013-04-02" && after.replaces && after.replaces.sha256 === before.sha256 && after.replaces.tag === "gdeltarc-2013-04-02", "the day is sealed again at rev 2 under its own tag and names the file it replaces");
ok(fs.existsSync(path.join(tmpR, "store", "gdeltarc-2013-04-02", "gdelt-2013-04-02.json.gz")), "the rev 1 file stays where it was (locked)");
const docR = L.openDay(fs.readFileSync(path.join(tmpR, "store", "gdeltarc-r2-2013-04-02", "gdelt-2013-04-02.json.gz")), after.sha256);
ok(docR.rows[0][0] === "th" && docR.source.rev === 2, "rev 2 carries the Asia-Pacific country code (THA -> th)");
const nR = await quiet(() => run(storeR, { last: "2013-04-02", max: 1, minutes: 5, f: fakeFetch, now: new Date("2026-12-13T13:00:00Z") }));
ok(nR === 0, "a rev 2 day is not sealed again");
const lab2 = L.labelOf({ sha256: "a".repeat(64), n: 3, source: { kind: "gdelt", rev: 2 }, archived_at: "2026-12-13T12:00:00Z", coverage: { files: 96, missing: 2 } });
ok(/ rev:2 cov:94\/96$/.test(lab2) && L.parseLabel(lab2).source.rev === 2 && L.parseLabel(lab2).coverage.missing === 2, "the label carries the revision and reads back");
ok(!L.parseLabel(L.labelOf({ sha256: "a".repeat(64), n: 3, source: { kind: "gdelt" }, archived_at: "2026-12-13T12:00:00Z" })).source.rev, "a rev 1 label has no revision");
fs.rmSync(tmpR, { recursive: true, force: true });

/* ---------- search across both collections ---------- */
const osapRels = await store.releases();
const ob = {};
await quiet(() => putDay(store, osapRels, "2013-04-02", [["th", "2013-04-02T09:00", "Narathiwat clash, OSAP's own copy", "", "Thai PBS", "https://thaipbs.example/1", "", "", "", ""]], { kind: "news-index" }, new Date(), "osap", ob));
await quiet(() => publishBatch(store, osapRels, ob));
await quiet(() => writeManifest(store, osapRels, new Date(), "osap"));
process.env.OSAP_ARCHIVE_BASE = "https://archive.test"; process.env.OSAP_DATA_ORIGIN = "https://site.test"; process.env.OSAP_EARLY_ACCESS = "off";
const MAN = "https://site.test/data/live/news-archive/";
const fetchFile = async (url) => { const f = url.startsWith(MAN) ? path.join(out, "manifests", url.slice(MAN.length)) : path.join(out, url.replace("https://archive.test/", "")); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response("no", { status: 404 }); };
useDeps({ fetchFile, who: async () => ({ email: "u@example.com", app_metadata: { roles: ["full"] } }) });
const info = await (await quiet(() => fn(new Request("https://osap.test/api/news-archive")))).json();
ok(info.collections && info.collections.osap.days === 1 && info.collections.gdelt.days === 2 && info.days === 2, "what the archive holds names both collections");
const res = await (await quiet(() => fn(new Request("https://osap.test/api/news-archive?q=narathiwat")))).json();
const g = res.results.find((x) => x.source === "gdelt"), own = res.results.find((x) => x.source === "news-index");
ok(res.results.length === 2 && g && own && res.searched.join() === "2013-04-03,2013-04-02", "both collections searched, day by day");
ok(res.partial.length === 1 && res.partial[0].day === "2013-04-03" && res.partial[0].collection === "gdelt" && res.partial[0].missing === 1, "a day with GDELT gaps is named under partial");
ok(g.via && g.via.name === "The GDELT Project" && /gdeltproject\.org/.test(g.via.url) && !own.via && res.cite.name === "The GDELT Project", "a GDELT row names GDELT with a link (its terms); OSAP's own row does not");
ok(g.wayback === "https://web.archive.org/web/201304020000/" + g.link && own.wayback.startsWith("https://web.archive.org/web/201304020900/https://thaipbs.example/1"), "every result has a Wayback Machine link near its date");
ok(/u/.test(g.flags) && /x/.test(g.flags), "the GDELT row says its headline is read from the link");
ok(/GDELT/.test(res.note) && /Earliest report OSAP holds/.test(res.note), "the note names both sources and keeps the house wording");
// a missing GDELT file: the day still answers from OSAP's own collection, and the failure is named with its collection
fs.rmSync(path.join(out, "gdeltarc-r2-2013-04-03", "gdelt-2013-04-02.json.gz"));
useDeps({ fetchFile, who: async () => ({ email: "u@example.com", app_metadata: { roles: ["full"] } }) });
const res2 = await (await quiet(() => fn(new Request("https://osap.test/api/news-archive?q=narathiwat")))).json();
ok(res2.results.length === 1 && res2.failed.length === 1 && res2.failed[0].collection === "gdelt" && res2.searched.join() === "2013-04-03,2013-04-02", "one collection unreadable: the other still answers, the failure is named");

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
