// The long-term news archive job (rules newsarc-v1; tools/news_archive_lib.mjs says what the archive is).
//   node tools/news_archive.mjs seal                 seal the index day that is 29 days old (still whole); run by the refresh
//                                                    job just before tools/news_index.mjs starts cutting it at 30 days
//   node tools/news_archive.mjs backfill [--from D]  recover days that rolled off before the archive existed from this
//                                                    repository's own history, read through the GitHub API (workflow
//                                                    .github/workflows/news-archive-backfill.yml)
//   node tools/news_archive.mjs manifest             rebuild manifest.json from the release listing
// Needs GITHUB_TOKEN (contents: write) and GITHUB_REPOSITORY. NEWSARC_DRY=1 writes the files to NEWSARC_OUT (default
// probe-out/news-archive) instead of uploading, for a test run. A sealed day is never replaced or deleted by this job.
// Each step prints what it did; nothing an outlet wrote is printed (only days, counts and hashes).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseIndexDay, sealDay, labelOf, manifestFrom, daysToSeal, daysCut, wholeUntil, sealLimit, assetName, releaseTag, MANIFEST_TAG, MANIFEST_NAME, COLLECTIONS, DAY_RE } from "./news_archive_lib.mjs";

const DIR = "data/live/news-index";
const API = "https://api.github.com", UP = "https://uploads.github.com";

/** A small GitHub releases client over fetch. Every call has a time limit; an error names the call, never the token. */
export function github(repo, token, f = fetch) {
  const h = { authorization: "Bearer " + token, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "osap-news-archive" };
  async function call(method, url, body, extra = {}) {
    const r = await f(url, { method, headers: { ...h, ...extra }, body, signal: AbortSignal.timeout(120000) });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(method + " " + url.replace(/\?.*$/, "") + " -> " + r.status + " " + ((j && j.message) || ""));
    return j;
  }
  return {
    async releases() {
      const out = [];
      for (let page = 1; page <= 20; page++) {
        const l = await call("GET", `${API}/repos/${repo}/releases?per_page=100&page=${page}`);
        out.push(...l.filter((x) => x.tag_name === MANIFEST_TAG || Object.values(COLLECTIONS).some((c) => x.tag_name.startsWith(c.prefix))));
        if (l.length < 100) break;
      }
      // a release lists at most its first 1,000 files inline; a year holds at most 366, so the inline list is whole
      return out;
    },
    async ensureRelease(tag, have) {
      const r = have.find((x) => x.tag_name === tag);
      if (r) return r;
      // make_latest false: the desktop app's release stays the repository's latest
      const made = await call("POST", `${API}/repos/${repo}/releases`, JSON.stringify({ tag_name: tag, target_commitish: "main", name: tag === MANIFEST_TAG ? "News archive index" : (tag.startsWith(COLLECTIONS.gdelt.prefix) ? "GDELT article links " : "News archive ") + tag.slice(-4),
        body: "OSAP's long-term news archive (tools/news_archive_lib.mjs, rules newsarc-v1): one gzip file per day of the news search index, headline metadata and links only. Machine-written; each file's label carries its SHA-256.",
        make_latest: "false", draft: false, prerelease: false }), { "content-type": "application/json" });
      made.assets = made.assets || []; have.push(made); return made;
    },
    async upload(rel, name, label, body, type) {
      const a = await call("POST", `${UP}/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}&label=${encodeURIComponent(label)}`, body, { "content-type": type, "content-length": String(body.length) });
      rel.assets.push(a); return a;
    },
    async remove(rel, asset) { await call("DELETE", `${API}/repos/${repo}/releases/assets/${asset.id}`); rel.assets = rel.assets.filter((x) => x.id !== asset.id); },
  };
}

/** A stand-in that writes to a folder (NEWSARC_DRY=1, and the tests). */
export function folderStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const meta = path.join(dir, "releases.json");
  const load = () => (fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, "utf8")) : []);
  const save = (rs) => fs.writeFileSync(meta, JSON.stringify(rs, null, 1));
  let id = 1;
  return {
    async releases() { return load(); },
    async ensureRelease(tag, have) { let r = have.find((x) => x.tag_name === tag); if (!r) { r = { id: Date.now() + id++, tag_name: tag, assets: [] }; have.push(r); save(have); } return r; },
    async upload(rel, name, label, body) {
      if (rel.assets.some((a) => a.name === name)) throw new Error("upload " + name + " -> 422 already_exists");
      fs.mkdirSync(path.join(dir, rel.tag_name), { recursive: true }); fs.writeFileSync(path.join(dir, rel.tag_name, name), body);
      const a = { id: Date.now() + id++, name, label, size: body.length }; rel.assets.push(a);
      const all = load().filter((x) => x.tag_name !== rel.tag_name); all.push(rel); save(all); return a;
    },
    async remove(rel, asset) { rel.assets = rel.assets.filter((x) => x.id !== asset.id); const all = load().filter((x) => x.tag_name !== rel.tag_name); all.push(rel); save(all); },
  };
}

/** Seals one day (never over an existing one). Returns the seal, or null when the day is already in the archive. */
export async function putDay(store, rels, day, rows, source, now = new Date(), col = "osap") {
  const tag = releaseTag(day, col), name = assetName(day, col);
  const rel = await store.ensureRelease(tag, rels);
  if ((rel.assets || []).some((a) => a.name === name)) return null;
  const { body, seal } = sealDay(day, rows, source, now);
  if (!seal.n) { console.log(`archive: ${day} has no rows to keep, not sealed`); return null; }
  await store.upload(rel, name, labelOf(seal), body, "application/gzip");
  console.log(`archive: sealed ${day}: ${seal.n} headlines${seal.left_out ? ` (${seal.left_out} malformed rows left out)` : ""}, ${(seal.bytes / 1e6).toFixed(1)} MB, sha256 ${seal.sha256.slice(0, 16)}…, from ${seal.source.kind}${seal.source.commit ? " " + seal.source.commit.slice(0, 12) : ""}`);
  return seal;
}
/** Rewrites manifest.json from the listing (the only file the job ever replaces: it holds nothing the listing does not). */
export async function writeManifest(store, rels, now = new Date(), col = "osap") {
  const man = manifestFrom(rels, now, col), body = Buffer.from(JSON.stringify(man)), mname = COLLECTIONS[col].manifest;
  const rel = await store.ensureRelease(MANIFEST_TAG, rels);
  const old = (rel.assets || []).find((a) => a.name === mname);
  if (old) await store.remove(rel, old);
  await store.upload(rel, mname, "days " + (man.first || "-") + " to " + (man.last || "-") + ", " + man.days.length + " days", body, "application/json");
  console.log(`archive: ${col} manifest ${man.days.length} days, ${man.first || "-"} to ${man.last || "-"}, ${man.n} headlines`);
  return man;
}
const sealedDays = (rels) => manifestFrom(rels).days.map((x) => x.d);

/** seal: the index days in dir old enough to seal. */
export async function sealIndex(store, dir = DIR, now = new Date()) {
  const rels = await store.releases();
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.js$/.test(f)).map((f) => f.slice(0, 10)) : [];
  const todo = daysToSeal(files, sealedDays(rels), now), cut = daysCut(files, sealedDays(rels), now);
  if (cut.length) console.log(`archive: ${cut.length} older index days are already being cut and wait for the backfill (whole copies from the history): ${cut.join(", ")}`);
  let n = 0;
  for (const d of todo) {
    try {
      const { day, rows } = parseIndexDay(fs.readFileSync(path.join(dir, d + ".js"), "utf8"));
      if (day !== d) throw new Error("file names day " + day);
      if (await putDay(store, rels, d, rows, { kind: "news-index" }, now)) n++;
    } catch (e) { console.error(`::warning::archive: ${d} not sealed: ${e.message}`); }
  }
  // the manifest is rewritten after a new seal, and also whenever it is missing (a rewrite cut off between delete and upload)
  const manRel = rels.find((r) => r.tag_name === MANIFEST_TAG);
  if (n || !manRel || !(manRel.assets || []).some((a) => a.name === MANIFEST_NAME)) await writeManifest(store, rels, now);
  else console.log(`archive: nothing new to seal (${todo.length} candidate days, ${sealedDays(rels).length} days already in the archive)`);
  return n;
}

/** The day file as the index held it whole: at the newest commit that touched it before the index began cutting it (30 days
    after the day began). Read through the GitHub API, so no full-history clone is needed. Null when the history has none. */
export function apiHistory(repo, token, f = fetch) {
  const h = { authorization: "Bearer " + token, "x-github-api-version": "2022-11-28", "user-agent": "osap-news-archive" };
  return async (day) => {
    const p = DIR + "/" + day + ".js";
    const r = await f(`${API}/repos/${repo}/commits?path=${encodeURIComponent(p)}&until=${wholeUntil(day)}&per_page=1`, { headers: { ...h, accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(60000) });
    if (!r.ok) throw new Error("commits for " + day + " -> " + r.status);
    const c = (await r.json())[0];
    if (!c || !c.sha) return null;
    const raw = await f(`${API}/repos/${repo}/contents/${p}?ref=${c.sha}`, { headers: { ...h, accept: "application/vnd.github.raw" }, signal: AbortSignal.timeout(120000) });
    if (raw.status === 404) return null;   // that commit removed the file (a misdated day the index dropped early)
    if (!raw.ok) throw new Error("day file " + day + " -> " + raw.status);
    return { commit: c.sha, text: await raw.text() };
  };
}
/** backfill: every day from `from` up to the day before today's seal day, not in the archive yet, read whole from the history
    (days still in the index included: an index day older than the seal day is already cut). */
export async function backfill(store, history, from, now = new Date()) {
  const rels = await store.releases(), have = new Set(sealedDays(rels)), limit = sealLimit(now);
  let n = 0, missing = 0;
  for (let t = Date.parse(from + "T00:00:00Z"); ; t += 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d >= limit) break;
    if (have.has(d)) continue;
    try {
      const h = await history(d);
      if (!h) { missing++; console.log(`archive: ${d} not found in the history`); continue; }
      const { day, rows } = parseIndexDay(h.text);
      if (day !== d) throw new Error("file names day " + day);
      if (await putDay(store, rels, d, rows, { kind: "git-history", commit: h.commit }, now)) n++;
    } catch (e) { console.error(`::warning::archive: ${d} not recovered: ${e.message}`); }
  }
  await writeManifest(store, rels, now);
  console.log(`archive: backfill recovered ${n} days, ${missing} days not in the history`);
  return n;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const dry = /^(1|true)$/.test(String(process.env.NEWSARC_DRY || ""));
  const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPOSITORY || "01shane89-jpg/AXIOM-APSAP";
  if (!dry && !token) { console.error("::warning::archive: no GITHUB_TOKEN, nothing sealed"); return; }
  const store = dry ? folderStore(process.env.NEWSARC_OUT || "probe-out/news-archive") : github(repo, token);
  const t = Date.now();
  if (cmd === "seal") await sealIndex(store);
  else if (cmd === "backfill") {
    const i = rest.indexOf("--from"), from = i >= 0 ? rest[i + 1] : "2026-09-28";
    if (!DAY_RE.test(from)) throw new Error("--from needs a day, YYYY-MM-DD");
    await backfill(store, dry ? async () => null : apiHistory(repo, token), from);
  } else if (cmd === "manifest") await writeManifest(store, await store.releases());
  else { console.error("usage: node tools/news_archive.mjs seal | backfill [--from YYYY-MM-DD] | manifest"); process.exitCode = 2; return; }
  console.log(`archive: ${cmd} took ${Math.round((Date.now() - t) / 1000)} s`);
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch((e) => { console.error("::warning::archive: " + e.message); process.exitCode = 1; });
