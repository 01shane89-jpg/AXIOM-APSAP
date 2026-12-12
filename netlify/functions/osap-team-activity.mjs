// Team activity log (tools/team_activity.mjs): one history of a team's decisions for its admins, read from the team, its
// alert areas and the cases it links, checked on every request from the signed-in Netlify Identity account.
//   GET ?team=<id>              an admin: the lines as JSON, newest first
//   GET ?team=<id>&csv=1        an admin: the same lines as a CSV file
// Read only. Logs carry a short team id and the status only.
import { getStore } from "@netlify/blobs";
import { actorOf, TeamError } from "../../tools/teams.mjs";
import { activity, toCsv } from "../../tools/team_activity.mjs";

let stores = () => ({ teams: getStore({ name: "osap-teams", consistency: "strong" }), watches: getStore({ name: "osap-team-watches", consistency: "strong" }),
  cases: getStore({ name: "osap-cases", consistency: "strong" }) });
/** tests only: stand-ins for Netlify Blobs */
export function useStores(f) { stores = f; }

async function who(req) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
}

export default async (req) => {
  const head = { "cache-control": "no-store" };
  if (req.method !== "GET") return Response.json({ error: "method not allowed" }, { status: 405, headers: head });
  const actor = actorOf(await who(req));
  if (!actor) return Response.json({ error: "Sign in first." }, { status: 401, headers: head });
  const u = new URL(req.url), team = u.searchParams.get("team") || "";
  try {
    const out = await activity(stores(), actor, team);
    console.log("osap team activity", team.slice(5, 13), out.lines.length);
    if (u.searchParams.get("csv")) return new Response(toCsv(out.lines), { headers: { ...head, "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="team-activity-' + new Date().toISOString().slice(0, 10) + '.csv"' } });
    return Response.json(out, { headers: head });
  } catch (e) {
    const status = e instanceof TeamError ? e.status : 500;
    console.log("osap team activity", team.slice(5, 13), status);
    return Response.json({ error: e instanceof TeamError ? e.message : "Something went wrong. Try again." }, { status, headers: head });
  }
};
export const config = { path: "/api/osap-team-activity" };
