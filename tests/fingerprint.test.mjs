#!/usr/bin/env node
// A report's fingerprint changes when the report changes, and not when the data is only refreshed (owner, 1 Jan 2027).
// Runs the page's own canon() from index.html.
// Usage: node tests/fingerprint.test.mjs
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
let n = 0, fails = 0; const ok = (c, m) => { n++; if (!c) fails++; console.log((c ? "PASS " : "FAIL ") + m); };
const html = readFileSync("index.html", "utf8");
const fields = html.match(/FP_FIELDS = (\[[\s\S]*?\]);/), canonSrc = html.match(/^  (function canon\(r\) \{.*\})$/m);
ok(fields && canonSrc, "the field list and canon() are found in index.html");
const canon = new Function("var FP_FIELDS = " + fields[1] + "; return " + canonSrc[1])();
const fp = (r) => createHash("sha256").update(canon(r)).digest("hex");
const rep = { layer: "news", type: "news", cat: "security", title: "Two dead in Havana fire", detail: "Officials said", ts: 1798790000000, datePub: "2027-01-01T14:09", place: "Havana", lat: 23.1, lon: -82.4, prec: "approx",
  url: "https://a.example/1", issued: "2027-01-01T14:09", recorded: "2027-01-01T16:54Z", cites: "AP", killed: 2, src: { name: "CBS News" } };
ok(fp(rep) === fp({ ...rep, recorded: "2027-01-01T17:54Z" }), "a refresh alone leaves the fingerprint as it was");
const change = { title: "Three dead in Havana fire", detail: "x", ts: 1, datePub: "2027-01-02", place: "Matanzas", lat: 23.2, lon: -82.5, url: "https://a.example/2", issued: "2027-01-02", cites: "Reuters", killed: 3, src: { name: "NBC News" } };
const same = Object.keys(change).filter((k) => fp({ ...rep, [k]: change[k] }) === fp(rep));
ok(!same.length, "a change to the report's words, time, place, link, figures or source changes it " + JSON.stringify(same));
console.log(`${n - fails}/${n} passed`); process.exit(fails ? 1 : 0);
