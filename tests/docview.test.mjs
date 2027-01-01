// The document viewer and Find in report, the parts that need no browser: the viewer counts words exactly as the server does, marks sit on
// the right letters, a whole document is only passed on from sites open for reuse, and a search with dates never lists an undated file.
// Run from the repo root: node tests/docview.test.mjs   (needs npm ci --prefix netlify)
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { countWords, passages, unjoin, showsWhole, wholeDoc, readDoc, searchOne, searchSite, MAX_WHOLE, COMMITTEE_PAGES } from "../tools/source_docs_lib.mjs";
import handler, { useDeps, pdfPages, PER_MIN } from "../netlify/functions/osap-source-docs.mjs";
import { makePdf } from "./docview_fixtures.mjs";
const req = createRequire(import.meta.url), F = req("../assets/osap-find.js"), V = req("../assets/osap-docview.js");
let fails = 0, n = 0; function ok(c, m) { n++; if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + m); }
const J = JSON.stringify, PUB = async () => [{ address: "93.184.216.34" }];

// the same words, the same counts, here and on the server
const Q = ["Megaspeed", "grand jury", 'Megaspeed "grand jury"', "one two three four five", "a !", "", "“grand jury” chips", "O'Brien", "U.S. chips", "x".repeat(200), "chips chips", "中国", "出口 管制", "ประเทศ", "C++ code", '"open phrase', "a b cd"];
ok(Q.every((q) => J(F.terms(q)) === J(countWords(q) || [])), "words are split the same way here and on the server");
const TXT = ["The grand\njury and the GRAND JURY; trial by jury. Reexport, exports. O\u2019Brien and O'Brien. U.S. chips, chipset. 向中国出口芯片，出口 管制。 ในประเทศไทย \u{1D400}chips"];
ok(Q.filter((q) => countWords(q)).every((q) => { const w = countWords(q), c = F.counts(F.scan(TXT[0], w), w.length); return J(passages(TXT, w).counts) === J(Object.fromEntries(w.map((x, i) => [x, c[i]]))); }), "every word is counted the same way here and on the server");
ok(F.scan("向中国出口芯片", ["出口"]).length === 1 && passages(["向中国出口芯片"], ["出口"]).total === 1 && F.scan("Reexport", ["export"]).length === 0, "a word inside unspaced writing is found; in other writing a word is found from its start only");
const h = F.scan("a grand jury, a jury", F.terms("grand jury")), s = F.spots(h);
ok(h.length === 4 && s.length === 2 && s[0].w === 0 && s[1].w === 2, "a phrase is one stop, not three, and its words still count");

// a PDF page's text and where each letter came from
const items = [{ str: "We have tesƟ", hasEOL: false }, { str: "mony about ", hasEOL: true }, { type: "beginMarkedContent" }, { str: "oﬃce leŌ", hasEOL: false }], P = V.pageText(items);
ok(P.text === unjoin("We have tesƟmony about \noﬃce leŌ") && P.text === "We have testimony about \noffice left", "a page's text is built and repaired as the server's");
const at = P.text.indexOf("testimony"), pc = V.pieces(P.segs, { a: at, b: at + 9 }), of = P.text.indexOf("office"), po = V.pieces(P.segs, { a: of, b: of + 6 });
ok(J(pc) === J([{ i: 0, from: 8, to: 12 }, { i: 1, from: 0, to: 4 }]) && J(po) === J([{ i: 2, from: 0, to: 4 }]), "a match over two pieces, and over a joined letter, covers the right letters " + J([pc, po]));
const long = "One. ".repeat(100) + "The company said it had terminated its business with Megaspeed. " + "Two. ".repeat(100), m = F.scan(long, ["Megaspeed"])[0], pa = V.passage(long, m);
ok(/^(One\. )+The company said it had terminated its business with Megaspeed\. (Two\. ?)+$/.test(pa) && V.findPassage(long, pa) >= 0 && V.findPassage(long, pa) < m.a, "a passage is cut at a sentence and can be found again");
const srv = passages([long], ["Megaspeed"]).passages[0].text; ok(V.findPassage(long, srv) >= 0 && V.findPassage(long, srv) <= m.a && V.findPassage(long, "not here at all") === -1, "the passage the server returned is found in the document");
ok(V.passage("Megaspeed", { a: 0, b: 9 }) === "Megaspeed" && V.passage("x".repeat(900) + "Megaspeed" + "y".repeat(900), { a: 900, b: 909 }).includes("Megaspeed"), "a passage always holds its match, even where nothing can be cut");
ok(V.pagesSaid([3, 5, 6, 7, 12]) === "3, 5 to 7 and 12" && V.pagesSaid([4]) === "4" && V.pagesSaid([1, 2]) === "1, 2", "pages are said in words");
const B = (x) => Buffer.from(x); ok(V.kindOf("a.pdf", B("%PDF-1.7")) === "pdf" && V.kindOf("a.docx", B("PK\u0003\u0004x")) === "docx" && V.kindOf("a.xlsx", B("PK\u0003\u0004x")) === "" && V.kindOf("a.txt", B("hi")) === "text" && V.kindOf("page", B("<!doctype html><p>")) === "html" && V.kindOf("a.exe", B("MZ")) === "" && V.kindOf("x.txt", B("%PDF-1.4")) === "pdf", "a file is known by its first bytes, then its name");

// who may be shown whole
const yes = ["https://docs.house.gov/x.pdf", "https://www.govinfo.gov/a", "https://www.army.mil/a", "https://www.gov.uk/a", "https://hansard.parliament.uk/a", "https://eur-lex.europa.eu/a"], notW = ["https://www.imf.org/a.pdf", "https://news.example.com/a", "https://gov.example.com/a", "https://notgov/a", "https://www.un.org/a.pdf", "https://evil.com/?x=.gov", "https://user@evil.com#.gov", "ftp://a.gov/x", "nonsense", "https://fakegov.uk/a"];
ok(yes.every(showsWhole) && !notW.some(showsWhole), "whole documents only from sites that let anyone reuse them " + J([yes.filter((u) => !showsWhole(u)), notW.filter(showsWhole)]));
const PDF = makePdf([{ lines: ["Opening remarks"] }, { lines: ["We have terminated business with Megaspeed"] }, {}]), SCAN = makePdf([{}, {}]);
let got = []; const net = (b, t, over) => async (u) => { got.push(String(u)); return (over && over(String(u))) || new Response(b, { headers: { "content-type": t } }); }, W = (u, f, lookup = PUB) => wholeDoc(u, { lookup, pdf: pdfPages, fetch: f });
let d = await W("https://news.example.com/a.pdf", net(PDF, "application/pdf")); ok(!d.ok && got.length === 0 && /save the file and open it here/.test(d.why), "another site: refused before anything is asked of it, and it says what to do");
d = await W("https://a.house.gov/a.pdf", net(PDF, "application/pdf", (u) => (/house/.test(u) ? new Response(null, { status: 302, headers: { location: "https://cdn.example.com/a.pdf" } }) : null))); ok(!d.ok && d.closed, "a government address that hands over to another site is refused");
d = await W("https://a.house.gov/a.pdf", net(PDF, "application/pdf")); ok(d.ok && d.type === "pdf" && Buffer.compare(d.buf, PDF) === 0 && d.sha256 === createHash("sha256").update(PDF).digest("hex"), "a PDF comes back byte for byte, with its fingerprint");
d = await W("https://a.house.gov/s.pdf", net(SCAN, "application/pdf")); ok(d.ok && d.type === "pdf", "a scan can be looked at");
const sc = await readDoc("https://a.house.gov/s.pdf", { lookup: PUB, pdf: pdfPages, fetch: net(SCAN, "application/pdf") }), sx = await readDoc("https://a.example.com/s.pdf", { lookup: PUB, pdf: pdfPages, fetch: net(SCAN, "application/pdf") }); ok(!sc.ok && sc.scan === true && !sx.ok && sx.scan === false, "a scan is still 'not read', never 'words not found'; only an open site's can be looked at here");
d = await W("https://a.house.gov/big.pdf", net(Buffer.concat([PDF, Buffer.alloc(MAX_WHOLE)]), "application/pdf")); ok(!d.ok && /too large/.test(d.why) && /open it here from your device/.test(d.why), "a PDF too large to pass on says so");
got = []; const shut = []; for (const a of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "::1", "fd00:ec2::254"]) { d = await W("https://a.house.gov/a.pdf", net(PDF, "application/pdf"), async () => [{ address: a }]); if (d.ok) shut.push(a); } ok(!shut.length && !got.length, "an official name that points at a private address is refused before a request " + J(shut));
d = await W("https://a.house.gov/p", net("<title>T</title><p>One <script>bad()</script>two</p>", "text/html")); ok(d.ok && d.type === "page" && d.text === "T\nOne two" && !d.cut, "a page comes back as its text, without scripts");

// the function: who may ask, and what is written down
const logs = [], log = console.log, quiet = async (f) => { console.log = (...a) => logs.push(a.join(" ")); try { return await f(); } finally { console.log = log; } };
let who = null; got = []; process.env.OSAP_EARLY_ACCESS = "off"; useDeps({ who: async () => who, lookup: PUB, fetch: net(PDF, "application/pdf") });
const call = (qs, o) => quiet(async () => handler(new Request("https://osap.test/api/source-docs" + qs, o))), U = "?open=" + encodeURIComponent("https://a.house.gov/secretpath.pdf") + "&whole=1";
ok((await call(U)).status === 401, "signed out: 401"); who = { id: "f", app_metadata: { roles: [] } }; ok((await call(U)).status === 402 && got.length === 0, "the Free plan: 402, and nothing is fetched");
who = { id: "m", app_metadata: { roles: ["full"] } }; let r = await call(U), body = Buffer.from(await r.arrayBuffer());
ok(r.status === 200 && r.headers.get("content-type") === "application/pdf" && r.headers.get("content-disposition") === "attachment" && r.headers.get("x-content-type-options") === "nosniff" && r.headers.get("cache-control") === "no-store" && Buffer.compare(body, PDF) === 0 && +r.headers.get("x-doc-bytes") === PDF.length && r.headers.get("x-doc-sha256") === createHash("sha256").update(PDF).digest("hex"), "the Full plan: the PDF, as a file and never as a page of OSAP's, kept nowhere");
got = []; r = await (await call("?open=" + encodeURIComponent("https://a.house.gov/two.pdf") + "&q=Megaspeed")).json(); const w2 = await call("?open=" + encodeURIComponent("https://a.house.gov/two.pdf") + "&whole=1"); await w2.arrayBuffer(); ok(r.whole === true && !("buf" in r) && !("pages" in r) && got.length === 1 && w2.headers.get("x-doc-sha256") === r.sha256, "passages first, then the whole document: the site is asked once and the bytes are the same");
r = await (await call("?open=https://news.example.com/x.pdf&whole=1")).json(); ok(r.ok === false && /reuse/.test(r.why), "another site through the function: refused, with the reason");
r = await (await call("?open=https://news.example.com/x.pdf&q=Megaspeed")).json(); ok(r.ok && r.whole === false && r.total === 1, "its passages still come");
let last; for (let i = 0; i <= PER_MIN; i++) last = await call("?open=https://news.example.com/&whole=1"); ok(last.status === 429, "more than " + PER_MIN + " a minute: 429");
ok(!/secret|house\.gov|example\.com|Megaspeed/i.test(logs.join("\n")), "the log holds no address and no word");

// dates are kept to (owner's search of 2 Oct to 31 Dec 2026 listed nomination papers from years before)
const SF = "www.foreign.senate.gov", LI = (date, t) => `<li class="SearchResults__item"><p class="Heading Heading--time mb-1">${date}</p><a class="L" href="https://${SF}/download/${t}"><h2 class="x">${t}</h2></a></li>`, PG = '<div class="SearchResults__summary">' + LI("12.18.2026", "cia-cuba") + LI("", "holder-nomination") + LI("", "transcript0721202005") + LI("07.21.2005", "old-dated") + "</div>";
const site = { now: () => 1e13, fetch: async (u) => { const x = new URL(u); return x.hostname === SF ? new Response(PG) : x.hostname === "oversight.house.gov" ? new Response("<rss><channel></channel></rss>") : x.hostname in COMMITTEE_PAGES ? new Response('<div class="SearchResults__summary"></div>') : Response.json([]); } };
let c = await searchOne("committees", { words: ["cia"], from: "2026-10-02", to: "2026-12-31" }, site); ok(c.items.length === 1 && c.items[0].date === "2026-12-18" && c.total === 1 && /^2 more matches carry no date/.test(c.partial) && /Clear the dates/.test(c.partial), "with dates set, undated files are left out and counted: " + c.partial);
c = await searchOne("committees", { words: ["cia"], from: "", to: "" }, site); ok(c.items.length === 4 && !c.partial, "with no dates set, every file is listed");
const MAP = "<urlset><url><loc>https://x.example.com/news/cuba-plan/</loc></url><url><loc>https://x.example.com/2026/11/02/cuba-dated/</loc></url><url><loc>https://x.example.com/2019/11/02/cuba-old/</loc></url></urlset>";
c = await searchSite("x.example.com", { words: ["cuba"], from: "2026-10-01", to: "2026-12-31" }, { lookup: PUB, fetch: async (u) => (/sitemap\.xml$/.test(u) ? new Response(MAP, { headers: { "content-type": "application/xml" } }) : new Response("", { status: 404 })) }); ok(c.items.map((x) => x.date).join() === "2026-11-02," && /may be from outside your dates/.test(c.items[1].note), "one site: undated pages come after the dated ones and say so");

// what ships
const sw = readFileSync("sw.js", "utf8"), src = readFileSync("assets/osap-docview.js", "utf8"), dir = /LIB = "([^"]+)"/.exec(src)[1];
ok(["pdf.min.mjs", "pdf.worker.min.mjs", "LICENSE", "cmaps/UniGB-UCS2-H.bcmap", "standard_fonts/LICENSE_FOXIT", "wasm/jbig2.wasm", "wasm/openjpeg.wasm"].every((f) => existsSync(dir + f)) && !existsSync(dir + "wasm/quickjs-eval.wasm") && !existsSync(dir + "pdf.sandbox.min.mjs") && readFileSync("NOTICE.md", "utf8").includes(dir), "the PDF reader is complete, credited, and without the part that runs a PDF's scripts");
ok(["assets/osap-find.js", "assets/osap-docview.js"].every((f) => sw.includes('"' + f + '"')) && /never sent/.test(src), "both scripts are in the offline list");
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
