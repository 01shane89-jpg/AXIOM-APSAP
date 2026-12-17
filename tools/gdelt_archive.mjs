// GDELT article links into the long-term news archive (collection "gdelt", tools/gdelt_lib.mjs says what is kept and why).
//   node tools/gdelt_archive.mjs [--last YYYY-MM-DD] [--max N] [--minutes M]
// Fetches GDELT's event files day by day, newest first, from --last (default 2026-09-27, the day before OSAP's own index began)
// back to 1 Apr 2013, skipping days already sealed, and seals each day into gdelt-<day>.json.gz on a draft release of its own
// (gdeltarc-<first day>), published (and so locked) every 20 days, then rewrites data/live/news-archive/gdelt-manifest.json. Stops starting days after --minutes (default 40) or --max days (default 60), so an
// hourly run (.github/workflows/gdelt-archive.yml) works through the 13 years a few dozen days at a time and picks up where the
// last run stopped. A day with more than 5% of its files failing to download is tried again next run; files GDELT never
// published (404) are its own gaps: the day is sealed with what exists and records its coverage.
// Needs GITHUB_TOKEN (contents: write). NEWSARC_DRY=1 writes to NEWSARC_OUT instead. Prints days, counts and timings only.
import { pathToFileURL } from "node:url";
import { github, folderStore, putDay, publishBatch, writeManifest } from "./news_archive.mjs";
import { manifestFrom, revOf, DAY_RE } from "./news_archive_lib.mjs";
import { dayFiles, addEvents, rowsOf, daysTodo, a3Map, unzipFirst } from "./gdelt_lib.mjs";

const UA = { "user-agent": "osap-news-archive (+https://osap.axiom-intelligence-systems.com)" };
// Revision 2 (13 Dec 2026, Shane: "Yes, re-seal with full country tags"): rev 1 took actor countries from
// data/basemap/world-countries.js alone, 170 countries without the 28 Asia-Pacific areas the app researches (Thailand, Cambodia,
// China, Japan...), so those rows carried no country code. Rev 2 uses every country the app offers (tools/geo_cc.mjs) and
// re-seals each day under its own releases (gdeltarc-r2-<first day>); the rev 1 files stay locked where they are, and the
// manifest names the one each day replaces.
export const GDELT_REV = 2;
/** Every country the app offers, by ISO alpha-3 (Okinawa is left out: JPN is Japan). */
export async function countryA3() { const { COUNTRIES } = await import("./geo_cc.mjs"); return a3Map(COUNTRIES.filter((c) => c.id !== "oki")); }

async function getFile(url, f) {
  for (let k = 0; k < 3; k++) {
    try {
      const r = await f(url, { headers: UA, signal: AbortSignal.timeout(60000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { if (k === 2) throw e; await new Promise((ok) => setTimeout(ok, 2000 * (k + 1))); }
  }
}
/** One day's rows from GDELT. Returns { rows, files, missing, failed, read, bad }. */
export async function fetchDay(day, a3, f = fetch, conc = 8) {
  const urls = dayFiles(day), arts = new Map();
  let i = 0, missing = 0, failed = 0, read = 0, bad = 0;
  async function worker() {
    while (i < urls.length) {
      const u = urls[i++];
      try {
        const z = await getFile(u, f);
        if (!z) { missing++; continue; }
        const st = addEvents(unzipFirst(z).toString("utf8"), arts, a3, day); read += st.read; bad += st.bad;
      } catch (e) { failed++; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, urls.length) }, worker));
  return { rows: rowsOf(arts), files: urls.length, missing, failed, read, bad, articles: arts.size };
}

export async function run(store, { last = "2026-09-27", max = 60, minutes = 40, f = fetch, now = new Date(), a3: given = null } = {}) {
  const t0 = Date.now(), rels = await store.releases(), a3 = given || await countryA3();
  // a day counts as done only at this revision; rev 1 days are sealed again
  const sealed = manifestFrom(rels, now, "gdelt").days.filter((x) => revOf(x) >= GDELT_REV).map((x) => x.d);
  const todo = daysTodo(sealed, last, max);
  let n = 0; const batch = {};
  for (const d of todo) {
    if (Date.now() - t0 > minutes * 60e3) { console.log(`gdelt: time limit reached after ${n} days`); break; }
    const t = Date.now();
    try {
      const r = await fetchDay(d, a3, f);
      console.log(`gdelt: ${d}: ${r.files} files (${r.missing} missing, ${r.failed} unreadable), ${r.read} events, ${r.articles} links, ${r.rows.length} kept, ${Math.round((Date.now() - t) / 1000)} s`);
      // A file that would not download (network error, 5xx) is our fault to retry: the day waits for the next run if more
      // than 5% of its files failed (or its one file, before 2015). A file GDELT answers 404 for was never published (its
      // feed had outages, e.g. 15 Jun to 1 Jul 2025): that is GDELT's own gap, so the day is sealed with what exists and its
      // coverage says how much; a day with no files at all is sealed empty, so no run asks for it again.
      if (r.failed && (r.files === 1 || r.failed > r.files * 0.05)) { console.error(`::warning::gdelt: ${d} not sealed: ${r.failed} of ${r.files} files would not download; tried again next run`); continue; }
      if (r.missing) console.log(`gdelt: ${d}: GDELT never published ${r.missing} of its ${r.files} files; sealed with coverage ${r.files - r.missing}/${r.files}`);
      if (await putDay(store, rels, d, r.rows, { kind: "gdelt", rev: GDELT_REV }, now, "gdelt", batch, { files: r.files, missing: r.missing + r.failed })) n++;
      if (batch.rel && batch.rel.assets.length >= 20) await publishBatch(store, rels, batch);
    } catch (e) { console.error(`::warning::gdelt: ${d} failed: ${e.message}`); }
  }
  await publishBatch(store, rels, batch);
  await writeManifest(store, rels, now, "gdelt");
  const left = daysTodo(manifestFrom(rels, now, "gdelt").days.filter((x) => revOf(x) >= GDELT_REV).map((x) => x.d), last, 100000).length;
  console.log(`gdelt: sealed ${n} days this run, ${left} days left to ${"2013-04-01"}, ${Math.round((Date.now() - t0) / 60000)} min`);
  return n;
}

async function main() {
  const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const last = arg("--last", "2026-09-27"), max = Number(arg("--max", 60)), minutes = Number(arg("--minutes", 40));
  if (!DAY_RE.test(last) || !(max > 0) || !(minutes > 0)) { console.error("usage: node tools/gdelt_archive.mjs [--last YYYY-MM-DD] [--max N] [--minutes M]"); process.exitCode = 2; return; }
  const dry = /^(1|true)$/.test(String(process.env.NEWSARC_DRY || ""));
  const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPOSITORY || "01shane89-jpg/AXIOM-APSAP";
  if (!dry && !token) { console.error("::warning::gdelt: no GITHUB_TOKEN, nothing sealed"); return; }
  await run(dry ? folderStore(process.env.NEWSARC_OUT || "probe-out/news-archive") : github(repo, token), { last, max, minutes });
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch((e) => { console.error("::warning::gdelt: " + e.message); process.exitCode = 1; });
