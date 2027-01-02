// The community chat board and the Easter egg hunt's leaderboard (tools/board.mjs has the rules). Every plan, signed in, to read too.
//   GET ?room=<topic>   its messages, what is new in the others, this person's name and choices. ?v=<version>: { same: true } when nothing has changed
//   GET ?lead=1         the leaderboard: people who chose to be on it, name, total points and place; and this person's own score, to share
//   POST { name } | { lead: true|false } | { post: { room, text, re } } | { remove: id } | { report: id } | { share: true }
//   POST { show: id } | { ban: who } | { unban: who }      the owner only, and { remove } for any message
// OFF until the setting OSAP_BOARD in Netlify is "on". Before that it can name early testers (emails or id:<account id>, comma separated, in
// Netlify, never here), and the owner sees it too. Everyone else gets { off: true }, and nothing is kept about them.
// No message waits for the owner and no email is sent (owner 3 Jan 2027).
// Logs carry the command and the status: never a message, a name or an account.
import { getStore } from "@netlify/blobs";
import { isOwner } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { accountKey } from "../../tools/hunt.mjs";
import { BoardError, isOpen, leaders, personKey, read, run, scoreText, tally, view } from "../../tools/board.mjs";

const MAX_BODY = 8192, CMDS = ["name", "lead", "post", "share", "remove", "report", "show", "ban", "unban"];
const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = (name) => getStore({ name, consistency: "strong" }), nowFor = () => Date.now();
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
/** tests only: stand-ins for Netlify Blobs, who is signed in and the clock */
export function useStore(f) { storeFor = f; }
export function useWho(f) { whoFor = f; }
export function useNow(f) { nowFor = f; }

async function versionOf(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join(""); }

export default async (req) => {
  const u = await ownerStep(req, await whoFor(req), env); // the owner only with the second step, as everywhere else
  if (!u || !u.id) return json({ error: "Sign in first." }, 401);
  const mod = isOwner(u, env("OSAP_OWNERS")), now = nowFor();
  if (!isOpen(env("OSAP_BOARD"), u, env("OSAP_OWNERS"), isOwner)) return json({ off: true });
  let cmd = req.method;
  try {
    const store = storeFor("osap-board"), me = await personKey(u.id), q = new URL(req.url).searchParams, hunt = (k) => storeFor("osap-hunt").get(k, { type: "json" }), score = async () => tally(await hunt(await accountKey(u.id)), now);
    const page = async (d) => { const o = view(d, me, mod, now, q.get("room") || "general"), v = await versionOf(JSON.stringify(o)); return json(q.get("v") === v ? { same: true } : { v, now, ...o }); };
    if (req.method === "GET") {
      const d = await read(store); if (q.get("lead") !== "1") return await page(d);
      const t = await score(); return json({ ...(await leaders(d, me, hunt, now)), score: { ...t, text: scoreText(t) } });
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: "That is not a request the page makes." }, 400); }
    cmd = (body && CMDS.find((k) => body[k] !== undefined)) || "unknown";
    const d = await run(store, u, body, { now, mod, score: body && body.share === true ? await score() : null });
    console.log("osap board", cmd, "ok");
    return await page(d);
  } catch (e) {
    const status = e instanceof BoardError ? e.status : 500;
    console.log("osap board", cmd, status);
    return json({ error: e instanceof BoardError ? e.message : "That did not go through. Try again." }, status);
  }
};
export const config = { path: "/api/osap-board" };
