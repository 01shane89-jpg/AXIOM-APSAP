// Preview pass (owner 2026-12-09: "For previews make it so I don't need to sign in to preview a new feature").
// A deploy preview (https://deploy-preview-<PR>--axiom-osap.netlify.app) is its own web address, so the sign-in kept on the
// live site does not reach it, and its gate (netlify/edge-functions/osap-data.js) rightly refuses a signed-out visitor.
// The gate stays on for previews: their addresses are public and easy to guess. Instead the owner's own sign-in is carried:
//   1. a signed-out preview sends the browser to the live site (?osap-preview=<PR>&osap-back=<path>)
//   2. the live site, already signed in, asks netlify/functions/osap-preview-pass.mjs whether this account may carry its
//      sign-in to that preview: only the owner's account, and only a preview of a pull request made from a branch of the
//      OSAP repository itself (someone with write access to it), never from a fork whose page could keep the token
//   3. the live page sends the browser back with its access token after the # (never sent to any server, taken off the
//      address at once). The preview keeps it until it runs out (at most an hour), with no refresh token, so the live
//      site's own sign-in is never used up; when it runs out the preview goes round again by itself.
// Nothing new opens: the preview's gate checks the token with Identity like any other, so locked and paid files open there
// exactly as they do for that account on the live site.
import { REPO } from "./repo_home.mjs";

export { REPO };
export const LIVE = "https://osap.axiom-intelligence-systems.com";
const HOST = /^deploy-preview-([1-9][0-9]{0,5})--axiom-osap\.netlify\.app$/;

/** The pull request number of a deploy preview host, or null for any other host. */
export function previewPr(host) {
  const m = HOST.exec(String(host || "").toLowerCase());
  return m ? Number(m[1]) : null;
}
/** The preview's origin for a pull request number, or null when it is not a plain number. */
export function previewOrigin(pr) {
  const n = Number(pr);
  return Number.isInteger(n) && n > 0 && n < 1e6 ? "https://deploy-preview-" + n + "--axiom-osap.netlify.app" : null;
}
/** A path on the preview to go back to: one starting with a single "/", no scheme, no backslash, no fragment, short. */
export function safeBack(back) {
  const s = String(back == null ? "/" : back);
  return s.length < 2000 && /^\/(?![\/\\])[^#\s\\]*$/.test(s) ? s : "/";
}
/** A pull request (GitHub's JSON) whose preview may receive the owner's sign-in: made from a branch of the repository itself. */
export function trustedPr(pr) {
  const head = pr && pr.head && pr.head.repo, base = pr && pr.base && pr.base.repo;
  if (!head || !base || !head.full_name || !base.full_name) return false;
  return String(head.full_name).toLowerCase() === REPO.toLowerCase() && String(base.full_name).toLowerCase() === REPO.toLowerCase() && head.fork !== true;
}
