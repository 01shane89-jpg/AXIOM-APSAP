// Builds the archive's word index (rules wix-v1, tools/news_wix_lib.mjs says what it is).
//   node tools/news_wix.mjs [--max N] [--minutes M]
// Reads the archive manifests (data/live/news-archive/manifest.json and gdelt-manifest.json), groups the sealed days into
// shards (GDELT: a year, OSAP's own: a month) and rebuilds each shard whose days changed since data/live/news-archive/wix.json
// was written: every day file is downloaded, checked against its SHA-256, and indexed. Each shard goes up as a release of its
// own (wix-<col>-<period>-<source hash>), published so GitHub locks it, and wix.json is rewritten to point at it; the
// workflow commits wix.json. A shard replaced more than a day ago is deleted (a search that started on it has long finished).
// The index is a projection: deleting every wix-* release and wix.json loses nothing, the next run rebuilds it.
// Needs GITHUB_TOKEN (contents: write). NEWSARC_DRY=1 writes to NEWSARC_OUT instead. Prints shards, counts and timings only.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { openDay, assetName, MANIFEST_DIR, COLLECTIONS } from "./news_archive_lib.mjs";
import { shardBuilder, periodOf, wixAsset, RULES } from "./news_wix_lib.mjs";
import { REPO } from "./repo_home.mjs";

const API = "https://api.github.com", UP = "https://uploads.github.com";
export const WIX_FILE = "wix.json", WIX_PREFIX = "wix-", RETIRE_MS = 24 * 3600e3;

/** The shards the manifests call for: { "<col>/<period>": { col, period, days: [{ d, sha256, tag }], src } }. */
export function plan(manifests) {
  const out = {};
  for (const [col, m] of Object.entries(manifests)) for (const x of (m && m.days) || []) {
    if (!x.n) continue;   // an empty sealed day (a GDELT gap) has nothing to index
    const p = periodOf(col, x.d), k = col + "/" + p;
    (out[k] = out[k] || { col, period: p, days: [] }).days.push({ d: x.d, sha256: x.sha256, tag: x.tag });
  }
  for (const s of Object.values(out)) {
    s.days.sort((a, b) => (a.d < b.d ? -1 : 1));
    s.src = crypto.createHash("sha256").update(RULES + "\n" + s.days.map((x) => x.d + " " + x.sha256).join("\n")).digest("hex");
  }
  return out;
}
/** Shards to (re)build, oldest period first so a first run fills history before the moving month. */
export function stale(want, wix) {
  const have = new Map(((wix && wix.shards) || []).map((s) => [s.col + "/" + s.period, s]));
  return Object.entries(want).filter(([k, s]) => !have.has(k) || have.get(k).src !== s.src).map(([k]) => k).sort((a, b) => (a.split("/")[1] < b.split("/")[1] ? -1 : 1));
}

export function githubStore(repo, token, f = fetch) {
  const h = { authorization: "Bearer " + token, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "osap-news-wix" };
  async function call(method, url, body, extra = {}) {
    const r = await f(url, { method, headers: { ...h, ...extra }, body, signal: AbortSignal.timeout(300000) });
    if (r.status === 204) return null;
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(method + " " + url.replace(/\?.*$/, "") + " -> " + r.status + " " + ((j && j.message) || ""));
    return j;
  }
  return {
    async list() {
      const out = [];
      for (let page = 1; page <= 50; page++) {
        const l = await call("GET", `${API}/repos/${repo}/releases?per_page=100&page=${page}`);
        out.push(...l.filter((x) => String(x.tag_name).startsWith(WIX_PREFIX)));
        if (l.length < 100) break;
      }
      return out;
    },
    /** Draft, upload, publish: once published GitHub keeps the file unchanged. */
    async put(tag, name, body) {
      const rel = await call("POST", `${API}/repos/${repo}/releases`, JSON.stringify({ tag_name: tag, target_commitish: "main", name: "Archive word index " + tag.slice(WIX_PREFIX.length),
        body: "OSAP archive word index (tools/news_wix_lib.mjs, rules wix-v1): a rebuildable projection of the sealed archive days, never a record. Machine-written.",
        make_latest: "false", draft: true, prerelease: false }), { "content-type": "application/json" });
      try {
        await call("POST", `${UP}/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}`, body, { "content-type": "application/octet-stream", "content-length": String(body.length) });
        await call("PATCH", `${API}/repos/${repo}/releases/${rel.id}`, JSON.stringify({ draft: false, make_latest: "false" }), { "content-type": "application/json" });
      } catch (e) { await call("DELETE", `${API}/repos/${repo}/releases/${rel.id}`).catch(() => {}); throw e; }
      return tag;
    },
    async drop(tag, list) { const r = list.find((x) => x.tag_name === tag); if (r) await call("DELETE", `${API}/repos/${repo}/releases/${r.id}`); },
  };
}
/** A stand-in that writes to a folder (NEWSARC_DRY=1, and the tests). */
export function folderWixStore(dir) {
  return {
    async list() { return fs.existsSync(dir) ? fs.readdirSync(dir).filter((t) => t.startsWith(WIX_PREFIX)).map((t) => ({ tag_name: t, draft: false, assets: fs.readdirSync(path.join(dir, t)).map((name) => ({ name })) })) : []; },
    async put(tag, name, body) { if (fs.existsSync(path.join(dir, tag))) throw new Error("tag " + tag + " already used"); fs.mkdirSync(path.join(dir, tag), { recursive: true }); fs.writeFileSync(path.join(dir, tag, name), body); return tag; },
    async drop(tag) { fs.rmSync(path.join(dir, tag), { recursive: true, force: true }); },
  };
}

/** Builds one shard: downloads its day files (fetchDay(tag, asset) -> Buffer), checks each SHA-256, returns { body, header }. */
export async function buildShard(s, fetchDay, now = new Date(), conc = 8) {
  const b = shardBuilder(s.col, s.period);
  // downloads run conc at a time; days are added strictly oldest first (the builder writes row blocks as it goes)
  const got = new Map(); let next = 0, added = 0, failed = null, waiting = [];
  async function worker() {
    while (next < s.days.length && !failed) {
      const k = next++, x = s.days[k];
      while (k - added >= conc * 2 && !failed) await new Promise((ok) => waiting.push(ok));   // don't run far ahead of the builder
      try { got.set(k, openDay(await fetchDay(x.tag, assetName(x.d, s.col)), x.sha256)); }   // throws on a failed SHA-256 check
      catch (e) { failed = failed || e; }
      while (got.has(added)) { const doc = got.get(added); got.delete(added); b.addDay(s.days[added].d, doc.rows, s.days[added].sha256); added++; }
      const w = waiting; waiting = []; w.forEach((ok) => ok());
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, s.days.length) }, worker));
  if (failed) throw failed;
  if (added !== s.days.length) throw new Error("only " + added + " of " + s.days.length + " days indexed");
  return b.build(now);
}

export async function run({ store, fetchDay, dir = MANIFEST_DIR, max = 6, minutes = 40, now = new Date() }) {
  const t0 = Date.now(), read = (n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")); } catch (e) { return null; } };
  const manifests = Object.fromEntries(Object.entries(COLLECTIONS).map(([c, x]) => [c, read(x.manifest)]));
  const wix = read(WIX_FILE) || { schema: "osap-news-wix/index", rules: RULES, shards: [], retired: [] };
  wix.retired = wix.retired || [];
  const want = plan(manifests), todo = stale(want, wix);
  console.log(`wix: ${Object.keys(want).length} shards wanted, ${todo.length} to build`);
  let built = 0, rels = todo.length ? await store.list() : [];
  for (const k of todo) {
    if (built >= max || Date.now() - t0 > minutes * 60e3) { console.log(`wix: stopping after ${built} shards (limit); ${todo.length - built} wait for the next run`); break; }
    const s = want[k], t = Date.now();
    try {
      const { body, header } = await buildShard(s, fetchDay, now);
      let tag = WIX_PREFIX + s.col + "-" + s.period + "-" + s.src.slice(0, 10);
      const asset = wixAsset(s.col, s.period), rel = rels.find((r) => r.tag_name === tag);
      // a release with this tag may be left by a run that stopped before wix.json was committed: a published one holding the
      // file is the same shard (same days, same rules) and is used as it is; a draft is cleared; a locked one without the file
      // has burned the tag (immutable releases), so this build takes a new one
      if (rel && !rel.draft && (rel.assets || []).some((a) => a.name === asset)) console.log(`wix: ${tag} already published, using it`);
      else {
        if (rel && rel.draft) { await store.drop(tag, rels); rels = rels.filter((r) => r !== rel); }
        else if (rel) tag += "-" + now.getTime().toString(36);
        await store.put(tag, asset, body);
      }
      const old = wix.shards.find((x) => x.col === s.col && x.period === s.period);
      if (old && old.tag !== tag) wix.retired.push({ tag: old.tag, at: now.toISOString().slice(0, 19) + "Z" });
      wix.shards = wix.shards.filter((x) => !(x.col === s.col && x.period === s.period));
      wix.shards.push({ col: s.col, period: s.period, tag, asset, first: s.days[0].d, last: s.days[s.days.length - 1].d, days: s.days.length, n: header.n, terms: header.terms, bytes: body.length, src: s.src, built_at: header.built_at });
      built++;
      console.log(`wix: ${k}: ${s.days.length} days, ${header.n} rows, ${header.terms} terms, ${(body.length / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - t) / 1000)} s -> ${tag}`);
    } catch (e) { console.error(`::warning::wix: ${k} not built: ${e.message}`); }
  }
  // shards whose days all went away (should not happen: sealed days are never removed) are dropped from the index
  for (const x of wix.shards.filter((x) => !want[x.col + "/" + x.period])) wix.retired.push({ tag: x.tag, at: now.toISOString().slice(0, 19) + "Z" });
  wix.shards = wix.shards.filter((x) => want[x.col + "/" + x.period]).sort((a, b) => (a.col + a.period < b.col + b.period ? -1 : 1));
  // delete what was replaced more than a day ago
  const list = await store.list(), keep = [];   // listed again: this run's own releases count as live below
  for (const r of wix.retired) {
    if (now - Date.parse(r.at) < RETIRE_MS) { keep.push(r); continue; }
    try { await store.drop(r.tag, list); console.log(`wix: deleted replaced shard ${r.tag}`); } catch (e) { keep.push(r); console.error(`::warning::wix: ${r.tag} not deleted: ${e.message}`); }
  }
  wix.retired = keep;
  const live = new Set(wix.shards.map((x) => x.tag).concat(keep.map((x) => x.tag)));
  for (const r of list) if (!live.has(r.tag_name) && now - Date.parse(r.created_at || now) > RETIRE_MS) { await store.drop(r.tag_name, list).catch(() => {}); console.log(`wix: deleted orphan ${r.tag_name}`); }
  wix.asof = now.toISOString().slice(0, 19) + "Z";
  wix.n = wix.shards.reduce((a, x) => a + x.n, 0);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, WIX_FILE), JSON.stringify(wix, null, 1) + "\n");
  console.log(`wix: built ${built} shards; index covers ${wix.shards.length} shards, ${wix.n} rows; ${Math.round((Date.now() - t0) / 1000)} s`);
  return built;
}

async function main() {
  const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const dry = /^(1|true)$/.test(String(process.env.NEWSARC_DRY || ""));
  const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPOSITORY || REPO;
  if (!dry && !token) { console.error("::warning::wix: no GITHUB_TOKEN, nothing built"); return; }
  const out = process.env.NEWSARC_OUT || "probe-out/news-wix";
  const fetchDay = async (tag, asset) => {
    for (let k = 0; ; k++) {
      try {
        const r = await fetch(`https://github.com/${repo}/releases/download/${tag}/${asset}`, { signal: AbortSignal.timeout(120000), redirect: "follow" });
        if (!r.ok) throw new Error(asset + " -> " + r.status);
        return Buffer.from(await r.arrayBuffer());
      } catch (e) { if (k === 2) throw e; await new Promise((ok) => setTimeout(ok, 3000 * (k + 1))); }
    }
  };
  await run({ store: dry ? folderWixStore(out) : githubStore(repo, token), fetchDay, dir: process.env.NEWSARC_MANIFEST_DIR || MANIFEST_DIR, max: Number(arg("--max", 6)), minutes: Number(arg("--minutes", 40)) });
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch((e) => { console.error("::warning::wix: " + e.message); process.exitCode = 1; });
