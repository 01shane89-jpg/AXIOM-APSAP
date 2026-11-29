// Refresh of the lobbying trail (tools/billlobby_lib.mjs): Lobbying Disclosure Act reports on lda.gov (keyless public API) that
// name a bill of the current Congress by its number. Only bills past committee referral are asked about (reported or further,
// about 1,900); each run asks at most BUDGET questions, slowly (one every GAP_MS: lda.gov refused a run after 16 questions 3 s apart), never-asked bills first, then any bill that
// changed stage, then any not asked for RECHECK_D days. Reports are filed quarterly, so a weekly look is plenty.
// Writes data/live/congress/<congress>/lobby.json, one bill per line. Stops the run (and keeps what it has) on the first refusal.
import fs from "node:fs";
import { queriesFor, searchUrl, reduceFiling, billRecord, pickBills } from "./billlobby_lib.mjs";

const UA = "AXIOM-OSAP/1.0 (open-source situational awareness; +https://01shane89-jpg.github.io/AXIOM-APSAP/)";
const BUDGET = +(process.env.LOBBY_BUDGET || 24), GAP_MS = 5500, PAGES = 4, RECHECK_D = 7;
const now = new Date(), year = now.getUTCFullYear(), congress = Math.floor((year - 1789) / 2) + 1, fromYear = 1789 + 2 * (congress - 1);
const DIR = "data/live/congress/" + congress, OUT = DIR + "/lobby.json", stamp = now.toISOString().slice(0, 16).replace("T", " ") + "Z";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

let asked = 0, waited = false;
async function get(url) {
  if (asked >= BUDGET) throw Object.assign(new Error("budget"), { budget: true });
  if (asked++) await sleep(GAP_MS);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 45000);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: ctl.signal });
    // one wait when lda.gov says too many (as long as it asks, up to 60 s), then the run stops on a second refusal
    if (r.status === 429 && !waited) { waited = true; const s = Math.min(60, +r.headers.get("retry-after") || 30); console.log("bill lobbying: lda.gov asked to wait", s, "s"); await sleep(s * 1000); asked--; return get(url); }
    if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { stop: r.status === 429 || r.status >= 500 || r.status === 403 });
    return await r.json();
  } finally { clearTimeout(t); }
}

const bills = [];
for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) if (/^(hr|s|hjres|sjres)-\d+\.json$/.test(f)) bills.push(...Object.values(readJson(DIR + "/" + f, {})));
if (!bills.length) { console.log("bill lobbying: no bill records in", DIR); process.exit(0); }
const old = readJson(OUT, { bills: {} }), state = old.bills || {};
const todo = pickBills(bills, state, now, BUDGET, RECHECK_D);
let done = 0, found = 0, stopped = "";
for (const b of todo) {
  const rows = [];
  try {
    for (const q of queriesFor(b.type, b.num)) {
      let url = searchUrl(q, fromYear);
      for (let p = 0; url && p < PAGES; p++) {
        const j = await get(url);
        for (const f of j.results || []) rows.push(reduceFiling(f, b.type, b.num, fromYear));
        url = j.next && /^https:\/\/lda\.gov\/api\/v1\/filings\//.test(j.next) ? j.next : "";
      }
    }
  } catch (e) { if (e.budget) break; stopped = e.message; if (e.stop) break; continue; }
  const rec = billRecord(rows);
  state[b.id] = { at: now.toISOString(), stage: b.stage, ...rec };
  done++; if (rec.nf) found++;
}
const ids = Object.keys(state).sort();
const head = { asof: stamp, congress, src: "Lobbying Disclosure Act reports, lda.gov (U.S. Senate and House of Representatives)",
  note: "Reports whose lobbying activity names the bill by its number. The amount is the report's whole income or expenses for the quarter, for every issue on it, not for this bill alone. A report does not say for or against. Organizations only: lobbyists' names are not kept.",
  checked: ids.length };
const body = "{" + Object.keys(head).map((k) => JSON.stringify(k) + ":" + JSON.stringify(head[k])).join(",") + ",\"bills\":{\n" +
  ids.map((id) => JSON.stringify(id) + ":" + JSON.stringify(state[id])).join(",\n") + "\n}}\n";
if (done) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(OUT, body); }
const due = pickBills(bills, state, now, 1e9, RECHECK_D).length;
console.log("bill lobbying:", done, "bills asked (" + asked + " requests),", found, "with reports;", ids.length, "bills on file,", due, "still due" + (stopped ? "; stopped: " + stopped : ""));
