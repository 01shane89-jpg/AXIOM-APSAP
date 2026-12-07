// What the page needs for the paywall (assets/osap-tier.js): the tier rules, the signed-in user's plan, and which plans
// Stripe checkout sells. Nothing secret: never a key, only whether each plan has a price.
import { admin } from "@netlify/identity";
import { rulesForPage, tierOfRoles } from "../../tools/tiers.mjs";
import { courseForPage } from "../../tools/course.mjs";
import { earlyAccess, isOwner, planOf, seatActive } from "../../tools/owner.mjs";
import { betaActive } from "../../tools/codes.mjs";
import { stripeEnv } from "../../tools/stripe.mjs";
import { staffRole } from "../../tools/support.mjs";
import { qaRole } from "../../tools/qa_notes.mjs";

export default async (req) => {
  let tier = "free", email = null, uid = null, signedIn = false, owner = false, beta = null, staff = null, qa = null, seat = null;
  const early = earlyAccess((k) => Netlify.env.get(k));
  const auth = req.headers.get("authorization");
  if (auth && /^Bearer\s+\S+$/.test(auth)) {
    const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
    const u = r && r.ok ? await r.json().catch(() => null) : null;
    if (u) {
      signedIn = true; uid = u.id || null; email = u.email || null; tier = planOf(u, Netlify.env.get("OSAP_OWNERS"), tierOfRoles, early);
      owner = isOwner(u, Netlify.env.get("OSAP_OWNERS"));
      staff = staffRole(u, Netlify.env.get("OSAP_OWNERS")); // shows the Support button only; every support call is checked again
      qa = qaRole(u, Netlify.env.get("OSAP_OWNERS")); // shows the QA note button only; netlify/functions/osap-qa.mjs checks every call
      if (betaActive(u.app_metadata)) beta = { until: u.app_metadata.osap_beta.until || null };
      // a paid seat on a team (tools/teams.mjs), so the page can say Team rather than Full (Shane 2026-12-07)
      if (seatActive(u.app_metadata)) seat = { team: u.app_metadata.osap_seat.team, until: u.app_metadata.osap_seat.until };
      // "last seen" for the owner's Users list: written at most once an hour per account, and only the time
      // (read afresh just before writing, so a plan the Stripe webhook set a moment ago is not written back over)
      const last = Date.parse((u.app_metadata || {}).osap_seen || 0) || 0;
      if (uid && Date.now() - last > 3600e3) {
        await admin.getUser(uid).then((fresh) => admin.updateUser(uid, { app_metadata: { ...(fresh.appMetadata || {}), osap_seen: new Date().toISOString() } })).catch(() => {});
      }
    }
  }
  // the way to pay (tools/stripe.mjs): which plans it sells, never a key
  const st = stripeEnv((k) => Netlify.env.get(k));
  return Response.json({
    gate: true, signedIn, uid, email, tier, owner, staff, qa, beta, early, seat, rules: { ...rulesForPage(), course: courseForPage() },
    stripe: st.ok ? { test: st.test, prices: { mid: !!st.prices.mid, full: !!st.prices.full } } : null,
  }, { headers: { "cache-control": "no-store" } });
};

export const config = { path: "/api/osap-account" };
