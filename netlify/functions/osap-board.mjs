// The community chat board and the Easter egg hunt's leaderboard (tools/board.mjs has the rules). Every plan, signed in, to read too.
//   GET                 the messages, this person's name and choices. ?v=<version>: { same: true } when nothing has changed
//   GET ?lead=1         the leaderboard: people who chose to be on it, name, total points and place
//   POST { name } | { lead: true|false } | { post: { room, text, re } } | { remove: id } | { report: id }
//   POST { show: id } | { ban: who } | { unban: who }      the owner only, and { remove } for any message
// OFF until the setting OSAP_BOARD in Netlify is "on". Before that it can name early testers (emails or id:<account id>, comma separated, in
// Netlify, never here), and the owner sees it too. Everyone else gets { off: true }, and nothing is kept about them.
// The owner gets an email, at most one every three hours, when a message waits or is reported: a count, never the words or a name.
// Logs carry the command and the status: never a message, a name or an account.
import { getStore } from "@netlify/blobs";
import nodemailer from "nodemailer";
import { isOwner } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { mailEnv, smtpOptions } from "../../tools/mail.mjs";
import { BoardError, leaders, personKey, read, run, view } from "../../tools/board.mjs";

const MAX_BODY = 8192, CMDS = ["name", "lead", "post", "remove", "report", "show", "ban", "unban"];
const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = (name) => getStore({ name, consistency: "strong" }), nowFor = () => Date.now(), transport = (m) => nodemailer.createTransport(smtpOptions(m));
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
/** tests only: stand-ins for Netlify Blobs, who is signed in, the clock and the mail server */
export function useStore(f) { storeFor = f; }
export function useWho(f) { whoFor = f; }
export function useNow(f) { nowFor = f; }
export function useTransport(f) { transport = f; }

async function versionOf(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join(""); }
async function tellOwner(n) {
  const m = mailEnv(env); if (!m.ok) return;
  try { await transport(m).sendMail({ from: "OSAP community <" + m.user + ">", to: m.user, subject: "OSAP community board: a message needs you", text: `${n} message${n === 1 ? "" : "s"} waiting to be read on the community board, or reported by someone.\n\nhttps://axiom-intelligence-systems.com/board\n` }); }
  catch (e) { console.log("osap board: mail failed", (e && (e.responseCode || e.code)) || ""); }
}

export default async (req) => {
  const u = await ownerStep(req, await whoFor(req), env); // the owner only with the second step, as everywhere else
  if (!u || !u.id) return json({ error: "Sign in first." }, 401);
  const mod = isOwner(u, env("OSAP_OWNERS")), set = String(env("OSAP_BOARD") || "").trim(), now = nowFor();
  if (set.toLowerCase() !== "on" && !mod && !isOwner(u, set)) return json({ off: true });
  let cmd = req.method;
  try {
    const store = storeFor("osap-board"), me = await personKey(u.id), q = new URL(req.url).searchParams;
    const page = async (d) => { const o = view(d, me, mod, now), v = await versionOf(JSON.stringify(o)); return json(q.get("v") === v ? { same: true } : { v, now, ...o }); };
    if (req.method === "GET") {
      const d = await read(store); if (q.get("lead") !== "1") return await page(d);
      const H = storeFor("osap-hunt"); return json(await leaders(d, me, (k) => H.get(k, { type: "json" }), now));
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: "That is not a request the page makes." }, 400); }
    cmd = (body && CMDS.find((k) => body[k] !== undefined)) || "unknown";
    const { d, tell } = await run(store, u, body, { now, mod });
    if (tell && !mod) await tellOwner(d.m.filter((m) => (m.s || (m.rep || []).length) && !(d.p[m.w] || {}).ban).length);
    console.log("osap board", cmd, "ok");
    return await page(d);
  } catch (e) {
    const status = e instanceof BoardError ? e.status : 500;
    console.log("osap board", cmd, status);
    return json({ error: e instanceof BoardError ? e.message : "That did not go through. Try again." }, status);
  }
};
export const config = { path: "/api/osap-board" };
