// What the page needs for the paywall (assets/osap-tier.js): the tier rules, the signed-in user's plan, and Paddle's public
// checkout settings. Nothing secret: the Paddle client token is a public, checkout-only token.
import { admin } from "@netlify/identity";
import { rulesForPage, tierOfRoles } from "../../tools/tiers.mjs";
import { earlyAccess, isOwner, planOf } from "../../tools/owner.mjs";
import { betaActive } from "../../tools/codes.mjs";
import { stripeEnv } from "../../tools/stripe.mjs";
import { staffRole } from "../../tools/support.mjs";

const ids = (k) => String(Netlify.env.get(k) || "").split(",").map((s) => s.trim()).filter(Boolean);

export default async (req) => {
  let tier = "free", email = null, uid = null, signedIn = false, owner = false, beta = null, staff = null;
  const early = earlyAccess((k) => Netlify.env.get(k));
  const auth = req.headers.get("authorization");
  if (auth && /^Bearer\s+\S+$/.test(auth)) {
    const r = await fetch(new URL("/.netlify/identity/user", req.url), { headers: { authorization: auth } }).catch(() => null);
    const u = r && r.ok ? await r.json().catch(() => null) : null;
    if (u) {
      signedIn = true; uid = u.id || null; email = u.email || null; tier = planOf(u, Netlify.env.get("OSAP_OWNERS"), tierOfRoles, early);
      owner = isOwner(u, Netlify.env.get("OSAP_OWNERS"));
      staff = staffRole(u, Netlify.env.get("OSAP_OWNERS")); // shows the Support button only; every support call is checked again
      if (betaActive(u.app_metadata)) beta = { until: u.app_metadata.osap_beta.until || null };
      // "last seen" for the owner's Users list: written at most once an hour per account, and only the time
      // (read afresh just before writing, so a plan the Paddle webhook set a moment ago is not written back over)
      const last = Date.parse((u.app_metadata || {}).osap_seen || 0) || 0;
      if (uid && Date.now() - last > 3600e3) {
        await admin.getUser(uid).then((fresh) => admin.updateUser(uid, { app_metadata: { ...(fresh.appMetadata || {}), osap_seen: new Date().toISOString() } })).catch(() => {});
      }
    }
  }
  const token = Netlify.env.get("PADDLE_CLIENT_TOKEN") || null;
  // the backup way to pay (tools/stripe.mjs): offered only while Paddle is not set up; which plans it sells, never a key
  const st = token ? { ok: false } : stripeEnv((k) => Netlify.env.get(k));
  return Response.json({
    gate: true, signedIn, uid, email, tier, owner, staff, beta, early, rules: rulesForPage(),
    paddle: token ? { token, sandbox: /^test_/.test(token), prices: { mid: ids("PADDLE_PRICE_MID")[0] || null, full: ids("PADDLE_PRICE_FULL")[0] || null } } : null,
    stripe: st.ok ? { test: st.test, prices: { mid: !!st.prices.mid, full: !!st.prices.full } } : null,
  }, { headers: { "cache-control": "no-store" } });
};

export const config = { path: "/api/osap-account" };
