// The paywall's gate (tools/tiers.mjs): every data and source file the site asks for passes here.
// Every file needs a signed-in account (owner 2026-10-18: a login is required to use the app); signed out gets 401.
// A free file goes on to the plain proxy in netlify.toml (GitHub Pages holds the data, refreshed by the Actions jobs every few
// minutes, so a data refresh never needs a Netlify deploy). A Full file is fetched here only for a signed-in user
// whose Identity roles allow it (the Stripe webhook sets them), and opened when it is sealed for the server's tier key.
// Anyone else gets 402 with a body that runs nothing when loaded as a script.
import { tierOfPath, tierOfRoles, allows, TIER_SEALED, paidBranchOf } from "../../tools/tiers.mjs";
import { loadTierKey, openForTier } from "../../tools/tier_open.mjs";
import { earlyAccess, planOf, isOwner } from "../../tools/owner.mjs";
import { ownerStep, stepKey } from "../../tools/stepup.mjs";
import { lockedData } from "../../tools/locked.mjs";
import { embargoed, embargoResponse } from "../../tools/embargo.mjs";

// Free sources on the owner's account (docs/LOCKED_FEATURES.md; tools/owner_twin.mjs): a data file the paid version strips of its
// non-commercial records has a sealed full copy on an owner branch, listed in that branch's _manifest.json. The owner's account
// gets that copy, opened; everyone else (staff, named access, paying) the public one. Branches (who writes them, how old a copy
// may get before the public file is used instead, because a stalled owner job must never leave the owner on old data):
//   live-ownerfree        .github/workflows/refresh-ownerfree.yml, daily layers (airspace, UNROCA, PortWatch, Ookla)   72 h
//   live-ownerfree-fast   .github/workflows/refresh-ownerfree-fast.yml, every 30 min (piracy, nav warnings, alerts)       3 h
//   live-ownerfree-news   refresh-flood.yml news lane, sealed before the strip (non-commercial outlets' headlines)          3 h
//   live-ownerfree-cams   refresh-cams.yml, sealed before the strip (camera lists the paid version leaves out)          10 days
//   live-ownerfree-infra  refresh-infra.yml, sealed before the strip (TeleGeography submarine cables)                    10 days
// A path in more than one fresh manifest comes from the newest.
const RAW = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/";
export const TWINS = [
  { branch: "live-ownerfree", max: 72 * 3600e3 },
  { branch: "live-ownerfree-fast", max: 3 * 3600e3 },
  { branch: "live-ownerfree-news", max: 3 * 3600e3 },
  { branch: "live-ownerfree-cams", max: 240 * 3600e3 },
  { branch: "live-ownerfree-infra", max: 240 * 3600e3 },
];
// The entity index (tools/refresh_entities.mjs): built every hour onto its own branch, so its 65 files never swell main. The branch is
// public, so they are sealed for the owner key there and only this gate, which checks for the Full plan first, opens them.
const ENTITIES = /^data\/live\/entities\/(_index|[0-3][0-9a-f])\.json$/;
const TWIN_KEEP = 300e3;
let twinM = { at: 0, by: new Map(), per: {} };
async function readManifest(t) {
  const r = await fetch(RAW + t.branch + "/_manifest.json", { cache: "no-store" }).catch(() => null);
  const m = r && r.ok ? await r.json().catch(() => null) : null;
  const built = m ? Date.parse(m.built) : NaN;
  if (m && m.schema === "osap-ownerfree/1" && Array.isArray(m.files) && Date.now() - built < t.max) return { built, files: m.files.filter((f) => typeof f === "string") };
  // not there, or too old: nothing from this branch; a network failure keeps what was read last time
  return r && (r.ok || r.status === 404) ? { built: 0, files: [] } : twinM.per[t.branch] || { built: 0, files: [] };
}
/** path -> the branch holding the newest fresh owner copy of it */
async function twinFiles() {
  if (Date.now() - twinM.at < TWIN_KEEP) return twinM.by;
  const per = {}, by = new Map(), when = new Map();
  const got = await Promise.all(TWINS.map((t) => readManifest(t)));
  TWINS.forEach((t, i) => {
    per[t.branch] = got[i];
    for (const f of got[i].files) if (!when.has(f) || got[i].built > when.get(f)) { when.set(f, got[i].built); by.set(f, t.branch); }
  });
  twinM = { at: Date.now(), by, per };
  return by;
}
export function _resetTwins() { twinM = { at: 0, by: new Map(), per: {} }; } // for tests/ownerfree_twin.test.mjs

// Paid folders kept sealed on a branch of their own (tools/tiers.mjs PAID_BRANCHES, tools/paid_branch.mjs). The branch's manifest and
// a small sealed probe say when it was built and that this gate's key opens it; both are read at most every 5 minutes.
const PAID_FRESH = 3 * 3600e3;
let paidB = new Map();
async function paidState(branch) {
  const had = paidB.get(branch);
  if (had && Date.now() - had.at < TWIN_KEEP) return had;
  const get = (f) => fetch(RAW + branch + "/" + f, { cache: "no-store" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  const [mt, probe] = await Promise.all([get("_manifest.json"), get("_probe.js")]);
  let m = null; try { m = JSON.parse(mt); } catch (e) { /* no branch, or not readable now */ }
  const plain = probe ? await openForTier(probe, await tierKey()).catch(() => null) : null;
  const built = m && m.schema === "osap-paid/1" ? Date.parse(m.built) : NaN;
  const s = { at: Date.now(), built: Number.isFinite(built) ? built : 0, opens: !!plain && new TextDecoder().decode(plain) === "osap-paid-probe\n" };
  paidB.set(branch, s);
  return s;
}
/** a paid file from its sealed branch, opened; null when it is not there or cannot be opened. An open file on the branch is never served. */
async function fromPaidBranch(branch, rel) {
  const r = await fetch(RAW + branch + "/" + rel.split("/").map(encodeURIComponent).join("/"), { cache: "no-store" }).catch(() => null);
  return r && r.ok ? openForTier(await r.text(), await tierKey()).catch(() => null) : null;
}
export function _resetPaid() { paidB = new Map(); } // for tests/paid_branch.test.mjs

const ORIGIN = (Netlify.env.get("OSAP_DATA_ORIGIN") || "https://01shane89-jpg.github.io/AXIOM-APSAP").replace(/\/+$/, "");

// When the publish to GitHub Pages falls behind, data comes straight from main (owner 1 Jan 2027: the site was 2 h 31 min old while
// main was 9 minutes old). Every data commit replaces the Pages publish before it, so on a day when pull request checks hold
// GitHub's machines no publish ever finishes. The health file's own time, in both places, says how far behind Pages is; that is
// asked at most every 2 minutes, and Pages is used whenever it keeps up or main cannot be read.
const PAGES = "https://01shane89-jpg.github.io/AXIOM-APSAP";
const BEHIND = 10 * 60e3, BEHIND_KEEP = 120e3;
let behindS = { at: 0, v: false, p: null };
const healthAt = (base) => fetch(base + "/data/live/health.json", { cache: "no-store", signal: AbortSignal.timeout(2500) })
  .then((r) => (r.ok ? r.json() : null)).then((h) => Date.parse(h && h.asof)).catch(() => NaN);
async function pagesBehind() {
  if (ORIGIN !== PAGES) return false; // a standby or a test that names its own data host
  if (Date.now() - behindS.at < BEHIND_KEEP) return behindS.v;
  // one question at a time, however many files a page asks for at once
  behindS.p = behindS.p || Promise.all([healthAt(RAW + "main"), healthAt(PAGES)]).then(([main, pages]) => {
    // main unreadable: Pages. Pages unreadable while main answers: main.
    behindS = { at: Date.now(), v: isFinite(main) && !(main - pages <= BEHIND), p: null };
    return behindS.v;
  });
  return behindS.p;
}
/** the file as it is on main, while Pages is behind; null = use Pages (it keeps up, a part of a file was asked for, or main refused) */
async function fromMain(rel, req) {
  const ext = (rel.match(/\.([a-z0-9]+)$/i) || [])[1] || "", type = TYPES[ext.toLowerCase()];
  if (!/^data\//.test(rel) || !type || req.headers.get("range") || !(await pagesBehind())) return null;
  const tag = req.headers.get("if-none-match");
  const r = await fetch(RAW + "main/" + rel.split("/").map(encodeURIComponent).join("/"), { headers: tag ? { "if-none-match": tag } : {} }).catch(() => null);
  return r && (r.ok || r.status === 304) ? { r, type } : null;
}
export function _resetBehind() { behindS = { at: 0, v: false, p: null }; } // for tests/data_behind.test.mjs

let keyP = null;
const tierKey = () => (keyP = keyP || loadTierKey(Netlify.env.get("OSAP_TIER_KEY")).catch(() => null));
// owner-only data (tools/locked.mjs), sealed for the owner key, whose private half is OSAP_OWNER_KEY
let ownerKeyP = null;
const ownerKey = () => (ownerKeyP = ownerKeyP || loadTierKey(Netlify.env.get("OSAP_OWNER_KEY")).catch(() => null));
// a verified sign-in is kept for a minute per token, so a page that loads fifty data files asks Identity once. A plan that
// the kept answer refuses is asked again (fresh): a customer back from checkout has the same token, and the plan the Stripe
// webhook has just set must open their files at once, not a minute later (at most one fresh ask per token a second).
const seen = new Map();
// Identity itself checks the token (its signature and expiry); only what it returns is trusted, never the token's own claims
async function tierOf(req, fresh) {
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  if (!m) return { tier: "free", signedIn: false };
  const kept = m[1] + stepKey(req);
  const hit = seen.get(kept);
  if (!fresh && hit && hit.until > Date.now()) return { ...hit.v, recheck: Date.now() - hit.at > 1000 };
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + decodeURIComponent(m[1]) } }).catch(() => null);
  const u = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  const v = { tier: planOf(u, Netlify.env.get("OSAP_OWNERS"), tierOfRoles, earlyAccess((k) => Netlify.env.get(k))), signedIn: !!u, owner: isOwner(u, Netlify.env.get("OSAP_OWNERS")) };
  if (seen.size > 500) seen.clear();
  seen.set(kept, { until: Date.now() + 60000, at: Date.now(), v });
  return v;
}
const TYPES = { js: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8", geojson: "application/geo+json", csv: "text/csv; charset=utf-8" };

export default async (req, context) => {
  const url = new URL(req.url), rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (rel.split("/").includes("..")) return new Response("bad path", { status: 400 });
  // places under U.S. embargo (tools/embargo.mjs): refused before sign-in is checked, whatever the account
  const banned = embargoed(context && context.geo);
  if (banned) return embargoResponse(banned, "data");
  const need = tierOfPath(rel);
  if (!need) return;
  let who = await tierOf(req);
  if (who.recheck && who.signedIn && need !== "free" && !allows(who.tier, need)) who = await tierOf(req, true);
  // owner-only data (tools/locked.mjs): 404 for everyone else, whatever their plan, as if the file were not there
  const ownerOnly = lockedData(rel);
  if (ownerOnly && !who.owner) return new Response("not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  if (!who.signedIn) {
    // the public fingerprint of the key this gate holds ("none" when it has none), so a check from outside can tell that the key here is
    // the one the files are sealed for (tools/tier-key.json) before any file is sealed. It opens nothing. The value is read when a deploy starts, so a changed key shows after the next deploy.
    const tk = await tierKey();
    // for a file kept on a sealed branch: whether this gate can open that branch and when it was built, so that is provable from outside too
    const pb = paidBranchOf(rel), ps = pb ? await paidState(pb) : null;
    return new Response("/* osap-locked: sign in to use OSAP */\n", {
      status: 401,
      headers: { ...(ps ? { "x-osap-paid-branch": ps.built ? (ps.opens ? "opens" : "cannot open") + " " + new Date(ps.built).toISOString() : "none" } : {}), "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-osap-tier-needed": need, "x-osap-tier-key": tk ? tk.fp : "none" },
    });
  }
  // the owner's own unsold account: the full copy of a file the paid version strips (free sources on the owner's account)
  const twinFrom = who.owner && !ownerOnly ? (await twinFiles()).get(rel) : null;
  if (twinFrom) {
    const tw = await fetch(RAW + twinFrom + "/" + rel.split("/").map(encodeURIComponent).join("/"), { cache: "no-store" }).catch(() => null);
    const plain = tw && tw.ok ? await openForTier(await tw.text(), await ownerKey()).catch(() => null) : null;
    const ext = (rel.match(/\.([a-z0-9]+)$/i) || [])[1] || "";
    if (plain) return new Response(plain, { headers: { "content-type": TYPES[ext.toLowerCase()] || "application/octet-stream", "cache-control": "private, no-store", "x-osap-owner-twin": "1", "x-osap-tier": who.tier } });
    // a copy that cannot be read: the public file, as for everyone else
  }
  // the proxy in netlify.toml; a free file kept on a sealed branch (the story trails) is not on main, so it is read and opened below
  if (need === "free" && !ownerOnly && !paidBranchOf(rel)) {
    const m = await fromMain(rel, req);
    if (!m) return;
    const headers = { "content-type": m.type, "cache-control": "private, no-cache", "x-osap-from": "main" }, tag = m.r.headers.get("etag");
    if (tag) headers.etag = tag;
    return new Response(m.r.status === 304 ? null : m.r.body, { status: m.r.status, headers });
  }
  if (!ownerOnly && !allows(who.tier, need)) {
    return new Response("/* osap-locked: this needs the " + need + " plan */\n", {
      status: 402,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-osap-tier-needed": need, "x-osap-tier": who.tier },
    });
  }
  const ent = !ownerOnly && ENTITIES.exec(rel);
  if (ent) {
    const headers = { "content-type": TYPES.json, "cache-control": "private, no-store", "x-osap-tier": who.tier };
    const r = await fetch(RAW + "live-entities/" + ent[1] + ".json").catch(() => null);
    if (!r || !r.ok) return new Response(r && r.status === 404 ? "not found" : "upstream error", { status: r && r.status === 404 ? 404 : 502, headers });
    const plain = await openForTier(await r.text(), await ownerKey()).catch(() => null);
    return plain ? new Response(plain, { headers }) : new Response("cannot open", { status: 500, headers });
  }
  // while its build is fresh the sealed branch comes first; an old build is still served below, when main holds no copy
  const paid = !ownerOnly && paidBranchOf(rel), fromPaid = (plain) => new Response(plain, { headers: { "content-type": TYPES.js, "cache-control": "private, no-cache", "x-osap-tier": who.tier, "x-osap-from": paid } });
  const fresh = paid ? await paidState(paid).then((s) => s.opens && Date.now() - s.built < PAID_FRESH) : false;
  if (fresh) { const plain = await fromPaidBranch(paid, rel); if (plain) return fromPaid(plain); }
  // without the reader's own tag: a sealed file is opened here, so an "unchanged" answer would have nothing to open
  const main = await fromMain(rel, { headers: new Headers() });
  const up = main ? main.r : await fetch(ORIGIN + "/" + rel.split("/").map(encodeURIComponent).join("/") + url.search, { headers: { accept: req.headers.get("accept") || "*/*" } });
  const ext = (rel.match(/\.([a-z0-9]+)$/i) || [])[1] || "";
  const headers = { "content-type": (main && main.type) || up.headers.get("content-type") || TYPES[ext.toLowerCase()] || "application/octet-stream", "cache-control": ownerOnly ? "private, no-store" : "private, no-cache", "x-osap-tier": who.tier };
  // no copy on main: the branch's last good build, however old (the page shows each file's own time), or a second try
  if (up.status === 404 && paid) { const plain = await fromPaidBranch(paid, rel); if (plain) return fromPaid(plain); }
  if (!up.ok) return new Response(up.status === 404 ? "not found" : "upstream " + up.status, { status: up.status, headers });
  const buf = new Uint8Array(await up.arrayBuffer());
  const head = new TextDecoder().decode(buf.subarray(0, 32));
  if (head.startsWith("/*osap-sealed:v1 ")) {
    const plain = await openForTier(new TextDecoder().decode(buf), await (ownerOnly ? ownerKey() : tierKey())).catch(() => null);
    if (plain) return new Response(plain, { headers });
    // sealed for a key this gate lacks: an error the page can show, not a file that runs nothing and reads as an empty data set.
    // Hidden areas' files (sealed for the owner's devices, opened by the service worker) still pass as they are
    if (ownerOnly || TIER_SEALED.some((r) => r.test(rel))) return new Response("cannot open", { status: 500, headers: { ...headers, "cache-control": "no-store" } });
  }
  return new Response(buf, { headers });
};

export const config = { path: ["/data/*", "/source/*"], onError: "fail" };
