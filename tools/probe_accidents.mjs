// Test only: asks the official air accident investigators' public lists that tools/dense_accidents.mjs reads (or may read) and
// prints status, size and the start of each answer, so their shape can be checked from GitHub's runners. Writes nothing to the repo.
// Usage: node tools/probe_accidents.mjs
import { get, err } from "./dense_lib.mjs";

const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
const URLS = [
  ["aaib-search", "https://www.gov.uk/api/search.json?filter_format=aaib_report&order=-public_timestamp&count=3&fields=title,link,public_timestamp,description,aircraft_category,date_of_occurrence,location,aircraft_type,registration,report_type"],
  ["aaib-finder", "https://www.gov.uk/api/content/aaib-reports"],
  ["ntsb-case", "https://api.ntsb.gov/public/api/Aviation/v1/GetAviationCase/"],
  ["ntsb-case-q", "https://api.ntsb.gov/public/api/Aviation/v1/GetAviationCase/?eventDateFrom=" + since],
  ["ntsb-dict", "https://api.ntsb.gov/public/api/Aviation/v1/GetAviationDataDictionary"],
  ["ntsb-robots", "https://api.ntsb.gov/robots.txt"],
  ["atsb-home", "https://www.atsb.gov.au/"],
  ["atsb-copyright", "https://www.atsb.gov.au/copyright"],
];
for (const [id, url] of URLS) {
  try {
    const t = await get(url, "text", { timeout: 30000 });
    console.log("== " + id + " OK " + t.length + " bytes " + url + "\n" + t.slice(0, 2500).replace(/\s+/g, " ") + "\n");
    if (id === "aaib-search") {
      const j = JSON.parse(t), l = j.results && j.results[0] && j.results[0].link;
      if (l) { const d = await get("https://www.gov.uk/api/content" + l, "text", { timeout: 30000 }); console.log("== aaib-doc " + l + "\n" + d.slice(0, 3000).replace(/\s+/g, " ") + "\n"); }
    }
    if (id === "atsb-home") console.log("links: " + [...new Set([...t.matchAll(/href="([^"]*(investigat|rss|feed|copyright)[^"]*)"/gi)].map((m) => m[1]))].slice(0, 40).join(" "));
  } catch (e) { console.log("== " + id + " FAIL " + err(e) + " " + url + "\n"); }
}
