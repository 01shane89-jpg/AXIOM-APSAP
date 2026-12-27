// Team, Organisation and paid-pilot accounts (tools/teams.mjs): checked here on every request from the signed-in Netlify
// Identity account. Nothing the page says about itself counts.
//   GET                                   signed in: my team, the team invites waiting for my confirmed email, launch places left
//   GET ?team=<id>&log=1                  an admin: the team's decision records, newest first
//   POST {cmd, op, team?, ...}            a command (create, rename, plan, invite, uninvite, accept, decline, remove, leave,
//                                         admin, call, link, unlink)
//   POST {cmd:"checkout", team}           an admin: a Stripe Checkout page for the team's plan ({ url }; the page goes there)
//   POST {cmd:"seats", team, seats}       an admin: more or fewer seats on a paid Team or Organisation (Stripe prorates now)
// Stripe sells Team, Organisation and the pilot (tools/stripe.mjs; test keys on deploy previews charge nobody). Prices, seats
// and discounts are worked out here, never taken from the page. Without Stripe set up (or with STRIPE_TEAMS=off) GET reports
// payments: null and the page says payment opens soon. Records are in the Netlify Blobs store "osap-teams"; seats are written
// to each member's Identity app_metadata.osap_seat. Logs carry the command, a short team id and the status only: never
// emails, names, reasons, keys or Stripe's answers.
import { admin } from "@netlify/identity";
import { getStore } from "@netlify/blobs";
import { actorOf, mine, readLog, run, writeSeats, checkoutFor, seatsFor, TeamError } from "../../tools/teams.mjs";
import { stripeEnv, stripeCall, couponBody, teamSessionBody, seatsUpdateBody, seatReplacesPlan, LINE_NAMES, TEAM_TAX_CODE } from "../../tools/stripe.mjs";
import { getCase, run as caseRun, actorOf as caseActor } from "../../tools/cases.mjs";
import { termsAccepted } from "../../tools/terms.mjs";
import { isTestAccount, checkoutRefusal } from "../../tools/test_accounts.mjs";
import nodemailer from "nodemailer";
import { mailEnv, sendInvite, smtpOptions } from "../../tools/mail.mjs";

const MAX_BODY = 4096;
const json = (o, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
let stores = () => ({ teams: getStore({ name: "osap-teams", consistency: "strong" }), cases: getStore({ name: "osap-cases", consistency: "strong" }) });
let identity = () => admin, fetchFn = (...a) => fetch(...a), getEnv = (k) => Netlify.env.get(k);
/** tests only: stand-ins for Netlify Blobs, the Identity admin API, Stripe's API and the environment */
export function useStores(f) { stores = f; }
export function useIdentity(f) { identity = f; }
export function useFetch(f) { fetchFn = f; }
export function useEnv(f) { getEnv = f; }
let mailTransport = (env) => nodemailer.createTransport(smtpOptions(env)); // Google Workspace SMTP as support@ (tools/mail.mjs); tests: a stand-in
export function useMail(f) { mailTransport = f; }
const payEnv = () => { const e = stripeEnv(getEnv); return e.ok && e.teams ? e : null; };
// a seat that starts cancels and refunds the person's own Mid or Full (tools/stripe.mjs seatReplacesPlan)
const onSeat = () => seatReplacesPlan(identity(), stripeEnv(getEnv), fetchFn);

async function who(req) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return null;
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  return r && r.ok ? await r.json().catch(() => null) : null;
}

export default async (req) => {
  const me = await who(req), actor = actorOf(me);
  if (!actor) return json({ error: "Sign in first." }, 401);
  const S = stores();
  let cmd = req.method;
  try {
    if (req.method === "GET") {
      const u = new URL(req.url), id = u.searchParams.get("team");
      if (id && u.searchParams.get("log")) return json({ log: await readLog(S.teams, actor, id, Number(u.searchParams.get("limit")) || 100) });
      const { seat, ...out } = await mine(S.teams, actor);
      const had = ((me.app_metadata || {}).osap_seat) || null;
      if (JSON.stringify(had) !== JSON.stringify(seat)) await writeSeats(identity(), [{ uid: actor.uid, seat }], onSeat());
      return json({ ...out, seatChanged: JSON.stringify(had) !== JSON.stringify(seat), payments: payEnv() ? { test: payEnv().test } : null });
    }
    if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: "too large" }, 413);
    let b;
    try { b = JSON.parse(raw) || {}; } catch (e) { return json({ error: "bad json" }, 400); }
    cmd = String(b.cmd || "").slice(0, 16);

    if (cmd === "checkout" || cmd === "seats") {
      const pe = payEnv();
      if (!pe) return json({ error: "Payments for teams are not switched on yet. Nothing was charged." }, 503);
      if (cmd === "seats") {
        const s = await seatsFor(S.teams, actor, b.team, b.seats);
        const sub = await stripeCall(pe, "GET", "/subscriptions/" + encodeURIComponent(s.subscription), null, fetchFn);
        const products = {};
        // an Organisation's first seat over 25 needs its own product to be priced on
        const has = (k) => ((sub.items && sub.items.data) || []).some((i) => i.price && i.price.unit_amount === (s.quote.lines.find((l) => l.key === k) || {}).unit);
        for (const l of s.quote.lines) if (l.key === "org_seat" && !has("org_seat")) products.org_seat = (await stripeCall(pe, "POST", "/products", { name: LINE_NAMES.org_seat, tax_code: TEAM_TAX_CODE, metadata: { osap_line: "org_seat" } }, fetchFn)).id;
        await stripeCall(pe, "POST", "/subscriptions/" + encodeURIComponent(s.subscription), seatsUpdateBody(sub, s.quote, products), fetchFn);
        console.log("osap team seats", String(b.team).slice(5, 13), pe.test ? "test" : "live", "ok");
        return json({ ok: true, quote: s.quote });
      }
      const c = await checkoutFor(S.teams, actor, b.team);
      // paying needs the Terms agreed (tools/terms.mjs), recorded by the server, not said by the page
      if (!termsAccepted(me)) return json({ error: "Agree to the Terms first: reload OSAP and tick the box. Nothing was charged." }, 403);
      // a payment test account pays only on the test copy, and its team's payment is marked as a test (tools/test_accounts.mjs)
      const test = isTestAccount(me, getEnv), refused = checkoutRefusal(test, pe);
      if (refused) return json({ error: refused }, 403);
      const cb = couponBody(c.quote, c.team);
      const coupon = cb ? (await stripeCall(pe, "POST", "/coupons", cb, fetchFn)).id : null;
      const origin = new URL(req.url).origin;
      const sess = await stripeCall(pe, "POST", "/checkout/sessions", teamSessionBody({ team: c.team, plan: c.plan, interval: c.interval, q: c.quote, email: c.email, origin,
        tax: pe.tax, managed: pe.managed, tos: pe.tos, coupon, launch: c.launch, credit: c.credit, test }), fetchFn);
      if (!sess.url) return json({ error: "Checkout could not be opened. Nothing was charged; try again in a minute." }, 502);
      console.log("osap team checkout", String(b.team).slice(5, 13), c.plan, pe.test ? "test" : "live", "ok");
      return json({ url: sess.url, test: pe.test, quote: c.quote });
    }

    // a team admin may link, invite into and remove from only the cases they lead (tools/cases.mjs decides)
    const cActor = caseActor(me);
    const leads = async (c) => (await getCase(S.cases, cActor, c).catch(() => null))?.role === "lead";
    const out = await run(S.teams, actor, b, { leads });
    const seatsWritten = out.seats.length ? await writeSeats(identity(), out.seats, onSeat()) : 0;
    const cases = [];
    for (const [i, c] of out.cases.entries()) {
      const op = String(b.op).slice(0, 56) + "-c" + i;
      try { await caseRun(S.cases, cActor, { ...c, op }); cases.push({ case: c.case, cmd: c.cmd, ok: true }); }
      catch (e) { cases.push({ case: c.case, cmd: c.cmd, ok: false, error: e.status ? e.message : "Something went wrong." }); }
    }
    // a new invite on a paid team: the generic welcome and steps go to the address from support@ (tools/mail.mjs)
    let emailed = null;
    if (cmd === "invite" && !out.repeat && out.view && (out.view.status === "active" || out.view.status === "past_due"))
      emailed = await sendInvite(mailEnv(getEnv), b.email, new URL(req.url).origin, S.teams, { transport: mailTransport });
    console.log("osap team", cmd, out.decision ? out.decision.team.slice(5, 13) + ":" + out.decision.version : "-", out.repeat ? "repeat" : "ok", "seats " + seatsWritten, emailed ? "mail " + emailed : "", "cases " + cases.filter((c) => c.ok).length + "/" + cases.length);
    return json({ team: out.view, decision: out.decision, repeat: !!out.repeat, cases, emailed });
  } catch (e) {
    const status = e instanceof TeamError ? e.status : e && e.status === 502 ? 502 : 500;
    console.log("osap team", cmd, "refused", status);
    return json({ error: e instanceof TeamError || status === 502 ? e.message : "Something went wrong. Try again." }, status);
  }
};

export const config = { path: "/api/osap-teams" };
