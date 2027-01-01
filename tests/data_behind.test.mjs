// The data gate (netlify/edge-functions/osap-data.js) while the publish to GitHub Pages is behind: data comes from main, with the
// same locks, and from Pages again once it keeps up. Run from the repo root: node tests/data_behind.test.mjs
// No network: GitHub and Identity are stand-ins. Negative cases: signed out, Free asking for Full, an owner-only file, main down.
import { b64u, seal } from "../tools/seal_lib.mjs";

let fails = 0;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const { subtle } = globalThis.crypto;
const kp = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const PUB = b64u(await subtle.exportKey("spki", kp.publicKey)), PRIV = b64u(await subtle.exportKey("pkcs8", kp.privateKey));
const env = { OSAP_TIER_KEY: PRIV, OSAP_EARLY_ACCESS: "off", OSAP_OWNERS: "" };
globalThis.Netlify = { env: { get: (k) => env[k] } };

const PAGES = "https://01shane89-jpg.github.io/AXIOM-APSAP/", MAIN = "https://raw.githubusercontent.com/01shane89-jpg/AXIOM-APSAP/main/";
const SEALED = await seal("window.POWER='main';", [PUB], "data/infra/th/power.js");
let mainAt, pagesAt, mainDown, pagesDown, asked;
const iso = (min) => new Date(Date.now() - min * 60000).toISOString();
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const h = new Headers(o.headers || {});
  if (u.includes("/.netlify/identity/user")) {
    const t = (h.get("authorization") || "").replace("Bearer ", "");
    return t === "free" || t === "full" ? Response.json({ email: t + "@x", confirmed_at: "x", app_metadata: { roles: t === "full" ? ["full"] : [] } }) : new Response("{}", { status: 401 });
  }
  asked.push(u);
  const main = u.startsWith(MAIN), rel = u.slice((main ? MAIN : PAGES).length);
  if (!main && !u.startsWith(PAGES)) return new Response("", { status: 404 });
  if (main ? mainDown : pagesDown) { if (mainDown === "refuses" && main) return new Response("", { status: 429 }); throw new Error("no network"); }
  if (rel === "data/live/health.json") return Response.json({ asof: main ? mainAt : pagesAt });
  if (h.get("if-none-match") === '"m1"') return new Response(null, { status: 304, headers: { etag: '"m1"' } });
  if (rel === "data/infra/th/power.js") return new Response(SEALED);
  return new Response(main ? "window.NEWS='main';" : "window.NEWS='pages';", { headers: { "content-type": "text/plain", etag: main ? '"m1"' : '"p1"' } });
};
const G = await import("../netlify/edge-functions/osap-data.js");
const set = (m, p, md, pd) => { mainAt = iso(m); pagesAt = iso(p); mainDown = md; pagesDown = pd; asked = []; G._resetBehind(); };
const ask = (rel, who, headers = {}) => G.default(new Request("https://osap.test/" + rel, { headers: { ...(who ? { cookie: "nf_jwt=" + who } : {}), ...headers } }), {});
const NEWS = "data/live/news.js";

set(5, 150);
let r = await ask(NEWS, "free");
ok(r && r.status === 200 && (await r.text()) === "window.NEWS='main';" && /javascript/.test(r.headers.get("content-type")), "Pages 145 min behind: a free file comes from main, as a script");
r = await ask("data/live/health.json", "free");
ok(r && (await r.json()).asof === mainAt, "and the health file too, so the Data badge tells the true age");
r = await ask(NEWS, "free", { "if-none-match": '"m1"' });
ok(r && r.status === 304 && r.headers.get("etag") === '"m1"', "a file the device already has is not sent again");
ok((await ask(NEWS, "free", { range: "bytes=0-9" })) === undefined, "a part of a file still comes from Pages");
ok((await ask("source/x.json", "free"))?.status !== 200, "source/ files are not taken from main");
r = await ask("data/infra/th/power.js", "full", { "if-none-match": '"m1"' });
ok(r.status === 200 && (await r.text()) === "window.POWER='main';", "a sealed Full file is read from main and opened");
asked = []; await Promise.all(Array.from({ length: 20 }, () => ask(NEWS, "free")));
ok(!asked.some((u) => u.endsWith("health.json")), "the two ages are kept, not asked for again with every file");

asked = [];
ok((await ask(NEWS)).status === 401 && (await ask("data/infra/th/power.js", "free")).status === 402, "signed out gets 401 and Free gets 402 for a Full file, as before");
ok((await ask("data/cnpresence/ae.json", "full")).status === 404, "an owner-only file is still 404 for a Full account");
ok(!asked.length, "and nothing is fetched for any of them");

set(5, 12);
ok((await ask(NEWS, "free")) === undefined, "Pages 7 min behind: Pages, as on any normal day");
set(150, 150);
ok((await ask(NEWS, "free")) === undefined, "both old (collection itself stopped): Pages, and the badge goes red");
set(5, 150, true);
ok((await ask(NEWS, "free")) === undefined, "main out of reach: Pages");
set(5, 150); await ask(NEWS, "free"); mainDown = "refuses";
ok((await ask(NEWS, "free")) === undefined, "main refuses one file (429): that file from Pages");
set(5, 5, false, true);
r = await ask(NEWS, "free");
ok(r && (await r.text()) === "window.NEWS='main';", "Pages out of reach while main answers: main");
console.log(fails ? fails + " failed" : "data_behind: ok"); process.exit(fails ? 1 : 0);
