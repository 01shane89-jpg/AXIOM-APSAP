// Test only: asks the official air accident investigators' public lists that tools/dense_accidents.mjs reads (or may read) and
// prints status, size and the start of each answer, so their shape can be checked from GitHub's runners. Writes nothing to the repo.
// Usage: node tools/probe_accidents.mjs
import { get, err } from "./dense_lib.mjs";

const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
const URLS = [
  ["atsb-copyright", "https://www.atsb.gov.au/copyright-statement"],
  ["atsb-list", "https://www.atsb.gov.au/investigations?atsb_sort=occurrence_date_desc&transport_mode=607"],
  ["atsb-case", "https://www.atsb.gov.au/investigations/ao-2026-108"],
  ["ntsb-avdata", "https://data.ntsb.gov/avdata/"],
  ["ntsb-avdata-dir", "https://data.ntsb.gov/avdata/FileDirectory/"],
];
for (const [id, url] of URLS) {
  try {
    const t = await get(url, "text", { timeout: 30000 });
    const txt = /<html/i.test(t) ? t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<a [^>]*href="([^"]+)"[^>]*>/gi, " [$1] ").replace(/<[^>]+>/g, " ") : t;
    const i = Math.max(0, txt.search(/Creative Commons|licen[cs]e|Investigation|avall|\.zip/i) - 300);
    console.log("== " + id + " OK " + t.length + " bytes " + url + "\n" + txt.replace(/\s+/g, " ").slice(i, i + 4000) + "\n");
    if (id === "never") {
      const j = JSON.parse(t), l = j.results && j.results[0] && j.results[0].link;
      if (l) { const d = await get("https://www.gov.uk/api/content" + l, "text", { timeout: 30000 }); console.log("== aaib-doc " + l + "\n" + d.slice(0, 3000).replace(/\s+/g, " ") + "\n"); }
    }
    if (id === "atsb-home") console.log("links: " + [...new Set([...t.matchAll(/href="([^"]*(investigat|rss|feed|copyright)[^"]*)"/gi)].map((m) => m[1]))].slice(0, 40).join(" "));
  } catch (e) { console.log("== " + id + " FAIL " + err(e) + " " + url + "\n"); }
}
