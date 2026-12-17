// Preview pass (tools/preview_pass.mjs, netlify/functions/osap-preview-pass.mjs, assets/osap-tier.js).
// Run from the repo root: node tests/preview_pass.test.mjs
// Only the owner's account, and only for a preview of a pull request made from a branch of the OSAP repository itself, may
// carry its sign-in to a deploy preview. Everything else is refused, and a GitHub check that cannot run refuses too.
import fs from "node:fs";
import { previewPr, previewOrigin, safeBack, trustedPr, REPO, LIVE } from "../tools/preview_pass.mjs";

let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
globalThis.Netlify = { env: { get: () => "" } };
const fn = await import("../netlify/functions/osap-preview-pass.mjs");

/* ---------- which hosts are previews ---------- */
ok(previewPr("deploy-preview-1136--axiom-osap.netlify.app") === 1136, "a deploy preview host gives its PR number");
ok(previewPr("osap.axiom-intelligence-systems.com") === null, "the live site is not a preview");
ok(previewPr("deploy-preview-12--other-site.netlify.app") === null, "another Netlify site's preview is not ours");
ok(previewPr("deploy-preview-12--axiom-osap.netlify.app.evil.test") === null, "a look-alike host is not a preview");
ok(previewPr("claude-x--axiom-osap.netlify.app") === null, "a branch deploy is not a preview (not carried)");
ok(previewPr("deploy-preview-0--axiom-osap.netlify.app") === null, "PR 0 is not a preview");
ok(previewOrigin(7) === "https://deploy-preview-7--axiom-osap.netlify.app" && previewOrigin("x") === null && previewOrigin(-1) === null, "preview origin only for a plain number");
ok(LIVE === "https://osap.axiom-intelligence-systems.com", "the live site's address");

/* ---------- where the preview goes back to ---------- */
ok(safeBack("/?tab=th") === "/?tab=th", "a plain path is kept");
ok(safeBack("//evil.test/x") === "/", "a // path (another host) is refused");
ok(safeBack("/\\evil.test") === "/", "a backslash path is refused");
ok(safeBack("https://evil.test/") === "/", "a full address is refused");
ok(safeBack("/x#osap-pass=abc") === "/", "a path with its own # is refused");
ok(safeBack("/" + "a".repeat(3000)) === "/", "a very long path is refused");
ok(safeBack(null) === "/", "no path goes to the start");

/* ---------- whose pull request ---------- */
const pr = (head, fork) => ({ head: { repo: head ? { full_name: head, fork: !!fork } : null }, base: { repo: { full_name: REPO } } });
ok(trustedPr(pr(REPO)) === true, "a branch of the OSAP repository is trusted");
ok(trustedPr(pr("01shane89-jpg/axiom-apsap")) === true, "names are compared without case");
ok(trustedPr(pr("someone/AXIOM-APSAP", true)) === false, "a fork's pull request is not trusted");
ok(trustedPr(pr(null)) === false, "a pull request whose fork was deleted is not trusted");
ok(trustedPr({ head: { repo: { full_name: REPO } }, base: { repo: { full_name: "other/repo" } } }) === false, "a pull request on another repository is not trusted");
ok(trustedPr(null) === false, "no answer is not trusted");

/* ---------- the server check (netlify/functions/osap-preview-pass.mjs) ---------- */
const USERS = { "tok-owner": { id: "u1", email: "owner@test", app_metadata: { roles: ["owner"] } },
  "tok-boss": { id: "u2", email: "boss@test", confirmed_at: "2026-10-01T00:00:00Z", app_metadata: { roles: [] } },
  "tok-full": { id: "u3", email: "full@test", app_metadata: { roles: ["full"] } },
  "tok-grant": { id: "u4", email: "grant@test", app_metadata: { roles: ["locked:radar"] } } };
let ghCalls = 0, gh = {};
fn.useEnv((k) => (k === "OSAP_OWNERS" ? "boss@test" : ""));
fn.useFetch(async (url, opt) => {
  const u = String(url);
  if (u.endsWith("/.netlify/identity/user")) {
    const t = String((opt && opt.headers && opt.headers.authorization) || "").replace(/^Bearer /, "");
    return USERS[t] ? new Response(JSON.stringify(USERS[t]), { status: 200 }) : new Response("{}", { status: 401 });
  }
  const m = /api\.github\.com\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)$/.exec(u);
  if (m) { ghCalls++; const a = gh[m[2]]; if (!a) return new Response("{}", { status: 404 }); if (a === "down") throw new Error("offline"); if (a === 500) return new Response("{}", { status: 500 }); return new Response(JSON.stringify(a), { status: 200 }); }
  throw new Error("unexpected fetch " + u);
});
const call = async (tok, body, method = "POST") => {
  const r = await fn.default(new Request("https://osap.axiom-intelligence-systems.com/api/osap-preview-pass", { method, headers: tok ? { authorization: "Bearer " + tok, "content-type": "application/json" } : {}, body: method === "POST" ? JSON.stringify(body) : undefined }));
  return { status: r.status, j: await r.json(), cc: r.headers.get("cache-control") };
};
gh = { 101: pr(REPO), 102: pr("stranger/AXIOM-APSAP", true), 103: "down", 104: 500 };
let r = await call("tok-owner", { pr: 101 });
ok(r.status === 200 && r.j.ok === true && r.cc === "no-store", "owner (role) + PR from the repository: yes");
r = await call("tok-boss", { pr: 101 });
ok(r.status === 200 && r.j.ok === true, "owner named in OSAP_OWNERS: yes");
r = await call("tok-full", { pr: 101 });
ok(r.status === 403 && r.j.why === "owner", "a Full account that is not the owner: refused (owner)");
r = await call("tok-grant", { pr: 101 });
ok(r.status === 403 && r.j.why === "owner", "an account with named locked access: refused (owner)");
r = await call(null, { pr: 101 });
ok(r.status === 401 && r.j.why === "signin", "signed out: refused (signin)");
r = await call("tok-forged", { pr: 101 });
ok(r.status === 401 && r.j.why === "signin", "a token Identity does not know: refused (signin)");
r = await call("tok-owner", { pr: 102 });
ok(r.status === 403 && r.j.why === "pr", "owner + a fork's PR: refused (pr)");
r = await call("tok-owner", { pr: 999 });
ok(r.status === 403 && r.j.why === "pr", "owner + a PR that does not exist: refused (pr)");
r = await call("tok-owner", { pr: 103 });
ok(r.status === 503 && r.j.why === "check", "GitHub unreachable: refused (check), never guessed");
r = await call("tok-owner", { pr: 104 });
ok(r.status === 503 && r.j.why === "check", "GitHub error: refused (check)");
for (const bad of [0, -3, 1.5, "1; drop", 1e7, null]) { r = await call("tok-owner", { pr: bad }); ok(r.status === 400 && r.j.why === "pr", "bad PR number " + JSON.stringify(bad) + ": refused"); }
r = await call("tok-owner", null, "GET");
ok(r.status === 405, "GET: refused");
ghCalls = 0; await call("tok-owner", { pr: 101 }); await call("tok-owner", { pr: 101 });
ok(ghCalls === 0, "GitHub's answer is kept a minute (no call per tap)");
gh[105] = pr(REPO); await call("tok-full", { pr: 105 });
ok(ghCalls === 0, "a refused account never makes the server ask GitHub");

/* ---------- the page (assets/osap-tier.js) ---------- */
const page = fs.readFileSync("assets/osap-tier.js", "utf8");
const live = /var LIVE = "([^"]+)"/.exec(page), host = /var PREVIEW = (\/[^\n]+?\/)\.exec\(location\.hostname\)/.exec(page);
ok(live && live[1] === LIVE, "the page's live address is tools/preview_pass.mjs LIVE");
const re = host && eval(host[1]);
ok(re && ["deploy-preview-1136--axiom-osap.netlify.app", "osap.axiom-intelligence-systems.com", "deploy-preview-1--axiom-osap.netlify.app.evil.test", "x--axiom-osap.netlify.app"]
  .every((h) => (!!re.exec(h)) === (previewPr(h) !== null)), "the page's preview host test matches tools/preview_pass.mjs");
const sb = /function safeBack\(b\) \{([^\n]+)\}\n/.exec(page);
const pageBack = sb && new Function("b", sb[1]);
ok(pageBack && ["/?tab=th", "//evil.test/x", "/\\evil.test", "https://evil.test/", "/x#y", null, "/" + "a".repeat(3000)].every((b) => pageBack(b) === safeBack(b)), "the page's safe path matches tools/preview_pass.mjs");
ok(/origin = "https:\/\/deploy-preview-" \+ req\.pr \+ "--axiom-osap\.netlify\.app"/.test(page), "the live page only ever sends a token to a deploy preview of this site");
ok(/j\.ok !== true\) throw/.test(page), "the live page sends no token unless the server said yes");
ok(!/refresh_token[^\n]*osap-pass=|osap-pass=[^\n]*refresh_token/.test(page), "the refresh token is never put in the preview's address");

console.log(fails ? fails + " failed" : "all passed");
process.exit(fails ? 1 : 0);
