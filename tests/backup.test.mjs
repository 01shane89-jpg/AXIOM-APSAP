// The daily private backup (tools/backup.mjs, tools/backup_r2.mjs, tools/backup_restore.mjs, docs/BACKUP.md): off by default; nothing
// readable leaves Netlify; only the timer starts it; every store is decided on; a damaged, short or wrong-key backup is refused; a
// restore goes to an empty test site only, keeps deleted accounts deleted and leaves owner-only stores out.
// Run from the repo root: node tests/backup.test.mjs
import { register } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { KEEP, SKIP, LOCKED_STORES, backupEnv, runPass, passOk, runBackup, concerns, readBackup, sha256 } from "../tools/backup.mjs";
import { signV4, r2 } from "../tools/backup_r2.mjs";
import { restore } from "../tools/backup_restore.mjs";
import { recordKey } from "../tools/account_delete.mjs";
// the functions' packages are stood in for: nothing here talks to Netlify or sends mail
const stub = "data:text/javascript," + encodeURIComponent("export const admin = {}; export const getStore = () => null; export const listStores = () => null; export default {};");
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { return ["@netlify/identity", "@netlify/blobs", "nodemailer"].includes(s) ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : n(s, c); }`));
const { tick } = await import("../netlify/functions/osap-backup.mjs"), { run } = await import("../netlify/functions/osap-backup-run-background.mjs");
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (c || x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const fails_ = async (p, re) => { try { await p; return false; } catch (e) { return re.test(e.message); } };
const S = globalThis.crypto.subtle, b64u = (b) => Buffer.from(b).toString("base64url");
const pair = async () => { const k = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]); return { priv: k.privateKey, pub: b64u(await S.exportKey("spki", k.publicKey)) }; };
const K = await pair(), OTHER = await pair(), NOW = Date.parse("2027-01-10T17:20:30Z");

// every store the code names is kept or left out on purpose
const used = new Set();
for (const d of ["netlify/functions", "netlify/edge-functions", "tools"]) for (const f of readdirSync(d)) if (/\.m?js$/.test(f)) {
  const t = readFileSync(d + "/" + f, "utf8");
  for (const m of t.matchAll(/getStore\(\{\s*name:\s*(?:"([\w-]+)"|(\w+))/g)) { if (m[1]) used.add(m[1]); else for (const q of t.matchAll(/(?:STORE|name)\s*=\s*"([\w-]+)"/g)) used.add(q[1]); }
}
const lost = [...used].filter((n) => !KEEP.includes(n) && !(n in SKIP));
ok(used.size > 18 && !lost.length, "every store the code uses is backed up or left out on purpose (" + used.size + ")", lost);
ok(!KEEP.some((n) => n in SKIP) && LOCKED_STORES.every((n) => KEEP.includes(n)), "no store is on both lists");

// Amazon's own worked example of Signature v4 (S3 API reference, "GET object")
const sig = signV4({ method: "GET", host: "examplebucket.s3.amazonaws.com", path: "/test.txt", headers: { Range: "bytes=0-9" }, id: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1", now: new Date("2013-05-24T00:00:00Z") });
ok(sig.authorization.endsWith("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"), "a request is signed as Amazon's example says", sig.authorization);

// stand-ins: Netlify's stores and accounts, and a bucket that keeps objects as R2 does
const mem = (init = {}) => { const all = new Map(Object.entries(init).map(([n, o]) => [n, new Map(Object.entries(o))]));
  const store = (n) => { if (!all.has(n)) all.set(n, new Map()); const m = all.get(n);
    return { list: async () => ({ blobs: [...m.keys()].map((key) => ({ key })) }), getWithMetadata: async (k) => (m.has(k) ? { data: new Uint8Array(Buffer.from(m.get(k).d)).buffer, metadata: m.get(k).m } : null),
      set: async (k, d, o) => { m.set(k, { d: Buffer.from(d), m: (o && o.metadata) || {} }); } }; };
  return { all, store, names: async () => [...all.keys()] }; };
const people = Array.from({ length: 123 }, (_, i) => ({ id: "user-" + i, email: "person" + i + "@secret.example", appMetadata: { roles: ["mid"] } }));
const identity = { listUsers: async ({ page, perPage }) => people.slice((page - 1) * perPage, page * perPage) };
const objects = new Map(); let hits = 0, broken = 0;
const fetchImpl = async (u, o) => { hits++; const k = decodeURIComponent(new URL(u).pathname).replace("/osap-bak/", "");
  if (broken-- > 0) return new Response("", { status: 503 });
  if (!/^AWS4-HMAC-SHA256 Credential=id\//.test(o.headers.authorization)) return new Response("", { status: 403 });
  if (o.method === "PUT") { if (objects.has(k)) return new Response("", { status: o.headers["if-none-match"] === "*" ? 412 : 200 }); objects.set(k, Buffer.from(o.body)); return new Response(""); }
  return objects.has(k) ? new Response(objects.get(k)) : new Response("", { status: 404 }); };
const bucketFor = (e) => r2({ account: e.account, bucket: e.bucket, id: e.id, secret: e.secret, fetchImpl, wait: async () => {} });
const SET = { OSAP_BACKUP: "on", BACKUP_R2_ACCOUNT: "a".repeat(32), BACKUP_R2_BUCKET: "osap-bak", BACKUP_R2_KEY_ID: "id", BACKUP_R2_SECRET: "s3cret", OSAP_MAIL_USER: "support@test.example", OSAP_MAIL_PASS: "x" };
const get = (k) => SET[k], mails = [], transport = () => ({ sendMail: async (m) => { mails.push(m); } });
const bin = Buffer.from([0, 255, 10, 13, 128, 200]);
const live = mem({ "osap-teams": { "t/1": { d: "TEAM-SECRET", m: { v: 3 } } }, "osap-qa": { "shot/1": { d: bin } , "odd key/ü": { d: "x".repeat(6 << 20) } },
  "osap-darkfleet": { list: { d: "OWNER-ONLY" } }, "ceo-secrets": { tok: { d: "TOKEN-NEVER-COPIED" } }, "osap-deletions": { [await recordKey("user-7")]: { d: "{}" } } });
const go = (over = {}) => run({ get, pub: K.pub, pass: runPass("s3cret", NOW), identity, store: live.store, names: live.names, bucketFor, transport, now: NOW, ...over });

// off, or half set up, or not started by the timer: nothing is read
ok(!backupEnv((k) => (k === "OSAP_BACKUP" ? undefined : SET[k]), K.pub).ok && !backupEnv(get, "").ok && !backupEnv((k) => (k === "BACKUP_R2_SECRET" ? "" : SET[k]), K.pub).ok, "off without the switch, the key or any setting");
const never = { listUsers: async () => { throw new Error("READ"); } };
ok(await go({ identity: never, pass: null }) === "refused" && await go({ identity: never, pass: runPass("wrong", NOW) }) === "refused" && await go({ identity: never, pass: runPass("s3cret", NOW - 301e3) }) === "refused" && await go({ identity: never, pub: "" }) === "refused" && !hits, "a stranger, an old pass or no key: refused before anything is read");
ok(passOk("s3cret", runPass("s3cret", NOW), NOW) && !passOk("", runPass("", NOW), NOW), "a pass needs a secret");

// a run
broken = 2;
const said = await go(), day = "osap/2027-01-10/", done = JSON.parse(objects.get(day + "DONE.json"));
ok(/^saved 128 records/.test(said) && done.counts.identity === 123 && done.counts["osap-qa"] === 2 && done.parts.length >= 2, "every account and record is saved, over two storage errors", { said, c: done.counts });
const raw = [...objects.values()].map((b) => b.toString("latin1")).join("\n");
ok(!/secret\.example|user-7|TEAM-SECRET|OWNER-ONLY|TOKEN-NEVER|t\/1|odd key/.test(raw), "no email, id, record name or content is readable in the bucket");
ok(!("ceo-secrets" in done.counts), "the store of access tokens is never copied");
const size = objects.size; ok(await go() === "already done" && objects.size === size, "a second run the same day changes nothing");
ok(!mails.length, "a normal backup sends no email");

// opening it
const read = async (k) => objects.get(day + k), at = (o = {}) => ({ done, read, priv: K.priv, pub: K.pub, ...o });
const back = {}; await readBackup(at({ each: (r) => { back[r.store + "|" + r.key] = r; } }));
ok(back["osap-qa|shot/1"].data.equals(bin) && back["osap-teams|t/1"].metadata.v === 3 && back["osap-qa|odd key/ü"].data.length === 6 << 20, "bytes, metadata, odd names and a large record come back exactly");
ok(await fails_(readBackup(at({ priv: OTHER.priv, pub: OTHER.pub })), /not sealed for this key/), "another key does not open it");
ok(await fails_(readBackup(at({ read: async (k) => { const b = Buffer.from(await read(k)); b[200] ^= 1; return b; } })), /damaged or was changed/), "a changed file is refused");
ok(await fails_(readBackup(at({ done: { ...done, parts: done.parts.slice(1) } })), /records, not/), "a missing file is refused");

// restoring it
const target = { name: "osap-restore-test-1", url: "http://osap-restore-test-1.netlify.app" };
for (const t of [{ name: "axiom-osap", url: "x" }, { name: "osap-restore-test-1", custom_domain: "osap.axiom-intelligence-systems.com" }, { name: "osap-restore-test-1", domain_aliases: ["axiom-intelligence-systems.com"] }]) {
  const no = mem(); ok(await fails_(restore({ ...at(), target: t, store: no.store }), /^refused/) && !no.all.size, "a live site is never written to (" + (t.custom_domain || t.domain_aliases || t.name) + ")"); }
const full = mem({ "osap-teams": { x: { d: "1" } } });
ok(await fails_(restore({ ...at(), target, store: full.store }), /already holds osap-teams/) && full.all.get("osap-teams").size === 1, "a site that holds something is never written to");
const fresh = mem(), res = await restore({ ...at(), target, store: fresh.store });
ok(res.accounts === 122 && res.deleted === 1, "an account deleted since stays deleted", res);
ok(res.lockedLeft === 1 && !(fresh.all.get("osap-darkfleet") || new Map()).size, "owner-only stores are left out unless asked for");
ok(sha256(fresh.all.get("osap-qa").get("shot/1").d) === sha256(bin), "a restored record is the same bytes");
const bad = mem(); await restore({ ...at({ read: async (k) => (k.endsWith("0002.sealed") ? Buffer.from("x") : read(k)) }), target, store: bad.store }).catch(() => {});
ok(![...bad.all.values()].some((m) => m.size), "a damaged backup restores nothing at all, not half");

// what the owner is told
ok(concerns({ counts: { identity: 60, "osap-qa": 4 }, unknown: ["osap-new"] }, { counts: { identity: 100, "osap-qa": 10, "osap-deletions": 3 } }).length === 4, "fewer accounts, a shrunken store, lost deletion records and an unlisted store are each reported");
ok(!concerns({ counts: { identity: 98, "osap-qa": 9 }, unknown: [] }, { counts: { identity: 100, "osap-qa": 10 } }).length && !concerns(done, null).length, "ordinary change, or a first backup, is not");
ok(await fails_(runBackup({ identity: { listUsers: async () => [] }, store: live.store, bucket: bucketFor({ account: SET.BACKUP_R2_ACCOUNT, bucket: "osap-bak", id: "id", secret: "s3cret" }), pub: K.pub, now: NOW + 864e5 }), /came back empty/) && !objects.has("osap/2027-01-11/DONE.json"), "an empty account list is a failure, never a finished backup");

// the timer
const starts = []; const T = (o = {}) => tick({ get, pub: K.pub, origin: "https://x.test", bucketFor, transport, fetchImpl: async (u, r) => { starts.push([String(u), r]); return new Response("", { status: 202 }); }, now: NOW, ...o });
ok(await T({ get: () => undefined }) === "off" && !starts.length && !mails.length, "off: the timer does nothing");
ok(await T() === "started" && passOk("s3cret", starts[0][1].headers["x-osap-backup-pass"], NOW), "17:20Z starts the run with its pass");
ok(await T({ now: NOW + 36e5 }) === "done" && !mails.length, "18:20Z finds today's backup and says nothing");
ok(await T({ now: NOW + 864e5 + 36e5 }) === "missing, tried again" && mails.length === 1 && starts.length === 2, "18:20Z with none: one email, one more try");
ok(await T({ pub: "" }) === "not set up" && /backup-key\.json/.test(mails[1].text) && !/s3cret/.test(mails[1].text), "turned on but not set up: says what is missing, never a value");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
