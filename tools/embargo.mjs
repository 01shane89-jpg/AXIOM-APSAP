// Sanctions block (owner 2026-12-19, after the active-duty legal review: "do it"). OSAP is not offered in places under
// comprehensive U.S. embargo. The Terms already bar them (terms.html, sanctions and export); this makes the server refuse them.
// Where it is enforced (all server side; the page cannot turn it off):
//   netlify/edge-functions/osap-embargo.js   the app page itself, so the sign-in screen never loads there
//   netlify/edge-functions/osap-data.js      every data and source file, before sign-in is even checked
//   netlify/functions/osap-account.mjs       the account answer the page signs in with (plan, Terms, offers)
//   netlify/functions/stripe-checkout.mjs    checkout (Stripe screens payments too; this stops it before Stripe)
// Location is Netlify's own geolocation of the request (context.geo), never anything the browser sends. A VPN can get past
// it; that is accepted: the block is the reasonable step, the Terms and Stripe's screening are the others.
// Not covered: Netlify Identity's own sign-up address (/.netlify/identity/signup) runs on Netlify, outside our code, so an
// account can still be made there by calling it directly. Such an account gets nothing: the page, data and account answer
// are all refused from these places.
// The list is the conservative one: the comprehensively embargoed countries and the sanctioned regions of Ukraine.
// Syria stays listed although most U.S. sanctions on it were lifted in 2025, because export rules for it still apply;
// taking a place off is a one-line change here, with the tests in tests/embargo.test.mjs.
export const EMBARGO_COUNTRIES = Object.freeze({ CU: "Cuba", IR: "Iran", KP: "North Korea", SY: "Syria" });
// ISO 3166-2:UA codes: Crimea (43), Sevastopol (40), Donetsk (14), Luhansk (09). Netlify gives the code without "UA-".
// Donetsk and Luhansk are blocked whole: location cannot tell the occupied part from the rest.
export const EMBARGO_REGIONS = Object.freeze({ UA: Object.freeze({ "43": "Crimea", "40": "Sevastopol", "14": "Donetsk", "09": "Luhansk" }) });

function code(v) { return String((v && v.code) || "").trim().toUpperCase(); }

/** geo (Netlify context.geo) -> { country, region } if the request is from a blocked place, else null. Missing geo is not blocked. */
export function embargoed(geo) {
  const c = code(geo && geo.country);
  if (!c) return null;
  if (EMBARGO_COUNTRIES[c]) return { country: c, region: null };
  const regions = EMBARGO_REGIONS[c];
  if (regions) {
    const s = code(geo.subdivision).replace(new RegExp("^" + c + "-"), "");
    if (regions[s]) return { country: c, region: s };
  }
  return null;
}

/** the 451 answer, as plain text (data files are loaded as scripts, so it runs nothing) or a short page */
export function embargoResponse(hit, kind) {
  const headers = { "cache-control": "no-store", "x-osap-blocked": "embargo" };
  // a log line names only the place, never the address or account (no personal data in logs)
  try { console.log(JSON.stringify({ event: "embargo.blocked", country: hit.country, region: hit.region, kind })); } catch (e) { /* logging is best effort */ }
  if (kind === "page") {
    return new Response(
      "<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>OSAP is not available here</title>" +
        "<body style='font:16px/1.5 system-ui,sans-serif;max-width:36em;margin:3em auto;padding:0 1em'><h1 style='font-size:1.3em'>OSAP is not available in this location</h1>" +
        "<p>AXIOM OSAP cannot be offered where United States sanctions apply. See the <a href='/terms.html'>Terms of Service</a>.</p>" +
        "<p>If you think this is wrong, write to support@axiom-intelligence-systems.com.</p>",
      { status: 451, headers: { ...headers, "content-type": "text/html; charset=utf-8" } }
    );
  }
  if (kind === "json") return new Response(JSON.stringify({ error: "not available in this location" }), { status: 451, headers: { ...headers, "content-type": "application/json; charset=utf-8" } });
  return new Response("/* osap: not available in this location */\n", { status: 451, headers: { ...headers, "content-type": "text/plain; charset=utf-8" } });
}
