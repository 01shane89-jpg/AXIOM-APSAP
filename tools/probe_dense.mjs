// Diagnostic: fetch each candidate open-data feed once and record status, size, type and a short sample.
// Writes probe-out/dense.json (uploaded as a run artifact); commits nothing. Run: only=probe-dense.
import fs from "node:fs";
const UA = "AXIOM-OSAP/1.0 (open-source situational awareness; probe)";
const today = new Date().toISOString().slice(0, 10), yday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const C = [
  ["lda-filings-hr1", "https://lda.senate.gov/api/v1/filings/?filing_specific_lobbying_issues=%22H.R.%201%22&filing_year=2025&page_size=5"],
  ["lda-filings-q", "https://lda.senate.gov/api/v1/filings/?filing_year=2025&filing_period=third_quarter&page_size=1"],
  ["lda-issues", "https://lda.senate.gov/api/v1/constants/filing/lobbyingactivityissues/"],
  ["lda-docs", "https://lda.senate.gov/api/redoc/v1/"],
  ["house-ld-index", "https://disclosurespreview.house.gov/ld/ldxmlrelease/"],
  ["fec-bulk-page", "https://www.fec.gov/data/browse-data/?tab=bulk-data"],
  ["fec-pas2", "https://www.fec.gov/files/bulk-downloads/2026/pas226.zip"],
  ["fec-cm", "https://www.fec.gov/files/bulk-downloads/2026/cm26.zip"],
  ["fec-cn", "https://www.fec.gov/files/bulk-downloads/2026/cn26.zip"],
  ["fec-ccl", "https://www.fec.gov/files/bulk-downloads/2026/ccl26.zip"],
  ["fec-pas2-hdr", "https://www.fec.gov/files/bulk-downloads/data_dictionaries/pas2_header_file.csv"],
  ["bioguide-legis", "https://unitedstates.github.io/congress-legislators/legislators-current.json"],
];
const out = [];
async function one([id, url]) {
  const t0 = Date.now(), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 120000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "user-agent": UA, accept: "*/*" } });
    const buf = Buffer.from(await r.arrayBuffer());
    const txt = buf.slice(0, 400).toString("utf8").replace(/\s+/g, " ");
    out.push({ id, url, status: r.status, type: r.headers.get("content-type"), bytes: buf.length, ms: Date.now() - t0, sample: txt });
  } catch (e) { out.push({ id, url, error: String(e.name === "AbortError" ? "timeout" : e.cause?.code || e.message).slice(0, 160), ms: Date.now() - t0 }); }
  finally { clearTimeout(to); }
}
// Different hosts in parallel, a few at a time, so no single service sees more than one request.
for (let i = 0; i < C.length; i += 8) await Promise.all(C.slice(i, i + 8).map(one));
fs.mkdirSync("probe-out", { recursive: true });
fs.writeFileSync("probe-out/dense.json", JSON.stringify(out, null, 1));
for (const o of out) console.log((o.status || "ERR").toString().padEnd(4), String(o.bytes ?? "").padStart(9), o.id.padEnd(22), o.error || (o.type || "").slice(0, 30), (o.sample || "").slice(0, 90));
