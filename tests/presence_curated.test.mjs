// Hand-checked military and dual-use sites for the presence data sets (tools/presence-sites.json, tools/presence_curated.mjs).
// Checks: the committed file is sealed for the owner key, and reading it sealed fails loudly; where it has been opened (owner key)
// it passes its own rules, every record cites an https source and has a status the map knows; a record with no source, an unknown status, a bad position or a repeated id is refused (so a bad edit fails the refresh job rather than
// shipping); an override corrects a Wikidata record's status, wording and sources and running it twice on the same record (a
// record kept from the last run) adds no duplicate sources; overrides never touch a record from another source.
// Run from the repo root: node tests/presence_curated.test.mjs
import { writeFileSync, mkdtempSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { readCurated, curatedItems, applyOverrides } from "../tools/presence_curated.mjs";
import { isSealed } from "../tools/seal_lib.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const throwsOn = (j) => { const f = join(mkdtempSync(join(tmpdir(), "pcur-")), "p.json"); writeFileSync(f, JSON.stringify(j)); try { readCurated(f); return false; } catch { return true; } };

/* the committed file is sealed for the owner key (locked feature "presence", owner 22 Dec 2026): CI checks that it is sealed and that
   reading it sealed fails loudly; its own records are checked only where it has been opened (OSAP_OWNER_KEY), as the refresh jobs do */
const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "tools", "presence-sites.json");
const sealedNow = isSealed(readFileSync(FILE, "utf8").slice(0, 32));
if (sealedNow) {
  ok(true, "the committed file is sealed for the owner key");
  let msg = ""; try { readCurated(); } catch (e) { msg = e.message; }
  ok(/sealed for the owner key/.test(msg), "reading it sealed fails with a clear message, so a job without the key cannot run on ciphertext");
} else {
  ok(!process.env.CI, "the committed file is sealed (plain is only allowed on a machine that opened it with the owner key)");
  const J = readCurated();
  ok(J.sites.length >= 7, "committed file reads, " + J.sites.length + " sites");
  ok(J.sites.every((s) => s.sources.every((e) => e.url.startsWith("https://"))), "every site cites https sources");
  const all = ["cn", "ru", "ir"].flatMap((a) => curatedItems(a, a + ":site:", J));
  ok(all.every(({ it }) => ["current", "past", "cancelled", "proposed", "unclear"].includes(it.state)), "every status is one the map draws");
  ok(all.every(({ it }) => it.src === "curated" && /^Reported, not verified/.test(it.claim_status) && /Latest source \d{4}-\d{2}-\d{2}; checked \d{4}-\d{2}-\d{2}\.$/.test(it.why)),
    "every record is a claim with its latest-source and checked dates");
  ok(all.every(({ it }) => /^[0-9a-f]{64}$/.test(it.fp)), "every record carries a SHA-256 fingerprint");
  ok(curatedItems("cn", "x:", J).some(({ cc, it }) => cc === "kh" && /Ream/.test(it.name)), "Ream is on Cambodia's page");
  ok(curatedItems("cn", "x:", J).some(({ cc, it }) => cc === "dj" && /Djibouti/.test(it.name)), "the Djibouti base is on Djibouti's page");
}

const good = { reviewed: "2026-12-06", sites: [{ actor: "cn", id: "a", cc: "dj", name: "A", kind: "military_site", lat: 1, lon: 2, prec: "site", state: "current", asof: "2026-01-01", why: "w",
  sources: [{ url: "https://example.org/a", srcname: "Example", t: "t" }] }], overrides: [] };
ok(!throwsOn(good), "a well-formed record is accepted");
ok(throwsOn({ ...good, sites: [{ ...good.sites[0], sources: [] }] }), "a record with no source is refused");
ok(throwsOn({ ...good, sites: [{ ...good.sites[0], sources: [{ url: "http://example.org", srcname: "x" }] }] }), "a non-https source is refused");
ok(throwsOn({ ...good, sites: [{ ...good.sites[0], state: "confirmed" }] }), "an unknown status is refused");
ok(throwsOn({ ...good, sites: [{ ...good.sites[0], lat: 95 }] }), "a bad position is refused");
ok(throwsOn({ ...good, sites: [good.sites[0], good.sites[0]] }), "a repeated id is refused");
ok(throwsOn({ ...good, sites: [{ ...good.sites[0], actor: "us" }] }), "an actor other than cn, ru or ir is refused");
ok(throwsOn({ ...good, reviewed: "" }), "a file with no reviewed date is refused");
ok(throwsOn({ ...good, overrides: [{ actor: "ru", wd: "Q1", asof: "2026-01-01", sources: good.sites[0].sources }] }), "an override with no wording is refused");
ok(throwsOn({ ...good, overrides: [{ actor: "ru", wd: "Q1", asof: "2026-01-01", why: "w", sources: [] }] }), "an override with no source is refused");

/* overrides, on a made-up file (same shape as the real one) */
const J = { reviewed: "2026-12-06", sites: [], overrides: [{ actor: "ru", wd: "Q574818", state: "unclear", asof: "2026-08-20", why: "Now one of the joint training centers (test wording).",
  sources: [{ url: "https://www.aljazeera.com/test", srcname: "Test outlet", t: "t", date: "2026-08-20" }] }] };
const wd = () => ({ cc: "sy", it: { id: "rip:ru:wd:Q574818", src: "wikidata", state: "current", why: "Naval base.", lat: 34.9, lon: 35.87, evidence: [{ src: "https://www.wikidata.org/wiki/Q574818" }], fp: "0" } });
const list = [wd(), { cc: "sy", it: { id: "rip:ru:us:Q574818", src: "uslists", state: "current", why: "Listed.", evidence: [] } }];
ok(applyOverrides("ru", list, J) === 1, "an override corrects one record");
const t = list[0].it, n = t.evidence.length;
ok(t.state === "unclear" && /joint training centers/.test(t.why) && /aljazeera/.test(t.evidence[0].src) && /wikidata/.test(t.evidence[n - 1].src), "status, wording and sources corrected, Wikidata kept as a source");
applyOverrides("ru", list, J);
ok(list[0].it.evidence.length === n, "a second pass adds no duplicate sources");
ok(list[1].it.why === "Listed." && list[1].it.state === "current", "a record from another source is left alone");
ok(applyOverrides("ir", [wd()], J) === 0, "another actor's override does not apply");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
