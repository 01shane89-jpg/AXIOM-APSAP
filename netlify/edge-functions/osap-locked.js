// Owner-only features (tools/locked.mjs, docs/LOCKED_FEATURES.md). Deny by default: anyone who is not the owner, signed in
// or not, on any plan, gets 404 as if nothing were there, so nothing tells a visitor these features exist. The one exception
// is named access: an account the owner granted a feature (grantsOf in tools/locked.mjs) gets that feature's files only.
//   /locked/<branch>/<file>   a locked job's output on a live-* branch, fetched from GitHub and opened with the owner key
//   the locked app files      (LOCKED_ASSETS) passed through for the owner only; a sealed app file is opened the same way
// Identity itself checks the token (signature and expiry); only what it returns is trusted, never the token's own claims.
import { HELD, isOwner } from "../../tools/owner.mjs";
import { ownerStep, stepKey } from "../../tools/stepup.mjs";
import { lockedLive, lockedAsset, featureOf, grantsOf } from "../../tools/locked.mjs";
import { loadTierKey, openForTier, isSealed } from "../../tools/tier_open.mjs";
import { RAW as LIVE_RAW } from "../../tools/repo_home.mjs";

const RAW = LIVE_RAW + "/";
let keyP = null;
const ownerKey = () => (keyP = keyP || loadTierKey(Netlify.env.get("OSAP_OWNER_KEY")).catch(() => null));
const seen = new Map();
/** Who is asking: { owner, grants (feature ids granted by name), id (the Identity account id, for the access log) }. */
export async function accessOf(req) {
  const none = { owner: false, grants: new Set(), id: null };
  const m = /(?:^|;\s*)nf_jwt=([^;]+)/.exec(req.headers.get("cookie") || "");
  const bearer = /^Bearer\s+(\S+)$/.exec(req.headers.get("authorization") || "");
  const tok = bearer ? bearer[1] : m ? decodeURIComponent(m[1]) : null;
  if (!tok) return none;
  const kept = tok + stepKey(req);
  const hit = seen.get(kept);
  if (hit && hit.until > Date.now()) return hit.v;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: "Bearer " + tok } }).catch(() => null);
  const u = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null);
  const owner = isOwner(u, Netlify.env.get("OSAP_OWNERS"));
  const v = u ? { owner, grants: owner || u[HELD] ? new Set() : grantsOf(u, Netlify.env.get("OSAP_LOCKED_GRANTS")), id: u.id || null } : none;
  if (seen.size > 200) seen.clear();
  seen.set(kept, { until: Date.now() + 60000, v });
  return v;
}
export async function ownerOf(req) { return (await accessOf(req)).owner; }
const NO = () => new Response("not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
const TYPES = { js: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8", gz: "application/gzip" };
const PRIV = { "cache-control": "private, no-store", "x-robots-tag": "noindex" };

async function opened(buf) {
  const head = new TextDecoder().decode(buf.subarray(0, 32));
  if (!isSealed(head)) return buf;
  return openForTier(new TextDecoder().decode(buf), await ownerKey()).catch(() => null);
}

export default async (req, context) => {
  const url = new URL(req.url), rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  if (rel.split("/").includes("..")) return NO();
  const isLive = rel.startsWith("locked/"), isAsset = lockedAsset(rel);
  if (!isLive && !isAsset) return NO();
  const who = await accessOf(req), feature = featureOf(rel);
  if (!who.owner) {
    if (!feature || !who.grants.has(feature)) return NO();
    // the access log for named access (Netlify edge function logs): account id and feature, never the email or the content
    console.log(JSON.stringify({ event: "locked.granted_open", feature, account: who.id, path: rel.startsWith("locked/") ? rel : "app file" }));
  }
  if (isAsset) {
    const res = await context.next();
    if (!res.ok) return res;
    const plain = await opened(new Uint8Array(await res.arrayBuffer()));
    if (!plain) return new Response("cannot open", { status: 500, headers: PRIV });
    return new Response(plain, { headers: { "content-type": TYPES.js, ...PRIV } });
  }
  const [, branch, ...rest] = rel.split("/"), file = rest.join("/");
  if (!lockedLive(branch, file)) return NO();
  const up = await fetch(RAW + encodeURIComponent(branch) + "/" + encodeURIComponent(file), { cache: "no-store" }).catch(() => null);
  if (!up || !up.ok) return new Response("upstream " + (up ? up.status : "unreachable"), { status: 502, headers: PRIV });
  const plain = await opened(new Uint8Array(await up.arrayBuffer()));
  if (!plain) return new Response("cannot open", { status: 500, headers: PRIV });
  const ext = (file.match(/\.([a-z0-9]+)$/i) || [])[1] || "";
  return new Response(plain, { headers: { "content-type": TYPES[ext.toLowerCase()] || "application/octet-stream", ...PRIV } });
};

// Netlify reads this list as written; tests/locked.test.mjs checks it equals LOCKED_ASSETS plus /locked/*.
export const config = {
  path: ["/locked/*", "/assets/osap-rfi.js", "/assets/osap-rfihist.js", "/assets/osap-radarcov.js", "/assets/osap-radarsite.js", "/assets/osap-radarhub.js", "/assets/osap-gnss.js", "/assets/osap-darkships.js",
    "/assets/osap-airdark.js", "/assets/osap-darkfleet.js", "/assets/osap-tipcue.js", "/assets/osap-tipcue-lib.js", "/assets/osap-planeref.js", "/assets/osap-planeref-lib.js", "/assets/osap-satplanes.js", "/assets/osap-planes-lib.js", "/assets/osap-planes-worker.js", "/assets/osap-planes-proof.js", "/assets/osap-quiet.js",
    "/assets/osap-ugf.js", "/assets/osap-ugf-data.js", "/assets/osap-presence.js", "/assets/osap-seis.js", "/assets/osap-answerkey.js", "/assets/osap-msscore.js", "/assets/osap-ownerfree.js", "/assets/osap-trackday.js", "/assets/osap-idtricks.js", "/assets/osap-thinning.js", "/assets/osap-exercues.js", "/assets/osap-jamloc.js",
    "/assets/osap-photoplace.js", "/assets/osap-photoplace-lib.js", "/assets/osap-photoplace-worker.js"],
  onError: "fail",
};
