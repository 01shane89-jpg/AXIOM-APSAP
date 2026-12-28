// May this account carry its sign-in to a deploy preview? (tools/preview_pass.mjs has the whole flow.) POST { pr }.
// Answers { ok: true } only for the owner's account (tools/owner.mjs) and a pull request made from a branch of the OSAP
// repository itself, checked with GitHub. Every refusal says why in one word: "signin", "owner", "pr" or "check".
// The token itself never passes through here; the live page hands it to the preview only after this says yes.
import { isOwner } from "../../tools/owner.mjs";
import { mintStep, ownerStep, stepOn, PREVIEW_MS } from "../../tools/stepup.mjs";
import { REPO, previewOrigin, trustedPr } from "../../tools/preview_pass.mjs";

let fetchFn = (...a) => fetch(...a);
let getEnv = (k) => Netlify.env.get(k);
/** tests only */
export function useFetch(f) { fetchFn = f; }
export function useEnv(f) { getEnv = f; }
const kept = new Map(); // pull request number -> { until, ok }: GitHub asked at most once a minute per pull request

function say(status, body) { return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } }); }

async function prTrusted(n) {
  const hit = kept.get(n);
  if (hit && hit.until > Date.now()) return hit.ok;
  const r = await fetchFn("https://api.github.com/repos/" + REPO + "/pulls/" + n, {
    headers: { accept: "application/vnd.github+json", "user-agent": "osap-preview-pass" }, signal: AbortSignal.timeout(4000) }).catch(() => null);
  if (r && r.status === 404) { kept.set(n, { until: Date.now() + 60000, ok: false }); return false; }
  if (!r || !r.ok) return null; // could not check: refuse, never guess
  const ok = trustedPr(await r.json().catch(() => null));
  if (kept.size > 200) kept.clear();
  kept.set(n, { until: Date.now() + 60000, ok });
  return ok;
}

export default async (req) => {
  if (req.method !== "POST") return say(405, { ok: false, why: "method" });
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return say(401, { ok: false, why: "signin" });
  const r = await fetchFn(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const u = await ownerStep(req, r && r.ok ? await r.json().catch(() => null) : null, getEnv);
  if (!u) return say(401, { ok: false, why: "signin" });
  if (!isOwner(u, getEnv("OSAP_OWNERS"))) return say(403, { ok: false, why: "owner" });
  const b = await req.json().catch(() => ({}));
  const n = Number(b && b.pr);
  if (!Number.isInteger(n) || n < 1 || n >= 1e6) return say(400, { ok: false, why: "pr" });
  const ok = await prTrusted(n);
  // the access log (Netlify function logs): account id and pull request, never the email or a token
  console.log(JSON.stringify({ event: "preview.pass", pr: n, account: u.id || null, result: ok === true ? "ok" : ok === false ? "refused" : "unchecked" }));
  if (ok === null) return say(503, { ok: false, why: "check" });
  // the owner's second step (tools/stepup.mjs) goes along for an hour, good on that preview's address only
  const step = ok && stepOn(getEnv) ? await mintStep({ uid: u.id, host: new URL(previewOrigin(n)).host, ms: PREVIEW_MS }, getEnv) : null;
  return ok ? say(200, step ? { ok: true, step } : { ok: true }) : say(403, { ok: false, why: "pr" });
};

export const config = { path: "/api/osap-preview-pass" };
