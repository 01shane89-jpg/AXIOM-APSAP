// The newest articles worldwide (tools/newest_lib.mjs): every word in the headline, one line per headline, whose time it is, files
// that failed said, nothing but web pages; and it runs only when asked for by name. No network.
//   node tests/newest.test.mjs
import zlib from "node:zlib";
import { rowsOf, match, newest, forget, stamp, HOURS, SLOT } from "../tools/newest_lib.mjs";
import { COLLECTIONS, searchOne } from "../tools/source_docs_lib.mjs";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const NOW = Date.parse("2027-01-02T01:05:00Z"), TOP = Math.floor(NOW / SLOT) * SLOT;
const row = (t, u, x = {}) => ["id", "20270102010000", x.kind || "1", x.site || new URL(u).hostname, u, "", "", (t == null ? "" : `<PAGE_TITLE>${t}</PAGE_TITLE>`) + (x.pub ? `<PAGE_PRECISEPUBTIMESTAMP>${x.pub}</PAGE_PRECISEPUBTIMESTAMP>` : "")].join("\t");
function zip(text) {   // one deflated entry, the way GDELT packs its files
  const name = Buffer.from("a.csv"), raw = Buffer.from(text), d = zlib.deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt16LE(name.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + name.length, 12); e.writeUInt32LE(30 + name.length + d.length, 16);
  return Buffer.concat([h, name, d, c, name, e]);
}
let R = rowsOf([row("Strike on &quot;Quillmoor&quot; depot", "https://a.example/1", { pub: "20270102002000" }), row(null, "https://a.example/2"), row("Broadcast, not a page", "https://a.example/3", { kind: "2" }), "id\t\t1\tx\tjavascript:alert(1)\t<PAGE_TITLE>Bad address here</PAGE_TITLE>",
  row("&#1059;&#1076;&#1072;&#1088; &#1087;&#1086; &#1061;&#1072;&#1088;&#1082;&#1086;&#1074;&#1091;", "https://b.example/1"), row("Dated in the future", "https://a.example/4", { pub: "20280101000000" })].join("\n"), TOP);
ok(R.length === 3 && R[0].t === 'Strike on "Quillmoor" depot', "web pages with a headline only, its marks decoded");
ok(R[0].pub === Date.parse("2027-01-02T00:20:00Z") && R[1].pub === null && R[2].pub === null, "a page's own time is kept, never one in the future");
ok(match(R, ["Удар", "харков"]).length === 1 && match(R, ["удар", "quillmoor"]).length === 0, "every word must be in the headline, in its own language");
R = [{ t: "One story", k: "one story", u: "https://a.example/1", site: "a.example", seen: 2, pub: null }, { t: "One story", k: "one story", u: "https://b.example/1", site: "b.example", seen: 1, pub: null }, { t: "One story", k: "one story", u: "https://b.example/1", site: "b.example", seen: 1, pub: null }];
ok(match(R, ["story"]).length === 1 && match(R, ["story"])[0].sites.size === 2 && match(R, [" "]).length === 0, "one headline on two sites is one line; no words finds nothing");

const files = {}; let asked = [];
const get = async (u) => { asked.push(u); const n = u.split("/").pop(), b = files[n]; if (b === "err") throw new Error("down"); if (!b) return new Response("", { status: 404 }); return new Response(b); };
for (let k = 0; k <= HOURS * 4; k++) for (const s of ["", ".translation"]) files[stamp(TOP - k * SLOT) + s + ".gkg.csv.zip"] = zip(row("Filler headline number " + k + s, "https://f.example/" + k + s));
delete files[stamp(TOP) + ".translation.gkg.csv.zip"]; files[stamp(TOP - SLOT) + ".gkg.csv.zip"] = zip(row("Quillmoor bridge closed", "https://a.example/9"));
let x = await newest({ words: ["quillmoor"] }, get, NOW);
ok(x.total === 1 && /^Read by GDELT: 02 Jan 0045Z; the page gives no time of its own\.$/.test(x.items[0].note) && x.items[0].own === false && !/could not be read/.test(x.partial), "found; the time is GDELT's and says so; a newest file not out yet is not a failure");
ok(asked.every((u) => /^https:\/\/data\.gdeltproject\.org\/gdeltv2\/\d{14}(\.translation)?\.gkg\.csv\.zip$/.test(u) && !/quillmoor/i.test(u)), "the words are never sent to GDELT");
asked = []; await newest({ words: ["filler"] }, get, NOW); ok(asked.length === 1, "a file already read is not fetched again");
forget(); files[stamp(TOP - 5 * SLOT) + ".gkg.csv.zip"] = "err"; delete files[stamp(TOP - 6 * SLOT) + ".gkg.csv.zip"]; files[stamp(TOP - 7 * SLOT) + ".gkg.csv.zip"] = Buffer.from("not a zip");
x = await newest({ words: ["quillmoor"] }, get, NOW); ok(/3 of 26 files could not be read, so some may be missing/.test(x.partial), "files that failed, are missing or are damaged are counted and said");
forget(); x = await searchOne("newest", { words: ["quillmoor"] }, { fetch: async () => { throw new Error("down"); }, now: () => NOW });
ok(x.state === "failed" && x.items.length === 0, "nothing could be read: it says so, never 'nothing found'");
ok(COLLECTIONS.newest.asked === true && Object.values(COLLECTIONS).filter((c) => c.asked).length === 1, "it runs only when asked for by name");
console.log(fails ? fails + " FAILED" : "all passed"); process.exit(fails ? 1 : 0);
