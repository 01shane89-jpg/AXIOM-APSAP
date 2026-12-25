// Check this pass, on demand (locked "satplanes"; owner 16 Dec 2026: "we will need to be able to pull the data from whenever the
// need arises"). Owner only, checked here on every request from the signed-in Netlify Identity account (tools/owner.mjs isOwner,
// OSAP_OWNERS); every other account, signed in or not, gets "Not found." (404).
//   POST {sensor, items: [{id, t}], bb}  starts a durable job (.github/workflows/satpass-request.yml) that cuts that day's adsb.lol
//                                        broadcasts around the pass; answers at once with a receipt {rid, state: "QUEUED"}
//   GET ?rid=<id>                         the job's state: QUEUED, RUNNING, COMPLETE, FAILED or CANCELLED
// The job's result goes to live-satpass/satpass-req.json, sealed for the owner key, read through /locked/ like the nightly files.
// Starting a job needs OSAP_GH_DISPATCH_TOKEN (a fine-grained GitHub token for this repository, Actions read and write); without
// it the answer says so (503). Logs carry the command and the status only: never places, times or scene ids.
import { isOwner } from "../../tools/owner.mjs";
import { grantedAll } from "../../tools/locked.mjs";
import { checkRequest, RequestError } from "../../tools/satpass_req.mjs";

const REPO = "01shane89-jpg/AXIOM-APSAP", WF = "satpass-request.yml", GH = "https://api.github.com/repos/" + REPO + "/actions/workflows/" + WF;
const MAX_BODY = 8000;
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
let ownersCsv = () => env("OSAP_OWNERS");
let grantsCsv = () => env("OSAP_LOCKED_GRANTS");
let tokenFor = () => String(env("OSAP_GH_DISPATCH_TOKEN") || "").trim();
let fetchGH = (u, o) => fetch(u, o);
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
/** tests only: who is signed in, the owners list, the token and GitHub */
export function useTest({ who, owners, grants, token, gh } = {}) {
  if (grants !== undefined) grantsCsv = () => grants;
  if (who) whoFor = who; if (owners !== undefined) ownersCsv = () => owners; if (token !== undefined) tokenFor = () => token; if (gh) fetchGH = gh;
}
const ghHeaders = (tok) => ({ authorization: "Bearer " + tok, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "osap-satpass" });
export function stateOf(run) {
  if (!run) return "QUEUED";
  if (run.status !== "completed") return run.status === "in_progress" ? "RUNNING" : "QUEUED";
  return run.conclusion === "success" ? "COMPLETE" : run.conclusion === "cancelled" ? "CANCELLED" : "FAILED";
}

export default async (req) => {
  const u = await whoFor(req);
  if (!u || !u.id) return json({ error: "Not found." }, 404);
  /* the owner, or an account granted "all" (tools/locked.mjs grantedAll; owner 2026-12-22). A geoint grant opens the planes
     layer but not this: starting jobs stays with the owner and "all" */
  if (!isOwner(u, ownersCsv())) {
    if (!grantedAll(u, grantsCsv())) return json({ error: "Not found." }, 404);
    console.log(JSON.stringify({ event: "locked.granted_open", feature: "satplanes", account: u.id, path: "satpass " + req.method }));
  }
  const tok = tokenFor();
  let cmd = req.method;
  try {
    if (req.method === "GET") {
      cmd = "status";
      const rid = String(new URL(req.url).searchParams.get("rid") || "");
      if (!/^[a-f0-9]{12}$/.test(rid)) return json({ error: "That is not a request the app makes." }, 400);
      if (!tok) return json({ error: "On-demand broadcasts need OSAP_GH_DISPATCH_TOKEN on Netlify.", missing: "token" }, 503);
      const r = await fetchGH(GH + "/runs?event=workflow_dispatch&per_page=50", { headers: ghHeaders(tok) });
      if (!r.ok) { console.log("osap satpass status", "github " + r.status); return json({ error: "GitHub did not answer (" + r.status + "). Try again." }, 502); }
      const j = await r.json(), run = (j.workflow_runs || []).find((x) => String(x.display_title || "").endsWith(" " + rid));
      console.log("osap satpass status", "ok");
      return json({ rid, state: stateOf(run), created_at: run ? run.created_at : null, updated_at: run ? run.updated_at : null });
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    cmd = "start";
    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: "That is not a request the app makes." }, 400); }
    const r0 = checkRequest(body, Date.now());
    if (!tok) return json({ error: "On-demand broadcasts need OSAP_GH_DISPATCH_TOKEN on Netlify.", missing: "token" }, 503);
    const rid = [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const d = await fetchGH(GH + "/dispatches", { method: "POST", headers: { ...ghHeaders(tok), "content-type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs: { rid, req: JSON.stringify(r0) } }) });
    if (d.status !== 204) { console.log("osap satpass start", "github " + d.status); return json({ error: "GitHub refused to start the job (" + d.status + ")." }, 502); }
    console.log("osap satpass start", "ok");
    return json({ rid, state: "QUEUED" }, 202);
  } catch (e) {
    const status = e instanceof RequestError ? e.status : 500;
    console.log("osap satpass", cmd, status);
    return json({ error: e instanceof RequestError ? e.message : "Something went wrong. Try again." }, status);
  }
};
export const config = { path: "/api/osap-satpass" };
