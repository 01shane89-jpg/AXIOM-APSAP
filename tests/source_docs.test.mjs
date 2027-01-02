// Follow it to the source (rules srcdoc-v1): tools/source_docs_lib.mjs, netlify/functions/osap-source-docs.mjs and the pure parts
// of assets/osap-source-docs.js. No network: every fetch is a stand-in.
// Run from the repo root: node tests/source_docs.test.mjs   (needs npm ci --prefix netlify for the PDF reader)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { gzipSync } from "node:zlib";
import { parseWords, countWords, passages, htmlText, unjoin, hostKind, edgarItems, fedregItems, govinfoItems, hansardItems, searchOne, readDoc, committeeItems, committeeRows, COMMITTEE_PAGES, HOUSE, houseMeetings, transcriptList, docLinks, COMMITTEES, pinnedGet, closedAddr, acrossFilings, COLLECTIONS, MAX_DOC, siteMap, whiteHouseItems, remarkItems, treasuryItems, ofacItems, usgsItems, siteHost, robotsOk, searchSite, forgetLists } from "../tools/source_docs_lib.mjs";
import handler, { useDeps, pdfPages, PER_MIN } from "../netlify/functions/osap-source-docs.mjs";
let fails = 0, n = 0;
function ok(c, m) { n++; if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + m); }
const PUB = async () => [{ address: "93.184.216.34" }], html = (s, o = {}) => new Response(s, { headers: { "content-type": "text/html" }, ...o }), js = (o, status = 200) => Response.json(o, { status });

// words
ok(JSON.stringify(parseWords('Megaspeed “grand jury” megaspeed a')) === '["Megaspeed","grand jury"]' && parseWords(" a ! ") === null, "words: phrases stay whole, repeats and single letters go, nothing usable is null");
// text and passages
const page = "<html><head><title>Q&amp;A</title><script>var Megaspeed=1</script></head><body><p>First line about chips.</p><p>The company received a grand&nbsp;jury subpoena about Megaspeed.</p></body></html>";
const gj = countWords("grand jury"), G = passages(["WAIVER OF TRIAL BY JURY. A grand total.", "A grand\njury subpoena."], gj), G0 = passages(["WAIVER OF TRIAL BY JURY."], gj);
ok(gj.join("|") === "grand jury|grand|jury" && G0.counts["grand jury"] === 0 && G0.counts.jury === 1 && G.counts["grand jury"] === 1 && G.passages[0].page === 2, "two words side by side are also counted as a phrase: \"trial by jury\" is not a grand jury, and the phrase comes first");
ok(countWords('Megaspeed "grand jury"').join("|") === "Megaspeed|grand jury" && countWords('one two three four five').length === 5 && countWords("a !") === null, "quoted phrases and long lists get no added phrase");
const P = passages([htmlText(page)], ["Megaspeed", "grand jury", "export"]);
ok(P.counts.Megaspeed === 1 && P.counts["grand jury"] === 1 && P.counts.export === 0 && P.total === 1 && /subpoena/.test(P.passages[0].text), "passages: words in scripts do not count, a phrase is found across a hard space, an absent word is 0");
const far = passages(["Megaspeed " + "x. ".repeat(600) + "Megaspeed subpoena", "nothing", "subpoena"], ["Megaspeed", "subpoena"]);
ok(far.passages[0].words.length === 2 && far.passages.some((p) => p.page === 3), "the passage with the most different words comes first, each with its page");
ok(passages(["reexport"], ["export"]).total === 0 && passages(["Subpoenas"], ["subpoena"]).total === 1, "a word matches from its start only, in any case");
ok(unjoin("tesƟmony leŌ wriƩen Ōsaka") === "testimony left written Ōsaka", "joined letters a PDF stores wrongly are put back, a real capital Ō stays");
ok(hostKind("https://docs.house.gov/x") === "official" && hostKind("https://hansard.parliament.uk/") === "official" && hostKind("https://gov.example.com/") === "other" && hostKind("https://notgov.uk/") === "other", "official is read from the domain, not from a lookalike");
// collections
const hit = (form, id = "0001045810-26-000101:nvda.htm") => ({ _id: id, _source: { adsh: "0001045810-26-000101", ciks: ["0001045810"], display_names: ["NVIDIA CORP  (NVDA)  (CIK 0001045810)"], form, file_date: "2026-12-09" } });
const E = edgarItems({ hits: { hits: [hit("10-Q"), hit("10-Q"), hit("4", "0001045810-26-000101:f4.htm"), hit("8-K", "0001045810-26-000101:../x.htm")] } });
ok(E.length === 1 && E[0].cik === "1045810" && E[0].u === "https://www.sec.gov/Archives/edgar/data/1045810/000104581026000101/nvda.htm" && /NVIDIA/.test(E[0].who), "EDGAR: one item per file; insider-trading forms (private people) and a bad path are left out");
ok(fedregItems({ results: [{ html_url: "https://www.federalregister.gov/documents/x", document_number: "2026-1", publication_date: "2026-11-25", title: "T", type: "Rule" }, { html_url: "javascript:alert(1)" }] }).map((x) => x.read).join() === "https://www.govinfo.gov/content/pkg/FR-2026-11-25/html/2026-1.htm", "Federal Register: read from GovInfo; a bad link is dropped");
ok(govinfoItems({ results: [{ collectionCode: "CHRG", packageId: "CHRG-1", title: "Hearing" }, { collectionCode: "USCOURTS", packageId: "USCOURTS-1", title: "A v. B" }] }).length === 1, "GovInfo: court records (private people) are left out");
ok(hansardItems({ Contributions: [{ DebateSectionExtId: "ABCDEF12-3456", SittingDate: "2026-12-01T00:00:00", DebateSection: "Chips", House: "Lords" }] })[0].u.includes("/Lords/2026-12-01/"), "Hansard: the link goes to the debate");
const gq = JSON.parse(COLLECTIONS.congress.request({ words: ["Megaspeed"], from: "2026-10-01", to: "2026-12-23" })[1].body).query;
ok(gq === "Megaspeed AND publishdate:range(2026-10-01,2026-12-23) AND collection:(CREC OR CHRG OR CRPT OR CPRT OR BILLS)", "GovInfo: the query is the form its search answers (others gave a 500 on 23 Dec 2026)");
const pq = JSON.parse(COLLECTIONS.presdocs.request({ words: ["Cuba"], from: "", to: "" })[1].body).query, pdoc = COLLECTIONS.presdocs.parse({ count: 2, results: [{ collectionCode: "CPD", packageId: "DCPD-202600013", granuleId: null, title: "Order", dateIssued: "2026-01-09" }, { collectionCode: "USCODE", packageId: "USCODE-2024-title22", granuleId: "USCODE-2024-title22-chap69A-subchapIII-sec6082", title: "Liability", dateIssued: "2024-12-31" }] });
ok(pq === "Cuba AND collection:(CPD OR USCODE)" && pdoc.items[0].read === "https://www.govinfo.gov/content/pkg/DCPD-202600013/html/DCPD-202600013.htm" && /edition/.test(pdoc.items[1].note) && pdoc.items[1].read.endsWith("/USCODE-2024-title22-chap69A-subchapIII-sec6082.htm"), "presidential documents and the U.S. Code: found by the codes GovInfo answers to, and the law says which edition");
let tries = 0; const once = await searchOne("fedreg", { words: ["x1"] }, { fetch: async () => (++tries === 1 ? new Response("", { status: 500 }) : js({ results: [], count: 0 })) });
ok(once.state === "ok" && tries === 2, "a one-off error is asked again");
const bad = await searchOne("fedreg", { words: ["x1"] }, { fetch: async () => new Response("", { status: 500 }) }), busy = await searchOne("congress", { words: ["x1"] }, { fetch: async () => new Response("", { status: 429 }) }), dead = await searchOne("fedreg", { words: ["x1"] }, { fetch: async () => { throw new Error("x"); } });
ok(bad.state === "failed" && busy.state === "busy" && dead.state === "failed" && [bad, busy, dead].every((x) => x.why), "a collection that fails says so and is never an empty result");
// reading: the address guard
let got = 0; const never = async () => { got++; return html(page); };
for (const u of ["http://127.0.0.1/", "https://localhost/", "file:///etc/passwd", "https://169.254.169.254/latest", "https://user:pw@example.com/", "nonsense"]) ok(!(await readDoc(u, { fetch: never, lookup: PUB })).ok, "refused: " + u);
ok(!(await readDoc("https://inside.example.com/", { fetch: never, lookup: async () => [{ address: "93.184.216.34" }, { address: "10.0.0.5" }] })).ok && got === 0, "a name that points at a private address is refused, and none of these was fetched");
const hops = []; const redir = await readDoc("https://a.example.com/", { lookup: PUB, fetch: async (u) => { hops.push(u); return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/" } }); } });
ok(!redir.ok && hops.length === 1, "a redirect to a private address is refused");
const loop = []; ok(!(await readDoc("https://a.example.com/", { lookup: PUB, fetch: async (u) => { loop.push(u); return new Response(null, { status: 302, headers: { location: u } }); } })).ok && loop.length < 10, "an endless redirect stops");
ok(!(await readDoc("https://a.example.com/", { lookup: PUB, fetch: async () => html("<title>Request Access</title>") })).ok, "a wall page is 'not read', never 'words not found'");
ok(!(await readDoc("https://a.example.com/", { lookup: PUB, fetch: async () => html("x", { headers: { "content-type": "text/html", "content-length": String(MAX_DOC + 1) } }) })).ok, "a file over the size limit is refused");
const d404 = await readDoc("https://a.example.com/", { lookup: PUB, fetch: async () => new Response("no", { status: 404 }) }); ok(!d404.ok && d404.why, "a missing page says why");
// addresses that must never be reached, by what a name resolves to
const CLOSED = ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.100.100.200", "0.0.0.0", "224.0.0.1", "::1", "::", "fd00:ec2::254", "fe80::1", "::ffff:169.254.169.254", "::7f00:1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2001:0:7f00:1::", "junk"];
got = 0; const shut = []; for (const a of CLOSED) { const d = await readDoc("https://a.example.com/", { fetch: never, lookup: async () => [{ address: a }] }); if (d.ok || !closedAddr(a)) shut.push(a); }
ok(!shut.length && got === 0, "private, local, carrier and cloud-metadata addresses, IPv4 and IPv6, are refused before a request " + JSON.stringify(shut));
ok(!closedAddr("93.184.216.34") && !closedAddr("2606:2800:220:1:248:1893:25c8:1946"), "public IPv4 and IPv6 addresses are open");
got = 0; const names = { "a.example.com": "93.184.216.34", "b.example.com": "169.254.169.254" }; let asks = 0;
ok(!(await readDoc("https://a.example.com/", { lookup: async (h) => [{ address: names[h] }], fetch: async () => { asks++; return new Response(null, { status: 302, headers: { location: "https://b.example.com/latest/meta-data" } }); } })).ok && asks === 1, "a redirect to a public name that points at the metadata address is refused");
// the connection itself, against a real server on this computer: DNS that changes after the check
let hits = 0; const srv = createServer((q, r) => { hits++; if (q.url === "/bomb") { r.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }); return r.end(gzipSync(Buffer.alloc(MAX_DOC + 1024, 97))); } r.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }); r.end(gzipSync(page)); }).listen(0, "127.0.0.1"); await new Promise((d) => srv.once("listening", d));
const port = srv.address().port; let turn = 0;
const rebind = await readDoc("http://a.example.com/", { lookup: async () => [{ address: turn++ ? "127.0.0.1" : "93.184.216.34" }], fetch: (u, o) => pinnedGet(u, { ...o, lookup: async () => [{ address: "127.0.0.1" }] }) });
ok(!rebind.ok && /does not open this address/.test(rebind.why) && hits === 0, "DNS that turns private after the check: the connection itself refuses, nothing is reached");
let turn2 = 0; const rebind2 = await readDoc("http://a.example.com/", { lookup: async () => [{ address: turn2++ ? "127.0.0.1" : "93.184.216.34" }] });
ok(!rebind2.ok && /does not open this address/.test(rebind2.why) && turn2 === 2 && hits === 0, "the same with the fetch OSAP really uses");
let used = null; pinnedGet("http://a.example.com/", { lookup: async () => [{ address: "93.184.216.34" }], request: (u, o) => { o.lookup("a.example.com", { all: true }, (e, l) => { used = l; }); return { on() {}, end() {} }; } }); await new Promise((d) => setTimeout(d, 5));
ok(used && used.length === 1 && used[0].address === "93.184.216.34", "the connection goes to exactly the address that was checked");
// the size limit counts what comes out of compression; only this test sends the request to the local server
const local = (u, o) => pinnedGet(u, { ...o, lookup: PUB, request: (x, q, cb) => httpRequest({ host: "127.0.0.1", port, path: x.pathname, headers: q.headers, signal: q.signal, agent: false }, cb) });
const zip = await readDoc("http://a.example.com/", { lookup: PUB, fetch: local }), bomb = await readDoc("http://a.example.com/bomb", { lookup: PUB, fetch: local });
ok(zip.ok && passages(zip.pages, ["Megaspeed"]).total === 1, "a compressed page is read"); ok(!bomb.ok && /too large/.test(bomb.why), "a small file that unpacks past the size limit is refused"); srv.closeAllConnections(); srv.close();
const alive = setInterval(() => {}, 50), slow = pinnedGet("http://a.example.com/", { lookup: () => new Promise(() => {}), signal: AbortSignal.timeout(30) }).then(() => 0, () => 1); ok(await slow === 1, "a site that never answers is cut off by the time limit"); clearInterval(alive);
let read = 0; const zipFile = await readDoc("https://a.example.com/x.zip", { lookup: PUB, fetch: async () => new Response(new ReadableStream({ pull(c) { read++; c.enqueue(new Uint8Array(1024)); } }, { highWaterMark: 0 }), { headers: { "content-type": "application/zip" } }) });
ok(!zipFile.ok && /another kind of file/.test(zipFile.why) && read === 0, "another file type is refused before any of it is loaded");
ok(!(await readDoc("https://a.example.com/", { lookup: PUB, fetch: async () => html("<title>Page Not Found | GovInfo</title><p>Sorry, nothing.</p>") })).ok && (await readDoc("https://a.example.com/", { lookup: PUB, fetch: async () => html("<title>Missing persons: 404 cases</title><p>Some text.</p>") })).ok, "a not-found page sent as if it were fine is 'not read', never 'words not found'");
// a page built to make the reader slow
const t1 = Date.now(); for (const bit of ["<!--", "<script", "<", "<p ", "<title>"]) { const x = bit.repeat(4e5); htmlText(x); } ok(Date.now() - t1 < 4000, "a page of unclosed marks does not stall the reader (" + (Date.now() - t1) + " ms)");
ok(htmlText("a<!-- x --><SCRIPT>bad()</script >b <style>c</style> 1 < 2") === "a b 1 < 2", "comments, scripts and styles go; a lone < stays");
// a two-page PDF, read with the real PDF reader
function pdf(texts) {
  const o = ["<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${texts.map((_, i) => 4 + i * 2 + " 0 R").join(" ")}]/Count ${texts.length}>>`, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  texts.forEach((t, i) => { const s = `BT /F1 12 Tf 50 700 Td (${t}) Tj ET`; o.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`); });
  let b = "%PDF-1.4\n"; const at = o.map((x, i) => { const p = b.length; b += `${i + 1} 0 obj${x}endobj\n`; return p; }), xr = b.length;
  return Buffer.from(b + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${at.map((x) => String(x).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`, "latin1");
}
const PDF = pdf(["Opening remarks", "We have terminated business with Megaspeed"]), pd = await readDoc("https://a.example.com/t.pdf", { lookup: PUB, pdf: pdfPages, fetch: async () => new Response(PDF, { headers: { "content-type": "application/pdf" } }) });
ok(pd.ok && pd.type === "pdf" && pd.pages.length === 2 && passages(pd.pages, ["Megaspeed"]).passages[0].page === 2 && /^[0-9a-f]{64}$/.test(pd.sha256), "a PDF is read page by page, with its fingerprint");
const scan = await readDoc("https://a.example.com/s.pdf", { lookup: PUB, pdf: async () => ({ pages: ["", " "], title: "" }), fetch: async () => new Response(PDF, { headers: { "content-type": "application/pdf" } }) });
ok(!scan.ok, "a scanned PDF with no text is 'not read', never 'words not found'");

// the function
const logs = [], log = console.log; const quiet = async (f) => { console.log = (...a) => logs.push(a.join(" ")); try { return await f(); } finally { console.log = log; } };
const ME = { mid: { id: "m", app_metadata: { roles: ["mid"] } }, free: { id: "f", app_metadata: { roles: [] } } }; let who = null, fetches = 0;
const REAL = globalThis.fetch; globalThis.fetch = async () => { throw new Error("no network in this test"); };
const net = async (u) => { fetches++; return /example\.com/.test(u) ? html(page) : js({ results: [], count: 0, hits: { hits: [] } }); };
process.env.OSAP_EARLY_ACCESS = "off"; useDeps({ who: async () => who, fetch: net, lookup: PUB });
const call = (qs, o) => quiet(async () => { const r = await handler(new Request("https://osap.test/api/source-docs" + qs, o)); return { s: r.status, j: await r.json() }; });
let r = await call(""); ok(r.s === 200 && r.j.need === "full" && r.j.collections.length === 14, "anyone may ask which collections there are");
ok((await call("?q=Megaspeed")).s === 401, "signed out: 401"); who = ME.free;
ok((await call("?q=Megaspeed")).s === 402 && (await call("?open=https://a.example.com/&q=x1")).s === 402 && (await call("?company=1&q=x1")).s === 402 && (await call("?site=example.com&q=x1")).s === 402 && fetches === 0, "the Free plan: 402 on search, one site, reading and company check, and nothing was fetched");
who = ME.mid; ok((await call("?q=a")).s === 400 && (await call("?q=Megaspeed", { method: "POST" })).s === 405, "no usable word: 400; only GET");
r = await call("?q=Secretword&from=2026-10-01&to=bad"); ok(r.s === 200 && r.j.collections.length === 13 && r.j.from === "2026-10-01" && r.j.to === "", "a paid plan (here an old Mid account) searches every collection; a bad date is dropped");
r = await call("?open=" + encodeURIComponent("https://a.example.com/secretpath") + "&q=Megaspeed"); ok(r.j.ok && r.j.total === 1 && r.j.host === "other" && !("pages" in r.j), "a document comes back as passages, never whole");
r = await call("?open=https://10.0.0.1/&q=Megaspeed"); ok(r.s === 200 && r.j.ok === false && r.j.why && !("total" in r.j), "an unread document carries no count");
ok(!/secret|Megaspeed|example\.com/i.test(logs.join("\n")), "the log holds no searched word and no address");
let last; for (let i = 0; i <= PER_MIN; i++) last = await call("?q=zz"); ok(last.s === 429, "more than " + PER_MIN + " a minute: 429"); globalThis.fetch = REAL;
ok(!(await acrossFilings("12x", ["a1"], { fetch: never })).ok, "a company number must be digits");

// the committees' own sites, transcripts by others, and the documents a page links to
const FA = "democrats-foreignaffairs.house.gov", PDFU = `https://${FA}/wp-content/uploads/2026/12/Teter-TI_Redacted.pdf`;
const ci = committeeItems(FA, [{ date: "2026-12-07T10:00", title: { rendered: "Teter TI_Redacted &#038; more" }, source_url: PDFU }, { title: "A page", url: `https://${FA}/2026/11/x/` }, { title: "Elsewhere", url: "https://evil.example.com/" }, { title: "", url: `https://${FA}/y/` }, { title: "Photo", source_url: `https://${FA}/a.jpg` }]);
ok(ci.length === 2 && ci[0].title === "Teter TI Redacted & more" && ci[0].date === "2026-12-07" && ci[0].kind === "Committee document" && ci[1].date === "2026-11", "a committee site's files and pages, only on that site, never a picture or an unnamed page");
const site = (fn) => ({ fetch: async (u) => fn(new URL(u)), now: () => 1e13 });
const cs1 = await searchOne("committees", { words: ["Teter"], from: "2026-11-30", to: "2026-12-31" }, site((u) => (u.hostname === "www.banking.senate.gov" ? new Response("", { status: 500 }) : u.hostname in COMMITTEE_PAGES ? new Response(u.hostname[0] === "o" ? "<rss><channel>" : "SearchResults__list") : js(u.hostname !== FA ? [] : /media/.test(u.pathname) ? [{ date: "2026-12-07T10:00", title: { rendered: "Teter" }, source_url: PDFU }, { date: "2025-01-07T10:00", title: { rendered: "Teter old" }, source_url: `https://${FA}/old.pdf` }] : [{ title: "On Teter", url: `https://${FA}/2026/12/on/` }]))));
ok(cs1.state === "ok" && cs1.items.map((x) => x.title).join() === "Teter,On Teter" && /Senate Banking/.test(cs1.partial) && !/House/.test(cs1.partial), "documents first, dates kept to, and a committee that did not answer is named");
ok((await searchOne("committees", { words: ["x1"] }, site(() => { throw new Error("down"); }))).state === "failed" && Object.keys(COMMITTEES).every((h) => /\.(house|senate)\.gov$/.test(h)), "no committee answered: failed, not empty");
const LI = (date, href, t) => `<li class="SearchResults__item"><p class="Heading Heading--time mb-1">${date}</p><a class="L" target="_self" href="${href}"><h2 class=" ArticleTitle">${t}\n</h2></a></li>`;
const SF = "www.foreign.senate.gov", PG = '<div class="SearchResults__summary">' + LI("12.18.2026", `https://${SF}/press/a`, "Shaheen &amp; Coons on Nvidia") + LI("September 29, 2026", `https://${SF}/download/12/01/2025/120225_allen_testimonypdf`, `https://${SF}/download/x`) + LI("", "https://evil.example.com/a", "Elsewhere"), RSS = "<rss><channel><title>S</title><item><title>Staley Transcript</title><link>https://oversight.house.gov/release/staley/</link><pubDate>Wed, 26 Aug 2026 19:36:54 +0000</pubDate></item></channel></rss>";
const sf = committeeItems(SF, committeeRows(SF, PG)), ov = committeeItems("oversight.house.gov", committeeRows("oversight.house.gov", RSS));
ok(sf.length === 2 && sf[0].title === "Shaheen & Coons on Nvidia" && sf[0].date === "2026-12-18" && sf[0].kind === "Committee page" && sf[1].title === "120225 allen testimonypdf" && sf[1].date === "2026-09-29" && sf[1].kind === "Committee document", "a Senate search page: pages and files with their dates, an unnamed file by its address, never another site " + JSON.stringify(sf.map((x) => [x.title, x.date])));
ok(ov.length === 1 && ov[0].title === "Staley Transcript" && ov[0].date === "2026-08-26" && ov[0].who === "House Oversight", "House Oversight's own search");
const cs2 = await searchOne("committees", { words: ["Nvidia"] }, site((u) => (u.hostname === SF ? new Response(PG) : u.hostname === "www.judiciary.senate.gov" ? new Response("<html>a new design</html>") : u.hostname in COMMITTEE_PAGES ? new Response(u.hostname.startsWith("over") ? RSS : '<ol class="SearchResults__list">') : js([]))));
ok(cs2.items.length === 3 && /Senate Judiciary\.$/.test(cs2.partial) && !/Armed|Foreign|Oversight/.test(cs2.partial), "a committee page that changed its design is named as not searched, never read as empty");
const tr0 = Date.now(); committeeRows(SF, "SearchResults__list" + '<li class="SearchResults__item"><a '.repeat(2e5)); ok(Date.now() - tr0 < 4000, "a hostile search page stays quick");
const HM = (id, t, day, sub) => `<item><guid>${id}</guid><title>${t}</title><description>${sub}&lt;br /&gt;Meeting Date: Wednesday, ${day} 2:00 PM</description><link>http://docs.house.gov/Committee/Calendar/ByEvent.aspx?EventID=${id}</link></item>`, HF = (x) => `<rss><channel><title>U.S. House - Committee Meeting Feed</title>${x}</channel></rss>`;
const hd = await searchOne("house", { words: ["Baltic", "chips"], to: "2026-12-31" }, site((u) => (u.search === "?Code=JU00" ? new Response("", { status: 500 }) : new Response(HF(u.search === "?Code=FA00" ? HM(1, "Baltic\nSecurity", "December 9, 2026", "Europe Subcommittee") + HM(2, "Oceans", "December 9, 2026", "Full Committee") + HM(3, "Chips next year", "January 9, 2027", "Full Committee") : "")))));
ok(hd.items.length === 1 && hd.items[0].title === "Baltic Security" && hd.items[0].date === "2026-12-09" && hd.items[0].who === "House Foreign Affairs, Europe Subcommittee" && hd.items[0].u === "https://docs.house.gov/Committee/Calendar/ByEvent.aspx?EventID=1" && hd.partial === "Did not answer, so not searched: Judiciary.", "House meetings: found by title, dates kept to, a committee that did not answer is named");
ok(Object.keys(HOUSE).length === 21 && houseMeetings("<html>down for repair</html>") === null, "a page that is not the feed is not read as an empty one");
const hl = docLinks('<a href="http://docs.house.gov/m/HHRG-119-FA14-Wstate-A-U1.pdf">x</a><a href="http://docs.house.gov/m/HHRG-119-FA14-Bio-A.pdf">b</a><a href="http://docs.house.gov/m/HHRG-119-FA14-TTF-A.pdf">f</a>', "https://docs.house.gov/Committee/Calendar/ByEvent.aspx?EventID=1");
ok(hl.length === 1 && hl[0].u === "https://docs.house.gov/m/HHRG-119-FA14-Wstate-A-U1.pdf", "a meeting page: the statement over https, never the witness's biography or disclosure form");
const XML = "<url><loc>https://www.techpolicy.press/transcript-of-nvidia-ceo-testimony/</loc>\n<lastmod>2026-12-04T01:00Z</lastmod></url><url><loc>https://www.techpolicy.press/an-essay-on-nvidia/</loc></url><url><loc>https://evil.example.com/transcript-nvidia/</loc></url>";
ok((await searchOne("transcripts", { words: ["Nvidia"] }, site(() => new Response("", { status: 500 })))).state === "failed", "the transcript list could not be read: failed, not empty");
const ts = await searchOne("transcripts", { words: ["Nvidia", "Megaspeed"] }, site(() => new Response(XML))); ok(transcriptList(XML).length === 1 && ts.items.length === 1 && ts.items[0].title === "Transcript of nvidia ceo testimony" && /not by the committee/.test(ts.items[0].note), "a transcript by others is found by any of the words and called unofficial");
const DJ = (t, p = "opa/pr/x", d = "1796731200") => ({ title: t, url: "https://www.justice.gov/" + p, date: d }), dj = (results, count = results.length) => site(() => js({ metadata: { resultset: { count: String(count) } }, results }));
const d1 = await searchOne("justice", { words: ["divert", "U.S."], from: "2026-01-01" }, dj([DJ("Three Charged With Conspiring to Divert U.S. Technology", "opa/pr/a"), DJ("Same, Divert U.S.", "usao-sdny/pr/a"), DJ("Man Diverted U.S. Goods", "opa/pr/old", "1500000000"), DJ("Unrelated", "opa/pr/b")], 60));
ok(d1.items.length === 1 && d1.items[0].date === "2026-12-08" && /not a finding of guilt/.test(d1.items[0].note) && /newest 50 of 60/.test(d1.partial), "Justice Department: national releases with all the words in the title, dates kept to, a charge is called an accusation, and a cut list says so");
ok((await searchOne("justice", { words: ["Nvidia"] }, dj([DJ("Unrelated")], 278000))).state === "failed", "Justice Department: a search that ignored the words is a failure, never a list of other cases");
ok((await searchOne("justice", { words: ["zz"] }, dj([]))).state === "ok" && (await searchOne("justice", { words: ["zz"] }, site(() => new Response("", { status: 503 })))).state === "failed", "Justice Department: nothing found and no answer are told apart");
const dl = docLinks('<a class="x" href="/up/A%20b.pdf">here</a><a href="https://x.example.com/c.pdf#p2"><b>The</b> letter</a><a href="/up/A%20b.pdf">again</a><a href="http://x.example.com/d.pdf">d</a><a href="javascript:x.pdf">e</a><a href="/page">f</a>', "https://a.example.gov/n/");
ok(dl.length === 2 && dl[0].u === "https://a.example.gov/up/A%20b.pdf" && dl[0].t === "A b.pdf" && dl[1].t === "The letter (c.pdf)", "a page's linked PDFs, once each, https only");
const tl0 = Date.now(); docLinks("<a href=".repeat(3e5), "https://a.example.gov/"); docLinks("<a ".repeat(3e5), "https://a.example.gov/"); ok(Date.now() - tl0 < 4000, "a hostile page of links stays quick");

// the page's own parts
const S = createRequire(import.meta.url)("../assets/osap-source-docs.js");
const sug = S.suggest(["Nvidia chips diverted by Megaspeed, US says", "Megaspeed probe widens", "China denies Nvidia chips claim about Megaspeed"].map((t) => [0, 0, 0, 0, 0, t]), ["megaspe"]).map((x) => x.w);
ok(sug[0] === "Megaspeed" && sug[1] === "Nvidia" && !sug.includes("China") && !sug.includes("US"), "words to start from: the names the headlines share, not countries");
ok(S.shift("2026-12-18T10:00", -90) === "2026-09-19" && S.shift("", 3) === "", "dates start 90 days before the first report");
const L = S.line({ v: "diff", t: "Hearing", d: "2026-10-14", pg: "61", u: "https://docs.house.gov/x", q: "We terminated", typed: 1, n: "Differs", h: "ab".repeat(32), at: "2026-12-23T08:00:00Z" });
ok(/Says something different/.test(L) && /PDF page 61/.test(L) && /typed or edited by the analyst/.test(L) && /SHA-256 abab/.test(L), "a reading in the saved trail carries page, link, fingerprint and that the passage was typed");
const all = Object.values(S.SAYS).join(" "); ok(!/\b(true|false|proves|confirms)\b/i.test(all), "no reading rules the claim true or false");
const src = readFileSync("assets/osap-source-docs.js", "utf8"), sw = readFileSync("sw.js", "utf8"); ok(sw.includes('"assets/osap-source-docs.js"') && /does not settle the claim by itself/.test(src), "the page script is in the offline list and says a document does not settle the claim");
// the White House, the president's words, the Treasury, the Geological Survey, and one site the analyst names (28 Dec 2026)
{
  const O = (words, x = {}) => ({ words, from: "", to: "", ...x }), xml = (s) => new Response(s, { headers: { "content-type": "application/xml" } }), none = () => new Response("", { status: 404 });
  const site = (m) => { const asked = []; return { asked, lookup: PUB, fetch: async (u) => { u = String(u); asked.push(u); const k = Object.keys(m).find((x) => u.startsWith(x)); return k ? m[k](u) : none(); } }; };
  const maps = '<sitemapindex><sitemap><loc>https://www.whitehouse.gov/post-sitemap.xml</loc></sitemap><sitemap><loc>https://www.whitehouse.gov/post-sitemap2.xml</loc></sitemap><sitemap><loc>https://evil.example.com/post-sitemap3.xml</loc></sitemap></sitemapindex>';
  const wh = "https://www.whitehouse.gov/", p1 = `<urlset><url><loc>${wh}presidential-actions/2026/05/imposing-sanctions-on-cuba/</loc><lastmod>2026-05-02T00:00:00Z</lastmod></url><url><loc>${wh}fact-sheets/2025/01/cuba/</loc></url><url><loc>${wh}gallery/cuba/</loc></url></urlset>`;
  ok(siteMap("<html>") === null && siteMap(p1).pages.length === 3 && siteMap(maps).maps.length === 3, "a site map is read, and a page that is not one is not an empty list");
  ok(whiteHouseItems(siteMap(p1).pages).map((x) => x.kind + "|" + x.title + "|" + x.date).join() === "Presidential action|Imposing sanctions on cuba|2026-05,White House fact sheet|Cuba|2025-01", "White House: orders and fact sheets by their address, dated by month; a gallery is left out");
  forgetLists(); let w = site({ [wh + "sitemap_index.xml"]: () => xml(maps), [wh + "post-sitemap.xml"]: () => xml(p1), [wh + "post-sitemap2.xml"]: () => new Response("", { status: 500 }) }), r = await searchOne("whitehouse", O(["Cuba"], { from: "2026-01-01" }), w);
  ok(r.state === "ok" && r.total === 1 && /Part of the site's list/.test(r.partial) && !w.asked.some((u) => /evil/.test(u)), "White House: dates hold, half a list says so, and another host's list is not opened");
  forgetLists(); ok((await searchOne("whitehouse", O(["Cuba"]), site({}))).state === "failed", "White House: no list is a failure, not nothing found");
  const row = (href, t, d) => `<div class="ArticleBlock"><div class="Heading--overline">${d}</div><h2 class="x"><a href="${href}">${t}</a></h2></div>`;
  r = COLLECTIONS.remarks; ok(remarkItems("<html>nothing") === null && /unofficial/i.test(r.name) && /Senate Democratic Caucus/.test(r.covers), "the president's remarks: another page is a failure, and the list says who typed them up");
  const T = treasuryItems({ items: [{ url: "/news/press-releases/sb1", title: "Treasury sanctions X", date: "2026-05-07T00:00:00" }, { url: "https://evil.example.com/", title: "x" }] }), F = ofacItems([{ url: "/recent-actions/20260507", title: "Cuba-related Designations", date: "2026-05-07" }, { url: "javascript:alert(1)", title: "x" }]);
  ok(T.length === 1 && T[0].u === "https://home.treasury.gov/news/press-releases/sb1" && F.length === 1 && F[0].u === "https://ofac.treasury.gov/recent-actions/20260507", "Treasury and OFAC: links are built on their own sites only");
  forgetLists(); r = await searchOne("treasury", O(["Cuba"]), site({ "https://ofac.treasury.gov/recent-actions/index.json": () => js([{ url: "/recent-actions/20260507", title: "Cuba-related Designations", date: "2026-05-07" }]) }));
  ok(r.state === "ok" && r.total === 1 && /not searched: press releases/.test(r.partial), "Treasury: the half that did not answer is named"); forgetLists();
  ok(usgsItems({ records: [{ indexId: "mcs2026", title: "Mineral commodity summaries 2026", publicationType: { text: "Report" }, displayToPublicDate: "2026-02-01T00:00:00" }, { indexId: "../x", title: "x" }] }).map((x) => x.u + x.date).join() === "https://pubs.usgs.gov/publication/mcs20262026-02-01", "Geological Survey: a bad id is dropped");
  // robots.txt
  ok(robotsOk("User-agent: *\nDisallow: /wp-json/\nAllow: /wp-json/wp/", "/wp-json/wp/v2/posts") && !robotsOk("User-agent: *\nDisallow: /*?s=", "/?s=x") && !robotsOk("User-agent: *\nDisallow: /", "/a") && robotsOk("User-agent: OtherBot\nDisallow: /", "/a") && robotsOk("", "/a") && robotsOk("User-agent: *\nDisallow: /*.pdf$", "/a.pdf?x=1"), "robots.txt: the longest rule wins, wildcards and line ends hold, rules for another robot do not");
  const t0 = Date.now(); robotsOk("User-agent: *\nDisallow: /" + "*a".repeat(240) + "$", "/" + "a".repeat(5000)); ok(Date.now() - t0 < 500, "robots.txt: a hostile rule does not stall it");
  ok(siteHost("Example.com/a") === "example.com" && siteHost("http://10.0.0.1/") === "" && siteHost("") === "" && siteHost("ftp://example.com") === "", "one site: a plain name is enough, an inside address is refused");
  // the site's own search
  const S = "https://sherritt.example.com", post = (link, t, date = "2026-05-07T09:00:00") => ({ link, title: { rendered: t }, date });
  w = site({ [S + "/robots.txt"]: () => new Response("User-agent: *\nDisallow: /private/", { headers: { "content-type": "text/plain" } }), [S + "/wp-json/wp/v2/posts"]: () => js([post(S + "/a/", "Moa &amp; <b>nickel</b>"), post("https://evil.example.net/", "Elsewhere")]), [S + "/wp-json/wp/v2/pages"]: () => js([]), [S + "/wp-json/wp/v2/media"]: () => js([{ source_url: S + "/r.pdf", title: { rendered: "Report" }, date: "2026-02-01" }, { source_url: S + "/r.jpg", title: { rendered: "Photo" }, date: "2026-02-01" }]) });
  r = await searchSite("sherritt.example.com", O(["nickel"], { from: "2026-01-01", to: "2026-12-31" }), w);
  ok(r.state === "ok" && r.items.map((x) => x.title).join() === "Moa & nickel,Report" && w.asked.some((u) => /after=2026-01-01/.test(u) && /before=2026-12-31/.test(u)), "one site: its own search, with the dates; links off the site and pictures are left out");
  w = site({ [S + "/robots.txt"]: () => new Response("User-agent: *\nDisallow: /wp-json/\nSitemap: " + S + "/map.xml", { headers: { "content-type": "text/plain" } }), [S + "/map.xml"]: () => xml(`<urlset><url><loc>${S}/blog/2026/6/23/update-on-nickel</loc></url><url><loc>${S}/about</loc></url></urlset>`) });
  r = await searchSite(S, O(["nickel"]), w);
  ok(r.items.map((x) => x.date + x.title).join() === "2026-06-23Update on nickel" && !w.asked.some((u) => /wp-json/.test(u)) && /not searched/.test(r.covers), "one site: a search its robots.txt closes is not used; its list of pages is, and says it holds addresses only");
  const many = Array.from({ length: 40 }, (_, i) => `<sitemap><loc>${S}/m${i + 1}.xml</loc></sitemap>`).join("");
  w = site({ [S + "/wp-json/wp/v2/"]: () => js([]), [S + "/sitemap.xml"]: () => xml(`<sitemapindex>${many}</sitemapindex>`), [S + "/m1.xml"]: () => xml(`<urlset><url><loc>${S}/first-nickel</loc></url></urlset>`), [S + "/m40.xml"]: () => xml(`<urlset><url><loc>${S}/last-nickel</loc></url></urlset>`) });
  r = await searchSite(S, O(["nickel"]), w); ok(r.total === 2 && /Only part/.test(r.partial) && w.asked.length <= 24, "one site: an empty answer from its search is checked against its list of pages, and of many undated lists both ends are read, never all");
  r = await searchSite(S, O(["nickel"]), site({ [S + "/robots.txt"]: () => new Response("", { status: 403 }) })); ok(r.state === "failed" && /does not let OSAP/.test(r.why), "one site: a refusal is taken as one, and nothing else is asked");
  r = await searchSite(S, O(["nickel"]), site({})); ok(r.state === "failed" && /no search or list/.test(r.why), "one site: nothing to search is a failure, not nothing found");
  w = site({}); r = await searchSite("inside.example.com", O(["x1"]), { ...w, lookup: async () => [{ address: "10.0.0.5" }] }); ok(r.state === "failed" && !w.asked.length, "one site: a name that leads to an inside address is never asked");
  w = site({ [S + "/robots.txt"]: () => new Response("", { status: 302, headers: { location: "http://169.254.169.254/latest/" } }) }); r = await searchSite(S, O(["x1"]), w); ok(r.state === "failed" && w.asked.length === 1, "one site: a redirect to an inside address is not followed");
}
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
