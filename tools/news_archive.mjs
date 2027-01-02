// The long-term news archive job (rules newsarc-v1; tools/news_archive_lib.mjs says what the archive is).
//   node tools/news_archive.mjs seal                 seal the index day that is 29 days old (still whole); run by the refresh
//                                                    job just before tools/news_index.mjs starts cutting it at 30 days
//   node tools/news_archive.mjs backfill [--from D]  recover days that rolled off before the archive existed from this
//                                                    repository's own history, read through the GitHub API (workflow
//                                                    .github/workflows/news-archive-backfill.yml)
//   node tools/news_archive.mjs manifest             rebuild the manifests in data/live/news-archive/ from the release listing
// Needs GITHUB_TOKEN (contents: write) and GITHUB_REPOSITORY. NEWSARC_DRY=1 writes the files to NEWSARC_OUT (default
// probe-out/news-archive) instead of uploading, for a test run. Each run seals into a draft release of its own and publishes it;
// published releases are locked (immutable releases), so a sealed day can never be replaced or deleted. The manifest files
// are written into the working tree; the workflow commits them.
// Each step prints what it did; nothing an outlet wrote is printed (only days, counts and hashes).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseIndexDay, sealDay, labelOf, manifestFrom, manifestText, sameManifest, daysToSeal, daysCut, wholeUntil, sealLimit, assetName, releaseTag, revOf, MANIFEST_DIR, COLLECTIONS, DAY_RE } from "./news_archive_lib.mjs";
import { REPO } from "./repo_home.mjs";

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
  const ours = (tag) => Object.values(COLLECTIONS).some((c) => String(tag || "").startsWith(c.prefix));
  return {
    /** Every archive release, drafts included (a draft is ours only while a run is writing it). */
    async releases() {
      const out = [];
      for (let page = 1; page <= 50; page++) {
        const l = await call("GET", `${API}/repos/${repo}/releases?per_page=100&page=${page}`);
        out.push(...l.filter((x) => ours(x.tag_name)));
        if (l.length < 100) break;
      }
      return out;
    },
    /** A new draft release for one run's days. A draft with the same tag (a run that stopped before publishing) is deleted
        first, and so is any archive draft older than 3 hours; a draft is never public and holds nothing sealed. */
    async draft(tag, have, now = Date.now()) {
      for (const r of have.filter((x) => x.draft && (x.tag_name === tag || now - Date.parse(x.created_at || 0) > 3 * 3600e3))) {
        await call("DELETE", `${API}/repos/${repo}/releases/${r.id}`); have.splice(have.indexOf(r), 1);
        console.log(`archive: cleared an unpublished draft (${r.tag_name})`);
      }
      // make_latest false: the desktop app's release stays the repository's latest
      const made = await call("POST", `${API}/repos/${repo}/releases`, JSON.stringify({ tag_name: tag, target_commitish: "main",
        name: (tag.startsWith(COLLECTIONS.gdelt.prefix) ? "GDELT article links from " : "News archive from ") + tag.replace(/^[a-z]+-/, ""),
        body: "OSAP's long-term news archive (tools/news_archive_lib.mjs, rules newsarc-v1): one gzip file per day, headline metadata and links only. Machine-written and locked once published; each file's label carries its SHA-256.",
        make_latest: "false", draft: true, prerelease: false }), { "content-type": "application/json" });
      made.assets = made.assets || []; have.push(made); return made;
    },
    async upload(rel, name, label, body, type) {
      const a = await call("POST", `${UP}/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}&label=${encodeURIComponent(label)}`, body, { "content-type": type, "content-length": String(body.length) });
      rel.assets.push(a); return a;
    },
    /** Publishes a draft: from here on GitHub keeps its files exactly as they are. */
    async publish(rel) { const r = await call("PATCH", `${API}/repos/${repo}/releases/${rel.id}`, JSON.stringify({ draft: false, make_latest: "false" }), { "content-type": "application/json" }); rel.draft = false; rel.tag_name = r.tag_name; return rel; },
    async drop(rel, have) { await call("DELETE", `${API}/repos/${repo}/releases/${rel.id}`); if (have.includes(rel)) have.splice(have.indexOf(rel), 1); },
  };
}

/** A stand-in that writes to a folder (NEWSARC_DRY=1, and the tests). */
export function folderStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const meta = path.join(dir, "releases.json");
  const load = () => (fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, "utf8")) : []);
  const save = (rel) => { const all = load().filter((x) => x.id !== rel.id); all.push(rel); fs.writeFileSync(meta, JSON.stringify(all, null, 1)); };
  let id = 1;
  return {
    manifestDir: path.join(dir, "manifests"),
    async releases() { return load(); },
    async draft(tag, have) {
      for (const r of have.filter((x) => x.draft && x.tag_name === tag)) { have.splice(have.indexOf(r), 1); fs.writeFileSync(meta, JSON.stringify(load().filter((x) => x.id !== r.id), null, 1)); }
      if (have.some((x) => x.tag_name === tag)) throw new Error("release " + tag + " -> 422 tag already used");
      const r = { id: Date.now() + id++, tag_name: tag, draft: true, assets: [] }; have.push(r); save(r); return r;
    },
    async upload(rel, name, label, body) {
      if (!rel.draft) throw new Error("upload " + name + " -> 422 Cannot upload assets to an immutable release.");
      if (rel.assets.some((a) => a.name === name)) throw new Error("upload " + name + " -> 422 already_exists");
      fs.mkdirSync(path.join(dir, rel.tag_name), { recursive: true }); fs.writeFileSync(path.join(dir, rel.tag_name, name), body);
      const a = { id: Date.now() + id++, name, label, size: body.length }; rel.assets.push(a); save(rel); return a;
    },
    async publish(rel) { rel.draft = false; save(rel); return rel; },
    async drop(rel, have) { if (have.includes(rel)) have.splice(have.indexOf(rel), 1); fs.writeFileSync(meta, JSON.stringify(load().filter((x) => x.id !== rel.id), null, 1)); },
  };
}

/** Seals one day into this run's draft release (made on the first day sealed). Never over a day already sealed. Returns the
    seal, or null when the day is already in the archive or has nothing to keep. */
export async function putDay(store, rels, day, rows, source, now = new Date(), col = "osap", batch = {}, coverage = null) {
  const name = assetName(day, col);
  // a day already sealed is left alone, unless this seal is a newer revision of it (re-derived with corrected rules)
  const rev = (source && source.rev) || 1;
  if (manifestFrom(rels, now, col).days.some((x) => x.d === day && revOf(x) >= rev) || (batch.rel && batch.rel.assets.some((a) => a.name === name))) return null;
  const { body, seal } = sealDay(day, rows, source, now, coverage);
  if (!seal.n && !seal.coverage) { console.log(`archive: ${day} has no rows to keep, not sealed`); return null; }
  if (!batch.rel) batch.rel = await store.draft(releaseTag(day, col, rev), rels, now.getTime());
  await store.upload(batch.rel, name, labelOf(seal), body, "application/gzip");
  console.log(`archive: sealed ${day}: ${seal.n} headlines${seal.left_out ? ` (${seal.left_out} malformed rows left out)` : ""}, ${(seal.bytes / 1e6).toFixed(1)} MB, sha256 ${seal.sha256.slice(0, 16)}…, from ${seal.source.kind}${seal.source.commit ? " " + seal.source.commit.slice(0, 12) : ""}${seal.coverage && seal.coverage.missing ? `, ${seal.coverage.missing} of ${seal.coverage.files} source files never published` : ""}`);
  return seal;
}
/** Publishes this run's draft (locking its days for good); a draft that got no day is deleted. */
export async function publishBatch(store, rels, batch) {
  const rel = batch.rel; batch.rel = null;
  if (!rel) return null;
  if (!rel.assets.length) { await store.drop(rel, rels); return null; }
  await store.publish(rel);
  console.log(`archive: published ${rel.tag_name} with ${rel.assets.length} days; GitHub now keeps those files unchanged`);
  return rel;
}
/** Rewrites a collection's manifest file from the listing (a rebuildable index of published days; nothing sealed lives in it).
    Left alone when only its time would change. */
export async function writeManifest(store, rels, now = new Date(), col = "osap") {
  const man = manifestFrom(rels, now, col), dir = store.manifestDir || process.env.NEWSARC_MANIFEST_DIR || MANIFEST_DIR, file = path.join(dir, COLLECTIONS[col].manifest);
  let old = null; try { old = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { /* none yet */ }
  if (sameManifest(old, man)) { console.log(`archive: ${col} manifest unchanged (${man.days.length} days)`); return man; }
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, manifestText(man));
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
  let n = 0; const batch = {};
  for (const d of todo) {
    try {
      const { day, rows } = parseIndexDay(fs.readFileSync(path.join(dir, d + ".js"), "utf8"));
      if (day !== d) throw new Error("file names day " + day);
      if (await putDay(store, rels, d, rows, { kind: "news-index" }, now, "osap", batch)) n++;
    } catch (e) { console.error(`::warning::archive: ${d} not sealed: ${e.message}`); }
  }
  await publishBatch(store, rels, batch);
  if (!n) console.log(`archive: nothing new to seal (${todo.length} candidate days, ${sealedDays(rels).length} days already in the archive)`);
  await writeManifest(store, rels, now);   // also rebuilds a manifest that is missing or behind the listing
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
  let n = 0, missing = 0; const batch = {};
  for (let t = Date.parse(from + "T00:00:00Z"); ; t += 864e5) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (d >= limit) break;
    if (have.has(d)) continue;
    try {
      const h = await history(d);
      if (!h) { missing++; console.log(`archive: ${d} not found in the history`); continue; }
      const { day, rows } = parseIndexDay(h.text);
      if (day !== d) throw new Error("file names day " + day);
      if (await putDay(store, rels, d, rows, { kind: "git-history", commit: h.commit }, now, "osap", batch)) n++;
      // published every 10 days, so a run that stops loses at most the days in its open draft
      if (batch.rel && batch.rel.assets.length >= 10) await publishBatch(store, rels, batch);
    } catch (e) { console.error(`::warning::archive: ${d} not recovered: ${e.message}`); }
  }
  await publishBatch(store, rels, batch);
  await writeManifest(store, rels, now);
  console.log(`archive: backfill recovered ${n} days, ${missing} days not in the history`);
  return n;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const dry = /^(1|true)$/.test(String(process.env.NEWSARC_DRY || ""));
  const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPOSITORY || REPO;
  if (!dry && !token) { console.error("::warning::archive: no GITHUB_TOKEN, nothing sealed"); return; }
  const store = dry ? folderStore(process.env.NEWSARC_OUT || "probe-out/news-archive") : github(repo, token);
  const t = Date.now();
  if (cmd === "seal") await sealIndex(store);
  else if (cmd === "backfill") {
    const i = rest.indexOf("--from"), from = i >= 0 ? rest[i + 1] : "2026-09-28";
    if (!DAY_RE.test(from)) throw new Error("--from needs a day, YYYY-MM-DD");
    await backfill(store, dry ? async () => null : apiHistory(repo, token), from);
  } else if (cmd === "manifest") { const rels = await store.releases(); for (const col of Object.keys(COLLECTIONS)) await writeManifest(store, rels, new Date(), col); }
  else { console.error("usage: node tools/news_archive.mjs seal | backfill [--from YYYY-MM-DD] | manifest"); process.exitCode = 2; return; }
  console.log(`archive: ${cmd} took ${Math.round((Date.now() - t) / 1000)} s`);
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch((e) => { console.error("::warning::archive: " + e.message); process.exitCode = 1; });
