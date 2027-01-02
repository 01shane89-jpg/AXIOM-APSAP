// Report builder core (assets/osap-rb-core.js): the SITREP model, the product QC check and the release record.
// Positive: a complete product passes with no blocks; a release is numbered and records who, when and the QC result.
// Negative: missing BLUF, title, as-of, likelihood, confidence or citations block; a citation to nothing blocks; a legend that
// lists a symbol the map does not show (or misses one it does) blocks; unapproved AI text blocks and cannot be released without
// an override reason; warnings must be acknowledged; editing the caption does not change a snip's digest input, editing an item does.
// Run from the repo root: node tests/rb_core.test.mjs
import { createRequire } from "node:module";
const C = createRequire(import.meta.url)("../assets/osap-rb-core.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const ids = (l) => l.map((x) => x.id);
const blocks = (l) => l.filter((x) => x.sev === "block");

const NOW = Date.UTC(2026, 10, 18, 1, 6);
ok(C.dtg(NOW) === "180106Z NOV 26", "DTG in Zulu: " + C.dtg(NOW));
ok(C.canon({ b: 1, a: [2, { d: 1, c: 2 }] }) === '{"a":[2,{"c":2,"d":1}],"b":1}', "canonical JSON sorts keys");
ok(C.LIKELIHOOD.length === 7 && C.lik("likely")[2] === "55-80%", "ICD 203 likelihood scale");

const store = C.emptyStore();
const snip = C.makeSnip({ id: "c1", P: [[26, 56], [26, 57], [27, 57], [27, 56]], base: "streets", baseAttr: "© OpenStreetMap contributors", cc: "ir", country: "Iran", period: "Last 7 days",
  legend: ["strike"], marks: [{ lat: 26.5, lon: 56.5, sym: "strike", no: "I1" }, { lat: 26.6, lon: 56.4, sym: "", no: "R1" }],
  items: [{ no: "I1", title: "Tanker hit near Hormuz", url: "https://example.org/a", src: "Wire A", t: NOW - 3600e3, fp: "a".repeat(64), lat: 26.5, lon: 56.5 },
    { no: "R1", title: "Navy says mines cleared", url: "https://example.org/b", src: "Ministry", t: NOW - 7200e3, fp: "b".repeat(64), claim: true, lat: 26.6, lon: 56.4 }] }, NOW - 600e3);
snip.digest = "c".repeat(64);
ok(snip.items[1].status.indexOf("claim") >= 0 && snip.items[1].stype === "official", "a government statement is labelled a claim");
ok(snip.dataAsOf === NOW - 3600e3, "snip data as-of is its newest item");
const d0 = C.snipDigestInput(snip);
ok(C.snipDigestInput(Object.assign({}, snip, { caption: "edited" })) === d0, "caption edits do not change the snip digest input");
ok(C.snipDigestInput(Object.assign({}, snip, { items: snip.items.map((x, i) => i ? x : Object.assign({}, x, { title: "changed" })) })) !== d0, "item edits change the snip digest input");
store.clips.push(snip);
const byId = { c1: snip };

const p = C.newProduct(store, "sitrep", { id: "p1", aoi: "Strait of Hormuz", author: "FOX6" }, NOW);
ok(/^OSAP-SR-20261118-01$/.test(p.no), "product number " + p.no);
store.products.push(p);
ok(C.newProduct(store, "sitrep", {}, NOW).no === "OSAP-SR-20261118-02", "next product number increments");

// empty product: the core rules block
let q = C.qc(p, byId, NOW);
ok(["H1", "A1", "A4"].every((x) => ids(blocks(q)).includes(x)), "empty product blocks on title, BLUF and key judgments: " + ids(blocks(q)).join(","));

// complete product
p.title = "Hormuz: tanker strike and mine-clearing claims";
p.blocks.bluf.text = "A tanker was struck near the Strait of Hormuz on 17 Nov [F1.I1]. The navy says mines were cleared [F1.R1].";
p.blocks.situation.text = "Wire A reports one tanker hit [F1.I1]; the ministry claims 12 mines cleared [F1.R1].";
p.blocks.gaps.text = "Who laid the mines is not reported.";
p.blocks.outlook.text = "Watch for insurance rate changes and further strikes [F1].";
p.figs.push({ clip: "c1", caption: "Reported strike and mine-clearing area" });
const k = C.newKj(NOW); k.text = "Further strikes on shipping in the strait are expected this week [F1.I1]."; k.lik = "likely"; k.conf = "moderate"; p.kjs.push(k);
q = C.qc(p, byId, NOW);
ok(blocks(q).length === 0, "complete product has no blocks: " + JSON.stringify(blocks(q)));

// negatives on judgments
k.lik = ""; q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "A5" && /likelihood/.test(x.msg)), "a judgment without a likelihood word blocks"); k.lik = "likely";
k.conf = ""; q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "A5" && /confidence/.test(x.msg)), "a judgment without confidence blocks"); k.conf = "moderate";
const t0 = k.text; k.text = "Further strikes are expected."; q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "A5" && /Cite/.test(x.msg)), "an uncited judgment blocks");
k.text = "Further strikes may follow [F1.I1]."; q = C.qc(p, byId, NOW); ok(q.some((x) => x.id === "A6" && /may/.test(x.msg)), "hedging word warns");
k.text = "Further strikes are very unlikely [F1.I1]."; q = C.qc(p, byId, NOW); ok(q.some((x) => x.id === "A6" && /very unlikely/.test(x.msg)), "text likelihood that contradicts the picked word warns");
k.text = "Further strikes are likely [F1.I1]."; q = C.qc(p, byId, NOW); ok(!q.some((x) => x.id === "A6"), "matching likelihood word passes");
k.text = t0;

// citations that resolve to nothing
p.blocks.bluf.text += " Also [S4] and [F1.I9]."; q = C.qc(p, byId, NOW);
ok(blocks(q).filter((x) => x.id === "S1").length === 2, "citations to a missing source and a missing item both block");
p.blocks.bluf.text = p.blocks.bluf.text.replace(" Also [S4] and [F1.I9].", "");

// uncited figures in the situation
p.blocks.situation.text += "\nOfficials say 40 people were killed."; q = C.qc(p, byId, NOW);
ok(q.some((x) => x.id === "S5"), "an uncited casualty figure warns");
p.blocks.situation.text = p.blocks.situation.text.split("\n")[0];

// map rules: the legend must match the symbols shown
snip.legend = ["strike", "clash"]; q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "F4" && /does not show/.test(x.msg)), "a legend listing an unshown symbol blocks");
snip.legend = []; q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "F4" && /missing from the legend/.test(x.msg)), "a symbol missing from the legend blocks");
snip.legend = ["strike"];
p.figs[0].caption = ""; q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "F1"), "a figure without a caption blocks"); p.figs[0].caption = "Reported strike area";
q = C.qc(p, byId, NOW + 30 * 3600e3); p.asOf = NOW + 30 * 3600e3; q = C.qc(p, byId, NOW + 30 * 3600e3); ok(q.some((x) => x.id === "F8"), "a snip older than 24 h before the as-of time warns"); p.asOf = NOW;
p.asOf = NOW + 3600e3; q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "H3"), "an as-of time in the future blocks"); p.asOf = NOW;
q = C.qc(p, { }, NOW); ok(blocks(q).some((x) => x.id === "F0"), "a figure whose snip was deleted blocks");

// AI authority
p.blocks.bluf.origin = "ai"; p.blocks.bluf.approved = false;
q = C.qc(p, byId, NOW); ok(blocks(q).some((x) => x.id === "A11"), "unapproved AI text blocks");
let r = C.release(p, byId, { ackWarnings: true }, NOW); ok(r.error === "ai-unapproved", "release refuses unapproved AI text");
r = C.release(p, byId, { ackWarnings: true, override: "Commander needs it now, accept risk" }, NOW); ok(r.error === "ai-unapproved", "unapproved AI text is never released, even with an override reason");
p.blocks.bluf.approved = true;
q = C.qc(p, byId, NOW); ok(!blocks(q).some((x) => x.id === "A11"), "approved AI text passes");
p.blocks.bluf.origin = "analyst";

// sources and warnings
p.srcs.push({ title: "Insurer note", url: "https://example.org/c", src: "Insurer", stype: "", pub: null, cap: NOW, fp: "" });
q = C.qc(p, byId, NOW); ok(["S4", "S3", "S6"].every((x) => ids(q).includes(x)), "a source without type, publish time or fingerprint, never cited, warns");
r = C.release(p, byId, {}, NOW); ok(r.error === "unacknowledged", "warnings must be acknowledged before release");
r = C.release(p, byId, { ackWarnings: true, actor: "FOX6", digest: "d".repeat(64) }, NOW);
ok(r.rec && r.rec.v === 1 && r.rec.by === "FOX6" && r.rec.blocks === 0 && r.rec.warns > 0 && r.rec.override === null && r.rec.digest.length === 64, "release record: version, actor, QC counts, no override");
p.releases.push(r.rec);
p.title = ""; ok(C.release(p, byId, { ackWarnings: true, override: "short" }, NOW).error === "blocked", "an override reason under 10 characters is refused");
r = C.release(p, byId, { ackWarnings: true, override: "Time-critical: commander asked for it now" }, NOW + 60e3);
ok(r.rec && r.rec.v === 2 && r.rec.blocks >= 1 && /commander/.test(r.rec.override) && r.rec.findings.some((x) => /H1/.test(x)), "an override release records the reason and the rules not met");
p.title = "Hormuz";
const i1 = C.releaseInput(p, byId); snip.caption = "x"; ok(C.releaseInput(p, byId) === i1, "release digest input ignores the snip's own caption when the figure has one");
p.figs[0].caption = "changed"; ok(C.releaseInput(p, byId) !== i1, "release digest input changes when the figure caption changes");

// data statistics
const st = C.stats(p, byId);
ok(st.n === 3 && st.sources === 3 && st.mapped === 2 && st.linked === 3, "stats: items counted once, sources, mapped and linked (" + JSON.stringify([st.n, st.sources, st.mapped, st.linked]) + ")");
ok(st.official === 1 && st.types.some((t) => t[0] === "official" && t[2] === 1) && st.days.length === 14 && st.from && st.to, "stats: source types and the 14-day series");
p.figs.push({ clip: "c1", caption: "same snip twice" }); ok(C.stats(p, byId).n === 3, "an item on two figures counts once"); p.figs.pop();
const many = C.makeSnip({ id: "c2", P: snip.P, baseAttr: "x", items: Array.from({ length: 6 }, (_, i) => ({ no: "R" + (i + 1), title: "Statement " + i, url: "https://gov.example/" + i, src: "Ministry", claim: true, fp: String(i).repeat(64) })) }, NOW);
const p2 = C.newProduct(store, "sitrep", {}, NOW); p2.figs.push({ clip: "c2", caption: "x" });
const q2 = C.qc(p2, { c2: many }, NOW);
ok(q2.some((x) => x.id === "D1") && q2.some((x) => x.id === "D2"), "one-source and mostly-official reporting both warn");

// store hygiene
const bad = C.normStore({ schema: "osap-rb/1", clips: [{ id: "x", kind: "evidence" }, null, { id: "c", kind: "snip" }], products: [{ id: "p", tpl: "nope" }] });
ok(bad.clips.length === 1 && bad.products.length === 0, "the store drops unknown clip kinds and templates");
ok(C.normStore({ schema: "other" }).clips.length === 0, "a foreign store is not read");
ok(C.safeUrl("javascript:alert(1)") === "" && C.safeUrl("https://a.b/c") === "https://a.b/c", "only http(s) links survive");

// ---------- data set SITREP ("Make sitrep" on a data set tab, owner 2026-12-23) ----------
{
  const T = Date.UTC(2026, 11, 23, 5, 0), src = (id, name) => ({ id, name });
  const recs = [
    { layer: "scam", type: "event", title: "Shwe Kokko: new sites", ts: "2026-09-18", place: "Shwe Kokko", lat: 16.85, lon: 98.51, prec: "approx", src: src("irr", "The Irrawaddy"), url: "https://irr.example/1", recorded: "2026-09-26" },
    { layer: "scam", type: "claim", title: "Ministry says sites cleared", ts: "2026-08-02", lat: 1, lon: 1, prec: "none", src: src("min", "Ministry"), url: "https://min.example/2" },
    { layer: "scam", type: "report", lf: true, title: "Police raid scam house in Prachin Buri", orig: "ตำรวจ", ts: "2026-12-22T06:13", place: "Prachin Buri", lat: 14.05, lon: 101.37, prec: "approx", src: src("lf-a", "Outlet A"), url: "https://a.example/raid" },
    { layer: "infra", type: "observation", rfi: true, rfiId: "9", kind: "rfi", title: "New possible radar emitter near grid X", ts: "2026-12-22T06:13", lat: 14, lon: 101, prec: "approx", src: src("rfi", "Sentinel-1") },
    { layer: "presence", type: "report", title: "Port project", ts: "2026-12-22", src: src("p", "P") },
    { sof: true, title: "A map marker", src: src("m", "M") },
  ];
  const pool = [
    ["th", "2026-12-23T02:20", "Government says no data leaked after transport system crash", "รัฐบาล", "Outlet B", "https://b.example/1", "", "m", "", "scam"],
    ["th", "2026-12-22T06:13", "Police raid scam house in Prachin Buri", "", "Outlet A", "https://a.example/raid", "", "", "", "scam"],
    ["th", "2026-12-21T10:00", "Myanmar court jails 18 Thais over online scam", "", "Outlet C (via Bing News search)", "https://c.example/1", "", "s", "", "scam"],
    ["th", "2026-12-21T09:00", "Court in Myanmar jails 18 Thais for online scams", "", "Outlet D", "https://d.example/1", "", "g", "", "scam"],
    ["th", "2026-12-20T09:00", "Bad link scam", "", "Outlet E", "javascript:alert(1)", "", "", "", "scam"],
  ];
  const mk = () => C.makeDs({ view: "scam", name: "Scam centers", cc: "th", ccName: "Thailand", period: "last 7 days", box: [5, 97, 21, 106], cover: { read: 7, want: 7, from: "2026-12-17", to: "2026-12-23" }, recs, pool,
    past: [{ layer: "scam", type: "event", title: "Older raid", ts: "2026-07-01", src: src("x", "X"), url: "https://x.example" }, { layer: "scam", rfi: true, title: "radar", ts: "2026-07-01", src: src("rfi", "S") }] }, T);
  const ds = mk(), R = ds.items.filter((x) => x.id[0] === "R"), H = ds.items.filter((x) => x.id[0] === "H");
  ok(!/radar|Port project|map marker/i.test(JSON.stringify(ds)) && ds.found.locked === 3, "owner-only records (radar emitters, the presence tabs) and map markers never enter a sitrep");
  ok(["rfi", "locked", "rfiId"].every((k) => C.dsOwnerOnly({ title: "x", [k]: 1 })) && C.dsOwnerOnly({ title: "x", url: "https://s/locked/live-rfi/a.json" }) && !C.dsOwnerOnly(recs[0]), "the owner-only rule");
  ok(R.length === 3 && ds.found.recs === 2 && R.every((x) => !/Prachin/.test(x.t)), "a headline sorted in automatically is not a researched record");
  ok(H.length === 5 && H.filter((x) => /Prachin/.test(x.t)).length === 1, "the layer's copy and the pool's copy of one headline are one item");
  ok(H.find((x) => /Prachin/.test(x.t)).la === 14.05 && H.find((x) => /Prachin/.test(x.t)).mt, "the one kept has the position and the machine-translation mark");
  ok(R.find((x) => /Ministry/.test(x.t)).la === null, "prec none is never drawn, whatever coordinates a record carries");
  const old = R.find((x) => x.past); ok(old && old.on === 0 && C.dsCounts(ds, T).recs === 2, "records dated before the period are offered but not ticked");
  ok(H.find((x) => /Outlet D/.test(x.src)).g === H.find((x) => /Outlet C/.test(x.src)).id && C.dsLines(ds).news.some((l) => l.all.length === 2), "two outlets' headlines on one story print as one line with both links");
  ok(H.find((x) => x.src === "Outlet E").url === "", "a link that is not http(s) is dropped");
  ok(ds.order[0] !== "H1" && H[0].id === "H1", "stories with the tab's own words are ticked before the plain newest");
  const st2 = C.emptyStore(), p = C.newProduct(st2, "dataset", { title: "Scam centers, Thailand" }, T); p.ds = ds;
  const au = C.dsAutoText(ds, T); p.blocks.bluf.text = au.bluf; p.blocks.bluf.auto = true; p.blocks.gaps.text = au.gaps; ds.cap = au.cap;
  ok(p.no === "OSAP-DS-20261223-01" && p.kjs.length === 0, "numbered OSAP-DS, with no key judgments");
  const ids = (now = T) => C.qc(p, {}, now).map((x) => x.sev[0] + x.id);
  ok(!ids().some((x) => x[0] === "b"), "a fresh draft has nothing that blocks export: " + ids().join(","));
  ok(ids().includes("wA12") && ids().includes("wT1") && ids().includes("wC3"), "it warns: automatic wording, unchecked translation, old records");
  ok(/96 days ago/.test(au.bluf) && !/likely|assess|confidence/i.test(au.bluf + au.gaps), "the draft wording states the age and makes no judgment");
  p.blocks.bluf.text = "Scam raids will likely rise [H1]."; ok(ids().includes("wI1"), "a likelihood word is flagged: information only");
  p.blocks.bluf.text = "An outlet said “raids are likely” [" + ds.order[0] + "]."; ok(!ids().includes("wI1"), "a quoted likelihood word is not");
  const cited = ds.items.find((x) => x.id === ds.order[0]); cited.on = 0; ok(ids().includes("bS1"), "citing a line that was unticked blocks export"); cited.on = 2;
  ds.cover = { read: 3, want: 7 }; ok(ids().includes("wC1"), "days of news that could not be read are flagged"); ds.cover = { read: 7, want: 7 };
  const mt = ds.items.find((x) => x.mt && x.on === 2); mt.ok = true; ds.items.filter((x) => x.mt).forEach((x) => { x.ok = true; }); ok(!ids().includes("wT1"), "a checked translation is no longer flagged");
  const d1 = C.releaseInput(p, {}); ds.pages = 2; ok(C.releaseInput(p, {}) === d1 && ids().includes("wL3"), "the page count warns but is not part of the content hash");
  cited.t += "!"; ok(C.releaseInput(p, {}) !== d1, "changing a line changes the hash");
  ds.items.forEach((x) => { x.on = 0; }); p.blocks.bluf.text = "x"; ok(ids().includes("bP1") && C.release(p, {}, { ackWarnings: true }, T).error === "blocked", "nothing ticked: no export");
  ok(C.normStore({ schema: "osap-rb/1", clips: [], products: [{ id: "a", tpl: "dataset" }, { id: "b", tpl: "dataset", ds: { items: [] } }] }).products.length === 1, "a damaged data set draft is dropped from the store");
}

/* ---- war SITREP ("Make sitrep" on a war tab) ---- */
{
  const T = Date.parse("2027-01-02T01:00Z"), from = T - 7 * 864e5;
  const it = (o) => ({ date: "2027-01-01T10:00", outlet: "Outlet A", lang: "en", fp: "a".repeat(64), ...o });
  const items = [
    it({ title: "Drone strike on Examplegrad kills three people", link: "https://a.example/1", geo: { n: "Examplegrad", la: 50.1, lo: 30.2, p: "city" } }),
    it({ title: "Examplegrad drone strike kills three people", link: "https://b.example/1", outlet: "Outlet B" }),
    it({ title: "Shelling reported in Sample region", link: "https://a.example/2", geo: { n: "Sample region", la: 49, lo: 31, p: "province" } }),
    it({ title: "Telegram post by X", link: "https://t.me/x/1", notext: 1 }),
    it({ title: "PLANTED radar emitter", link: "https://a.example/3", rfi: true }), it({ title: "PLANTED too", link: "https://a.example/locked/live-rfi/x", layer: "scam" }),
    it({ title: "Too old", link: "https://a.example/4", date: "2026-12-20T10:00" }), it({ title: "Bad link", link: "javascript:alert(1)" }),
  ];
  const pool = [["ua", "2027-01-01T09:00", "Same link again", "", "Outlet A", "https://a.example/1", "", ""], ["th", "2027-01-01T09:00", "Other country", "", "Outlet Z", "https://z.example/1", "", ""], ["ua", "2027-01-01T09:00", "Talks set for next month", "Перемовини", "Outlet C", "https://c.example/1", "", "m"]];
  const c = C.wsCandidates({ from, to: T, items, pool, ccs: ["ua", "ru"] }), R = c.rows, all = JSON.stringify(R);
  ok(c.counts.locked === 2 && !/PLANTED/.test(all), "war SITREP: owner-only records are never offered");
  ok(c.counts.silent === 1 && !/Telegram post/.test(all), "a post held only as a link is counted, not offered");
  ok(!/Too old|Other country/.test(all), "reports outside the period or the war's countries are not offered");
  ok(R.filter((x) => x.url === "https://a.example/1").length === 1, "one link is offered once");
  ok(R.find((x) => x.t === "Bad link").url === "", "a link that is not http(s) is dropped from the picker");
  const pr = R.find((x) => /Sample/.test(x.t)); ok(pr.place === "Sample region" && pr.la === null, "a place known only to the province keeps its name and gets no position");
  ok(R.find((x) => /Talks/.test(x.t)).mt === true, "a machine-translated headline is marked");
  const g = C.wsGroups(R).find((x) => x.all.length > 1); ok(g && g.outlets === 2, "two outlets on one story are one group");

  const st = C.emptyStore(), p = C.newProduct(st, "weekly", { title: "Example war" }, T), ws = p.ws = C.newWs({ cf: "x", name: "Example war", ccs: ["ua"], sides: ["A", "B"], from, to: T }, T);
  p.asOf = T; ok(/^OSAP-WS-20270102-01$/.test(p.no) && p.kjs.length === 0, "numbered OSAP-WS, no key judgments");
  const k1 = C.wsAdd(ws, [R[0], R[1]]), k2 = C.wsAdd(ws, [R.find((x) => /Talks/.test(x.t))]), t1 = C.wsAdd(ws, [R[0]], "tl");
  ok(k1.id === "K1" && k1.srcs.length === 2 && k1.srcs.every((s) => s.ok === null) && k1.map && !k2.map, "an added report starts with every source unread; only one with a position is on the map");
  const q = (now = T) => C.qc(p, {}, now).map((x) => x.sev[0] + x.id), has = (x) => q().includes(x);
  ok(has("bA1") && has("bS7"), "no BLUF and no source ticked both block the export: " + q().join(","));
  ok(C.release(p, {}, { ackWarnings: true }, T).error === "blocked", "a blocked SITREP is not released");
  k1.t = "Officials said a drone strike on Examplegrad killed three people on 1 Jan."; k2.t = "Talks are set for February, the ministry said."; t1.t = "Three people were killed in Examplegrad, officials said.";
  [k1, k2, t1].forEach((x) => { x.srcs.forEach((s) => { s.ok = T; }); x.sec = "Strikes"; });
  p.blocks.bluf.text = "Officials say three people were killed in Examplegrad [K1]."; p.blocks.gaps.text = "No independent count was found.";
  ok(!q().some((x) => x[0] === "b"), "sources read and wording written: nothing blocks: " + q().join(","));
  const flag = (txt, id, m) => { const b = p.blocks.bluf.text; p.blocks.bluf.text = txt; const h = q(); p.blocks.bluf.text = b; ok(h.includes(id), m + ": " + h.join(",")); };
  flag("Officials say it ended [K9].", "bS1", "citing an item that is not there blocks");
  flag("A new strike is likely, officials said [K1].", "wJ1", "a likelihood word is flagged");
  flag("Officials said yesterday three people died [K1].", "wJ2", "a relative day is flagged");
  k1.la = 95; ok(q().some((x) => x === "bM1"), "an impossible position blocks"); k1.la = 50.1;
  ok(C.wsLetters(ws).map((l) => l.L).join("") === "A" && C.wsLetters(ws)[0].la === 50.1, "map letters follow the page");
  const d1 = C.releaseInput(p, {}); ws.pages = 3; ok(C.releaseInput(p, {}) === d1, "the page count is not part of the content hash"); ws.pages = 1;
  k1.srcs[0].ok = null; ok(C.releaseInput(p, {}) !== d1, "unticking a source changes the hash"); k1.srcs[0].ok = T;
  const nx = C.newWs({ cf: "x", name: "Example war", ccs: ["ua"], sides: [], from, to: T }, T);
  ok(C.wsCarry(nx, ws) === 1 && C.wsCarry(nx, ws) === 0 && nx.tl[0].srcs[0].ok === T, "an earlier timeline carries over once, with its ticks");
  for (let i = 0; i < 60; i++) C.wsAdd(ws, [R[0]]); ok(ws.items.length === C.WS_LIM.items && C.wsAdd(ws, [R[0]]) === null, "the item limit holds");
  ok(C.normStore({ schema: "osap-rb/1", clips: [], products: [{ id: "a", tpl: "weekly" }, { id: "b", tpl: "weekly", ws: { items: [] } }, { id: "c", tpl: "weekly", ws: { items: [], tl: [], stats: [] } }] }).products.length === 1, "a damaged war SITREP draft is dropped from the store");
}

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
