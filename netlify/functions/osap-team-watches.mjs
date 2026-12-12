// Team alert areas (tools/team_watches.mjs): checked here on every request from the signed-in Netlify Identity account against
// the team's own record (Blobs store "osap-teams", tools/teams.mjs). Nothing the page says about itself counts.
//   GET ?team=<id>              a member: the team's watch areas, which send alerts to me, whether the team's seats are open
//   GET ?team=<id>&log=1        an admin: the watch areas' decision records, newest first
//   POST {cmd, op, team, ...}   add, edit, remove (admins); alerts (any member: my own alerts and this device's channel)
// The push job reads every member's team alerts through netlify/functions/osap-push.mjs (its GitHub-signed list), not here.
// Logs carry the command, a short team id and the status only: never emails, names, channels, areas, words or reasons.
import { getStore } from "@netlify/blobs";
import { actorOf, TeamError } from "../../tools/teams.mjs";
import { list, readLog, run } from "../../tools/team_watches.mjs";
import { subOk } from "../../tools/webpush.mjs";

const MAX_BODY = 20000;
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let stores = () => ({ teams: getStore({ name: "osap-teams", consistency: "strong" }), watches: getStore({ name: "osap-team-watches", consistency: "strong" }) });
/** tests only: stand-ins for Netlify Blobs */
export function useStores(f) { stores = f; }

async function who(req) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
}

export default async (req) => {
  const actor = actorOf(await who(req));
  if (!actor) return json({ error: "Sign in first." }, 401);
  const S = stores();
  let cmd = req.method, team = "";
  try {
    if (req.method === "GET") {
      const u = new URL(req.url);
      team = u.searchParams.get("team") || "";
      if (u.searchParams.get("log")) return json({ log: await readLog(S.teams, S.watches, actor, team, Number(u.searchParams.get("limit")) || 100) });
      return json(await list(S.teams, S.watches, actor, team));
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: "too large" }, 413);
    let body; try { body = JSON.parse(text); } catch { return json({ error: "That is not a request the app makes." }, 400); }
    cmd = String((body && body.cmd) || "").slice(0, 12); team = String((body && body.team) || "");
    const out = await run(S.teams, S.watches, actor, body, { okSub: subOk });
    console.log("osap team watches", cmd, team.slice(5, 13), out.repeat ? "repeat" : "ok");
    return json(out);
  } catch (e) {
    const status = e instanceof TeamError ? e.status : 500;
    console.log("osap team watches", cmd, team.slice(5, 13), status);
    return json({ error: e instanceof TeamError ? e.message : "Something went wrong. Try again." }, status);
  }
};
export const config = { path: "/api/osap-team-watches" };
