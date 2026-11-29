// Diagnostic: fetch each candidate open-data feed once and record status, size, type and a short sample.
// Writes probe-out/dense.json (uploaded as a run artifact); commits nothing. Run: only=probe-dense.
import fs from "node:fs";
const UA = "AXIOM-OSAP/1.0 (open-source situational awareness; probe)";
const today = new Date().toISOString().slice(0, 10), yday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const C = [
  ["lda-gov-hr1-all", "https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=H.R.%201&page_size=1"],
  ["lda-gov-hr1-after", "https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=H.R.%201&filing_dt_posted_after=2025-01-01&page_size=1"],
  ["lda-gov-hr1-order", "https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=H.R.%201&ordering=-dt_posted&page_size=1"],
  ["lda-gov-hr1-y25", "https://lda.gov/api/v1/filings/?filing_specific_lobbying_issues=H.R.%201&filing_year=2025&page_size=1"],
];
const out = [];
async function one([id, url]) {
  const t0 = Date.now(), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 120000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "user-agent": UA, accept: "*/*" } });
    const buf = Buffer.from(await r.arrayBuffer());
    const txt = buf.slice(0, id.startsWith("lda") ? 700 : 400).toString("utf8").replace(/\s+/g, " ");
    out.push({ id, url, headers: Object.fromEntries([...r.headers].filter(([k]) => /rate|limit|retry|throttle/i.test(k))), status: r.status, type: r.headers.get("content-type"), bytes: buf.length, ms: Date.now() - t0, sample: txt });
  } catch (e) { out.push({ id, url, error: String(e.name === "AbortError" ? "timeout" : e.cause?.code || e.message).slice(0, 160), ms: Date.now() - t0 }); }
  finally { clearTimeout(to); }
}
// Different hosts in parallel, a few at a time, so no single service sees more than one request.
for (let i = 0; i < C.length; i += 8) await Promise.all(C.slice(i, i + 8).map(one));
fs.mkdirSync("probe-out", { recursive: true });
fs.writeFileSync("probe-out/dense.json", JSON.stringify(out, null, 1));
for (const o of out) console.log((o.status || "ERR").toString().padEnd(4), String(o.bytes ?? "").padStart(9), o.id.padEnd(22), o.error || (o.type || "").slice(0, 30), (o.sample || "").slice(0, o.id.startsWith("lda") ? 700 : 90), o.id.startsWith("lda") ? JSON.stringify(o.headers||{}) : "");
