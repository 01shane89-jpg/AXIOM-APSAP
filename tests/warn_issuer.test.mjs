// One weather service that publishes two feeds is named once, in the daily summary and on the official sources page.
// Run from the repo root: node tests/warn_issuer.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { issuer } from "../tools/warn_issuer.mjs";
import { agencyName } from "../tools/build_gov_sources.mjs";

const { feeds } = JSON.parse(fs.readFileSync("tools/warning_feeds.json", "utf8")), hr = feeds.filter((f) => f.cc === "hr" && /^DHMZ/.test(f.agency));
assert.equal(hr.length, 2, "Croatia's two feeds are listed");
assert.equal(new Set(hr.map((f) => f.agency)).size, 2, "and keep their own names in the feed list, so a failing one can be told apart");
assert.deepEqual([...new Set(hr.map((f) => issuer(f.agency)))], ["DHMZ Croatian Meteorological and Hydrological Service"], "their warnings name one agency");
assert.equal(new Set(hr.map((f) => agencyName(f.agency))).size, 1, "and so does the official sources page");
for (const f of feeds) if (!hr.includes(f)) assert.equal(issuer(f.agency), f.agency, f.agency + " is unchanged");
assert.match(fs.readFileSync("tools/refresh_warnings.mjs", "utf8"), /agency: issuer\(f\.agency\)/, "the warnings job uses it for each warning");
console.log("warning issuer: all passed");
