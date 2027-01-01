// What the page needs for the paywall (assets/osap-tier.js): the tier rules, the signed-in user's plan, and which plans
// Stripe checkout sells. Nothing secret: never a key, only whether each plan has a price. It also keeps each account's
// agreement to the Terms (tools/terms.mjs): POST { accept: <version> } records a tick from the page. POST { offer: "cancel" |
// "keep" } answers the one-time question about a paid plan on another login (tools/stripe.mjs retireOtherPlan). POST { trial:
// "start" } starts the account's one 14-day free trial of Full (tools/trial.mjs), checked here from the account itself.
import { admin } from "@netlify/identity";
import { rulesForPage, tierOfRoles } from "../../tools/tiers.mjs";
import { courseForPage } from "../../tools/course.mjs";
import { earlyAccess, isOwner, planOf, planWithoutTrial, seatActive, signInPatch } from "../../tools/owner.mjs";
import { ownerStep, stepOn, stepReady } from "../../tools/stepup.mjs";
import { betaActive, testerActive, testerEnded, testerEnds } from "../../tools/codes.mjs";
import { stripeEnv, retireOtherPlan } from "../../tools/stripe.mjs";
import { staffRole } from "../../tools/support.mjs";
import { qaRole } from "../../tools/qa_notes.mjs";
import { TERMS_VERSION, termsAccepted, termsFromSignup, termsRecord } from "../../tools/terms.mjs";
import { checkoutPaused, newTrial, trialOn, trialRefusal, trialView } from "../../tools/trial.mjs";
import { embargoed, embargoResponse } from "../../tools/embargo.mjs";

export default async (req, context) => {
  // places under U.S. embargo (tools/embargo.mjs): no account answer, so the page cannot sign in there
  const banned = embargoed(context && context.geo);
  if (banned) return embargoResponse(banned, "json");
  if (req.method === "POST") {
    const b = await req.clone().json().catch(() => ({}));
    return b && b.trial ? startTrial(req, b.trial) : b && b.offer ? answerOffer(req, b.offer) : accept(req);
  }
  let tier = "free", email = null, uid = null, signedIn = false, owner = false, beta = null, testerOver = null, staff = null, qa = null, hunt = false, seat = null, notice = null, offer = null, step = null, terms = { version: TERMS_VERSION, accepted: false, at: null };
  const early = earlyAccess((k) => Netlify.env.get(k));
  const trials = { on: trialOn((k) => Netlify.env.get(k)), early, paused: checkoutPaused((k) => Netlify.env.get(k)) };
  let trial = trialView(null, "free", trials);
  const auth = req.headers.get("authorization");
  if (auth && /^Bearer\s+\S+$/.test(auth)) {
    const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
    const raw = r && r.ok ? await r.json().catch(() => null) : null, get = (k) => Netlify.env.get(k);
    const u = await ownerStep(req, raw, get);
    if (u) {
      signedIn = true; uid = u.id || null; email = u.email || null; tier = planOf(u, Netlify.env.get("OSAP_OWNERS"), tierOfRoles, early);
      owner = isOwner(u, Netlify.env.get("OSAP_OWNERS"));
      trial = trialView(u, planWithoutTrial(u, Netlify.env.get("OSAP_OWNERS"), tierOfRoles, early), trials);
      // the owner's own account only: is the second step on, is it still owed here, and can a passkey be added (assets/osap-stepup.js)
      if (isOwner(raw, get("OSAP_OWNERS")) && (stepOn(get) || stepReady(get))) step = { on: stepOn(get), held: !owner, ready: stepReady(get) };
      staff = staffRole(u, Netlify.env.get("OSAP_OWNERS")); // shows the Support button only; every support call is checked again
      qa = qaRole(u, Netlify.env.get("OSAP_OWNERS")); // shows the QA note button only; netlify/functions/osap-qa.mjs checks every call
      hunt = owner || isOwner(u, get("OSAP_HUNT_TESTERS")); // shows the Easter egg hunt before its day only; netlify/functions/osap-hunt.mjs checks every call
      if (betaActive(u.app_metadata)) beta = { until: u.app_metadata.osap_beta.until || null };
      // a beta tester: when the code runs out unless a QA note comes in, or that it already has
      if (testerActive(u.app_metadata)) beta = { ...beta, tester: true, runsOut: new Date(testerEnds(u.app_metadata.osap_beta)).toISOString(), lastNote: u.app_metadata.osap_beta.qaAt || null };
      testerOver = testerEnded(u.app_metadata);
      // a paid seat on a team (tools/teams.mjs), so the page can say Team rather than Full (owner 2026-12-07)
      if (seatActive(u.app_metadata)) seat = { team: u.app_metadata.osap_seat.team, until: u.app_metadata.osap_seat.until };
      // a one-time note for the page, e.g. a team seat replaced a personal plan (tools/stripe.mjs seatReplacesPlan); no ids or card data
      const n = (u.app_metadata || {}).osap_notice;
      if (n && n.kind === "seat_replaced_plan") notice = { kind: n.kind, tier: n.tier, refunded: Number(n.refunded) || 0, currency: n.currency || "usd", at: n.at };
      // a question asked once: a paid plan billed to this email on another OSAP login (only the plan names, never ids)
      const o = (u.app_metadata || {}).osap_offer;
      if (o && o.kind === "other_plans" && Array.isArray(o.plans) && o.plans.length) offer = { kind: o.kind, tiers: o.plans.map((x) => x.tier), at: o.at };
      // the Terms: agreed already, or ticked at sign-up and copied to the server's record now
      const patch = {};
      let agreed = termsAccepted(u);
      const ticked = !agreed && termsFromSignup(u);
      if (ticked) { patch.osap_terms = termsRecord("signup", Date.now(), ticked.at); agreed = { at: patch.osap_terms.at }; }
      terms = { version: TERMS_VERSION, accepted: !!agreed, at: agreed ? agreed.at : null };
      // "last seen" for the owner's Users list: written at most once an hour per account, and only the time
      // (read afresh just before writing, so a plan the Stripe webhook set a moment ago is not written back over)
      const last = Date.parse((u.app_metadata || {}).osap_seen || 0) || 0;
      if (uid && Date.now() - last > 3600e3) patch.osap_seen = new Date().toISOString();
      // "last sign-in": Identity never saves its own time, so the page says when a sign-in has just happened
      // (header x-osap-signin: 1, sent once after a password, a new account or an email link; never on a token renewal)
      if (uid && req.headers.get("x-osap-signin") === "1") Object.assign(patch, signInPatch(u.app_metadata));
      if (uid && Object.keys(patch).length) {
        await admin.getUser(uid).then((fresh) => admin.updateUser(uid, { app_metadata: { ...(fresh.appMetadata || {}), ...patch } })).catch(() => {});
      }
    }
  }
  // the way to pay (tools/stripe.mjs): which plans it sells, never a key
  const st = stripeEnv((k) => Netlify.env.get(k));
  return Response.json({
    gate: true, signedIn, uid, email, tier, owner, staff, qa, hunt, beta, testerOver, early, trial, seat, notice, offer, step, terms, rules: { ...rulesForPage(), course: courseForPage() },
    stripe: st.ok ? { test: st.test, prices: { full: !!st.prices.full }, yearly: { full: st.all.full.length > 1 } } : null,
  }, { headers: { "cache-control": "no-store" } });
};

/** The page's "I have read and agree" for this version of the Terms: written to the account by the server, with the time. */
async function accept(req) {
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return Response.json({ error: "Sign in first." }, { status: 401 });
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const u = r && r.ok ? await r.json().catch(() => null) : null;
  if (!u || !u.id) return Response.json({ error: "Sign in first." }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  if (b.accept !== TERMS_VERSION) return Response.json({ error: "The Terms have changed. Reload OSAP and read them again." }, { status: 409 });
  const had = termsAccepted(u);
  if (had) return Response.json({ ok: true, terms: { version: TERMS_VERSION, accepted: true, at: had.at } });
  const rec = termsRecord("prompt");
  try {
    const fresh = await admin.getUser(u.id);
    await admin.updateUser(u.id, { app_metadata: { ...(fresh.appMetadata || {}), osap_terms: rec } });
  } catch {
    return Response.json({ error: "Your agreement could not be saved. Try again in a minute." }, { status: 502 });
  }
  console.log("osap terms accepted", TERMS_VERSION);
  return Response.json({ ok: true, terms: { version: TERMS_VERSION, accepted: true, at: rec.at } }, { headers: { "cache-control": "no-store" } });
}

/** Start the free trial for the signed-in account: its own fresh record decides (one trial ever, Free plan, confirmed email,
    Terms agreed), and only the server's clock sets the dates. Nothing is sent to Stripe and no card is asked for. */
async function startTrial(req, ask) {
  const no = (status, error) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
  if (ask !== "start") return no(400, "Unknown request.");
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return no(401, "Sign in first.");
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const u = r && r.ok ? await r.json().catch(() => null) : null;
  if (!u || !u.id) return no(401, "Sign in first.");
  let fresh;
  try { fresh = await identity().getUser(u.id); } catch { return no(502, "The trial could not be started. Try again in a minute."); }
  const m = (fresh && (fresh.appMetadata || fresh.app_metadata)) || {}, now = { ...u, app_metadata: m };
  const early = earlyAccess((k) => getEnv(k)), base = planWithoutTrial(now, getEnv("OSAP_OWNERS"), tierOfRoles, early);
  const why = trialRefusal(now, base, { on: trialOn((k) => getEnv(k)), early, terms: termsAccepted(now) });
  if (why) return no(why.status, why.error);
  const rec = newTrial();
  try { await identity().updateUser(u.id, { app_metadata: { ...m, osap_trial: rec } }); }
  catch { return no(502, "The trial could not be started. Try again in a minute."); }
  console.log("osap trial started");
  return Response.json({ ok: true, until: rec.until }, { headers: { "cache-control": "no-store" } });
}

/** The person's answer to the one-time question about a paid plan on another of their logins: "cancel" cancels and refunds
    each one again checked to be billed to this account's own confirmed email; "keep" leaves them. Either way it is not asked
    again. Nothing here acts without that answer. */
async function answerOffer(req, answer) {
  if (answer !== "cancel" && answer !== "keep") return Response.json({ error: "Unknown answer." }, { status: 400 });
  const auth = req.headers.get("authorization");
  if (!auth || !/^Bearer\s+\S+$/.test(auth)) return Response.json({ error: "Sign in first." }, { status: 401 });
  const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
  const u = r && r.ok ? await r.json().catch(() => null) : null;
  if (!u || !u.id) return Response.json({ error: "Sign in first." }, { status: 401 });
  let fresh;
  try { fresh = await identity().getUser(u.id); } catch { return Response.json({ error: "Try again in a minute." }, { status: 502 }); }
  const m = (fresh && (fresh.appMetadata || fresh.app_metadata)) || {}, o = m.osap_offer;
  if (!o || o.kind !== "other_plans" || !Array.isArray(o.plans)) return Response.json({ ok: true, done: [] });
  const done = [], failed = [];
  if (answer === "cancel") {
    const env = stripeEnv((k) => getEnv(k));
    for (const p of o.plans.slice(0, 3)) {
      try { const x = await retireOtherPlan(env, u, p.subscription, fetchFn); if (x) done.push({ tier: x.tier, refunded: x.refunded, currency: x.currency }); }
      catch (e) { failed.push(p.subscription); }
    }
  }
  const again = await identity().getUser(u.id).catch(() => fresh), am = { ...((again && (again.appMetadata || again.app_metadata)) || m) };
  delete am.osap_offer;
  if (failed.length) am.osap_offer = { ...o, plans: o.plans.filter((p) => failed.includes(p.subscription)), at: o.at };
  await identity().updateUser(u.id, { app_metadata: am }).catch(() => {});
  console.log("osap other-login plan", answer, "done " + done.length, failed.length ? "FAILED " + failed.length + ", check by hand" : "");
  return Response.json({ ok: !failed.length, done, failed: failed.length }, { headers: { "cache-control": "no-store" } });
}
// tests: stand-ins for the Identity admin API, Stripe's fetch and the environment
let identity = () => admin, fetchFn = (...a) => fetch(...a), getEnv = (k) => Netlify.env.get(k);
export function useIdentity(f) { identity = f; }
export function useFetch(f) { fetchFn = f; }
export function useEnv(f) { getEnv = f; }

export const config = { path: "/api/osap-account" };
