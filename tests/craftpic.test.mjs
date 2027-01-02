// Unit test for the craft picture lookup (netlify/edge-functions/osap-craftpic.js), no network: fetch and Netlify are stubbed.
// Usage: node tests/craftpic.test.mjs
import assert from "node:assert/strict";
import handler, { imoOk, categoryOf, freeLicence, pick, config } from "../netlify/edge-functions/osap-craftpic.js";
import { CRAFT_TYPES } from "../tools/craft_types.mjs";

assert.equal(config.path, "/api/craft-photo");
const Q = (s) => new URLSearchParams(s);
// IMO check digit (Emma Maersk 9321483 is valid; the 600000000 in owner's screenshot is not an IMO number at all)
assert.ok(imoOk("9321483"));
for (const bad of ["9321484", "600000000", "932148", "93214830", "abcdefg", ""]) assert.ok(!imoOk(bad), bad);
assert.deepEqual(categoryOf(Q("imo=9321483")), { cat: "IMO 9321483", basis: "imo", id: "9321483" });
assert.deepEqual(categoryOf(Q("reg=g-eupt")), { cat: "G-EUPT (aircraft)", basis: "reg", id: "G-EUPT" });
assert.deepEqual(categoryOf(Q("reg=N747NA")), { cat: "N747NA (aircraft)", basis: "reg", id: "N747NA" });
// names, wildcards, other namespaces, both at once, serials with no letter: refused
for (const bad of ["imo=9321484", "name=EMMA", "reg=", "reg=1234", "reg=N747NA|Category:X", "reg=G-EUPT/../x", "reg=ABCDEFGHIJ", "imo=9321483&reg=G-EUPT", "type=B748&reg=G-EUPT", "type=B7480", "type=", "type=B7|8", "reg=Category:Foo", ""])
  assert.equal(categoryOf(Q(bad)), null, bad);

// licences: free ones pass, anything non-commercial, no-derivatives, non-free or restricted does not
const M = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));
assert.ok(freeLicence(M({ License: "cc-by-sa-4.0", LicenseShortName: "CC BY-SA 4.0" })));
assert.ok(freeLicence(M({ License: "cc-by-2.0", LicenseShortName: "CC BY 2.0" })));
assert.ok(freeLicence(M({ License: "cc0", LicenseShortName: "CC0" })));
assert.ok(freeLicence(M({ License: "pd", LicenseShortName: "Public domain" })));
assert.ok(!freeLicence(M({ License: "cc-by-nc-2.0", LicenseShortName: "CC BY-NC 2.0" })), "non-commercial");
assert.ok(!freeLicence(M({ License: "cc-by-nd-4.0", LicenseShortName: "CC BY-ND 4.0" })), "no derivatives");
assert.ok(!freeLicence(M({ License: "cc-by-sa-4.0", LicenseShortName: "CC BY-SA 4.0", NonFree: "true" })), "non-free");
assert.ok(!freeLicence(M({ License: "cc-by-sa-4.0", LicenseShortName: "CC BY-SA 4.0", Restrictions: "personality" })), "restricted");
assert.ok(!freeLicence(M({ License: "", LicenseShortName: "Copyrighted" })), "unknown licence");
assert.ok(!freeLicence(undefined));

const page = (title, o = {}) => ({ title: "File:" + title, imageinfo: [{ mime: "image/jpeg", thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/" + title + "/640px-" + title + "?utm_source=x",
  thumbwidth: 640, thumbheight: 427, descriptionurl: "https://commons.wikimedia.org/wiki/File:" + title,
  extmetadata: M({ License: "cc-by-sa-4.0", LicenseShortName: "CC BY-SA 4.0", LicenseUrl: "http://creativecommons.org/licenses/by-sa/4.0", Artist: '<a href="//x">Jane <b>Doe</b></a>', DateTimeOriginal: "2019-06-01", ...o.meta }), ...o.ii }] });
const x = pick(page("Ship.jpg"));
assert.equal(x.thumb, "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Ship.jpg/640px-Ship.jpg", "tracking query taken off");
assert.equal(x.author, "Jane Doe", "the author's name without HTML");
assert.equal(x.licenceUrl, "https://creativecommons.org/licenses/by-sa/4.0");
assert.equal(x.page, "https://commons.wikimedia.org/wiki/File:Ship.jpg");
// Commons serves thumbnails from thumb.wikimedia.org since about the turn of 2027: no picture showed until this was let through
assert.equal(pick(page("Ship.jpg", { ii: { thumburl: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Ship.jpg/960px-Ship.jpg?utm_source=x" } })).thumb, "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Ship.jpg/960px-Ship.jpg");
assert.equal(pick(page("Evil.jpg", { ii: { thumburl: "https://thumb.wikimedia.org.evil.example/wikipedia/commons/x.jpg" } })), null, "a look-alike host is refused");
assert.equal(pick(page("Ship.svg", { ii: { mime: "image/svg+xml" } })), null, "pictures only");
assert.equal(pick(page("Evil.jpg", { ii: { thumburl: "https://evil.example/x.jpg" } })), null, "only Commons' own picture server");
assert.equal(pick(page("Evil.jpg", { ii: { descriptionurl: "javascript:alert(1)" } })), null, "only Commons' own file pages");
assert.equal(pick(page("Nc.jpg", { meta: M({ License: "cc-by-nc-2.0", LicenseShortName: "CC BY-NC 2.0" }) })), null);

// the handler
let calls = [], answers = {};
globalThis.Netlify = { env: { get: () => "" } };
globalThis.fetch = async (u, o) => {
  u = String(u); calls.push(u);
  if (u.includes("/.netlify/identity/user")) return new Response("{}", { status: o.headers.authorization === "Bearer good" ? 200 : 401 });
  assert.ok(u.startsWith("https://commons.wikimedia.org/w/api.php?"), "only Commons is asked: " + u);
  assert.ok(!o.headers.cookie && !o.headers.authorization, "nothing about the user is passed on");
  const q = new URL(u).searchParams, key = q.get("gcmtitle") || q.get("cmtitle") + "|sub";
  const a = answers[key];
  if (a === "down") return new Response("", { status: 429 });
  return Response.json(a || { batchcomplete: true });
};
const req = (qs, tok = "good", method = "GET") => new Request("https://osap.test/api/craft-photo?" + qs, { method, headers: tok ? { cookie: "nf_jwt=" + tok } : {} });
const commons = () => calls.filter((c) => c.startsWith("https://commons"));

// DENY: signed out, bad sign-in, bad identifiers and other methods never reach Commons
assert.equal((await handler(req("imo=9321483", null))).status, 401);
assert.equal((await handler(req("imo=9321483", "bad"))).status, 401);
assert.equal((await handler(req("imo=600000000"))).status, 400);
assert.equal((await handler(req("name=EMMA"))).status, 400);
assert.equal((await handler(req("imo=9321483", "good", "POST"))).status, 405);
assert.equal(commons().length, 0, "nothing was asked of Commons");

// a ship filed under its name category inside "IMO <n>": the first free picture there, with its credit
answers["Category:IMO 9321483"] = { query: { pages: [] } };
answers["Category:IMO 9321483|sub"] = { query: { categorymembers: [{ title: "Category:Emma Mærsk (ship, 2006)" }] } };
answers["Category:Emma Mærsk (ship, 2006)"] = { query: { pages: [page("B.jpg", { meta: M({ License: "cc-by-nc-2.0", LicenseShortName: "CC BY-NC 2.0" }) }), page("C.jpg")] } };
let r = await handler(req("imo=9321483"));
assert.equal(r.status, 200);
let j = await r.json();
assert.equal(j.found, true);
assert.equal(j.category, "Emma Mærsk (ship, 2006)");
assert.equal(j.title, "C.jpg", "the non-commercial file is skipped, the free one taken");
assert.equal(j.author, "Jane Doe");
assert.match(r.headers.get("cache-control"), /private/);
const n = commons().length;
await handler(req("imo=9321483"));
assert.equal(commons().length, n, "the answer is kept: Commons is asked once per craft");

// nothing on Commons: found false (no gap on the page)
r = await handler(req("reg=N123SW"));
j = await r.json();
assert.deepEqual(j, { found: false, basis: "reg", id: "N123SW" });

// Commons refusing (rate limit): an error, not kept, so a later tap asks again
answers["Category:G-EUPT (aircraft)"] = "down";
r = await handler(req("reg=G-EUPT"));
assert.equal(r.status, 502);
assert.equal(r.headers.get("cache-control"), "no-store");
delete answers["Category:G-EUPT (aircraft)"];
const before = commons().length;
r = await handler(req("reg=G-EUPT"));
assert.equal(r.status, 200);
assert.ok(commons().length > before, "asked again after a failure");

// an aircraft type: the kept picture, with its credit, and Commons is never asked; no row: found false; signed out: refused
const asked = commons().length;
assert.equal((await handler(req("type=B748", null))).status, 401);
r = await handler(req("type=b748"));
assert.equal(r.status, 200);
j = await r.json();
assert.equal(j.found, true); assert.equal(j.basis, "type"); assert.equal(j.id, "B748"); assert.match(j.name, /747-8/);
j = await (await handler(req("type=ZZZZ"))).json();
assert.deepEqual(j, { found: false, basis: "type", id: "ZZZZ" });
assert.equal(commons().length, asked, "Commons is not asked about types");
// every kept picture: a free licence, its author, and only Commons' own addresses
assert.ok(Object.keys(CRAFT_TYPES).length >= 190);
for (const [t, x] of Object.entries(CRAFT_TYPES)) {
  assert.match(t, /^[A-Z0-9]{2,4}$/, t);
  assert.ok(x.name && x.author && x.w > 0 && x.h > 0, t + ": name, author and size");
  assert.ok(x.author !== "not named on Commons" || /^(Public domain|CC0)$/.test(x.licence), t + ": a licence that asks for credit needs its author");
  assert.ok(freeLicence(M({ LicenseShortName: x.licence })), t + ": free licence, not " + x.licence);
  assert.ok(/^Public domain$/.test(x.licence) || /^https:\/\/creativecommons\.org\//.test(x.licenceUrl), t + ": licence link");
  assert.match(x.thumb, /^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/[^?]+$/, t);
  assert.match(x.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/, t);
}
console.log("craftpic: all passed");
