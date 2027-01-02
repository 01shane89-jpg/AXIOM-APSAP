// The weekly Easter egg hunt (tools/hunt.mjs has the rules): every plan, signed in. The account is the token's, never one named in the
// request, and each account reads and writes only its own record.
//   GET                                       the eggs open today, this account's progress, score and badges
//   POST { start: case }                      opens an egg: the clock starts now, by the server's clock
//   POST { hint: case }                       the next hint
//   POST { answer: case, v, tools, story }    checks the answers. story { cc, id }: the trail the person opened, for the echo
// ?early=1 shows cases before their day, only to the owner and to the testers in the setting OSAP_HUNT_TESTERS (emails or id:<account id>,
// comma separated, in Netlify, never here; owner 1 Jan 2027: the team tests it first). Logs carry the command and the status: never an answer or an account.
import { getStore } from "@netlify/blobs";
import { isOwner } from "../../tools/owner.mjs";
import { ownerStep } from "../../tools/stepup.mjs";
import { CASES, read, view, run, HuntError } from "../../tools/hunt.mjs";
import { isOpen } from "../../tools/board.mjs";

const MAX_BODY = 4096;
const env = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : process.env[k]);
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let storeFor = () => getStore({ name: "osap-hunt", consistency: "strong" }), nowFor = () => Date.now();
let whoFor = async (req) => {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
};
// the story is read here, through the same gate and sign-in as the page's own request, so the page cannot make one up
let storyFor = async (req, s) => {
  if (!s || !/^[a-z]{2,3}$/.test(String(s.cc || "")) || !/^[a-z0-9]{6,40}$/.test(String(s.id || ""))) return null;
  const tok = req.headers.get("authorization").replace(/^Bearer\s+/, "");
  const r = await fetch(new URL(`/data/live/threads/${s.cc}.js`, req.url), { headers: { cookie: "nf_jwt=" + encodeURIComponent(tok) }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  const t = r && r.ok ? await r.text() : "", m = /^[^{]*=\s*(?=\{)/.exec(t);
  let d = null; try { d = m && JSON.parse(t.slice(m[0].length).trim().replace(/;\s*$/, "")); } catch { d = null; }
  if (!d || !Array.isArray(d.threads)) throw new HuntError(503, "That story could not be read just now. Try again in a minute.");
  const hit = d.threads.find((x) => x && x.id === s.id);
  if (!hit) throw new HuntError(409, "The news has moved on since you opened that story. Open a story again and answer from it.");
  return hit;
};
/** tests only: stand-ins for Netlify Blobs, who is signed in, the clock and the news */
export function useStore(f) { storeFor = f; }
export function useWho(f) { whoFor = f; }
export function useNow(f) { nowFor = f; }
export function useStory(f) { storyFor = f; }

export default async (req) => {
  const u = await ownerStep(req, await whoFor(req), env); // the owner only with the second step, as everywhere else
  if (!u || !u.id) return json({ error: "Sign in first." }, 401);
  const early = new URL(req.url).searchParams.get("early") === "1" && (isOwner(u, env("OSAP_OWNERS")) || isOwner(u, env("OSAP_HUNT_TESTERS"))), now = nowFor();
  const board = isOpen(env("OSAP_BOARD"), u, env("OSAP_OWNERS"), isOwner) ? { board: 1 } : {};   // the chat board is open to this person, so "Share my score" leads somewhere
  let cmd = req.method;
  try {
    const store = storeFor();
    if (req.method === "GET") return json({ ...view(await read(store, u.id), now, early), ...board });
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: "That is not a request the app makes." }, 400); }
    cmd = body && ["start", "hint", "answer"].find((k) => body[k]) || "unknown";
    const story = body && CASES.some((c) => c.echo && c.id === body.answer) ? await storyFor(req, body.story) : null, out = await run(store, u.id, body, { now, early, story });
    console.log("osap hunt", cmd, out.result ? (out.result.ok ? "solved" : "not yet") : "ok");
    return json({ ...out, ...board });
  } catch (e) {
    const status = e instanceof HuntError ? e.status : 500;
    console.log("osap hunt", cmd, status);
    return json({ error: e instanceof HuntError ? e.message : "That did not go through. Try again." }, status);
  }
};
export const config = { path: "/api/osap-hunt" };
