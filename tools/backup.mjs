// The daily private backup of what only Netlify holds: the accounts (Netlify Identity) and the private stores (Netlify Blobs).
// docs/BACKUP.md has the setup, the restore steps and what is not covered. OFF until the owner turns it on.
//
// Everything is sealed for the backup key BEFORE it leaves Netlify (tools/seal_lib.mjs: AES-256-GCM, the key wrapped for a public
// key). Only the public half is here, so neither this code, Netlify, Cloudflare nor GitHub can open a backup; the owner's private half can.
// In the bucket, under osap/<day>/: <run>/0001.sealed ... (the records) and DONE.json, written last. A day with no DONE.json has no
// backup. DONE.json is readable: store names, counts, sizes and hashes of the sealed files, never a key, an id or an email.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { seal, open } from "./seal_lib.mjs";

/* Every store OSAP uses is in exactly one of these lists (tests/backup.test.mjs reads the code for store names), so a new store
   cannot be left out of the backup without someone deciding so. */
export const KEEP = ["osap-admin", "osap-board", "osap-cases", "osap-codes", "osap-darkfleet", "osap-deletions", "osap-entities", "osap-hunt", "osap-owner-passkeys", "osap-planeref",
  "osap-push", "osap-qa", "osap-qa-fixes", "osap-report-requests", "osap-reviews", "osap-team-watches", "osap-teams", "osap-usage", "osap-webpush", "ceo-metrics", "osap-ais-stations"];
export const SKIP = {
  "ceo-secrets": "holds access tokens: made again after a loss, never copied",
  "osap-ask": "daily question counters", "osap-help": "daily question counters",
  "osap-source-count": "counted again every night",
};
/* restored only by hand, and never on a standby: owner-only features (tools/locked.mjs) */
export const LOCKED_STORES = ["osap-darkfleet", "osap-planeref"];
const PART = 4 << 20;
export const sha256 = (b) => createHash("sha256").update(b).digest("hex");
export const dayOf = (now) => new Date(now).toISOString().slice(0, 10);

/** Settings, or { ok: false } with what is missing. All of it is needed; nothing has a fallback. */
export function backupEnv(get, pub) {
  const e = { on: get("OSAP_BACKUP") === "on", account: get("BACKUP_R2_ACCOUNT"), bucket: get("BACKUP_R2_BUCKET"), id: get("BACKUP_R2_KEY_ID"), secret: get("BACKUP_R2_SECRET"), pub };
  const missing = [["BACKUP_R2_ACCOUNT", e.account], ["BACKUP_R2_BUCKET", e.bucket], ["BACKUP_R2_KEY_ID", e.id], ["BACKUP_R2_SECRET", e.secret], ["tools/backup-key.json", pub]].filter((x) => !x[1]).map((x) => x[0]);
  return { ...e, missing, ok: e.on && !missing.length };
}
/* the timer starts the long run with a pass only this site can make, good for five minutes; anyone else is refused */
const passFor = (secret, t) => createHmac("sha256", secret).update("osap-backup-run:" + t).digest("hex");
export const runPass = (secret, now = Date.now()) => now + "." + passFor(secret, now);
export function passOk(secret, pass, now = Date.now()) {
  const m = /^(\d{13})\.([0-9a-f]{64})$/.exec(String(pass || ""));
  if (!secret || !m || Math.abs(now - Number(m[1])) > 300e3) return false;
  return timingSafeEqual(Buffer.from(m[2]), Buffer.from(passFor(secret, m[1])));
}

/** Every record, one at a time: { s: store, k: key, m: metadata, b: base64 }. Accounts come first, as store "identity". */
async function* records({ identity, store, count }) {
  for (let page = 1; ; page++) {
    const b = await identity.listUsers({ page, perPage: 100 });
    for (const u of b) yield { s: "identity", k: u.id, m: {}, d: Buffer.from(JSON.stringify(u)) };
    if (b.length < 100) break;
    if (page >= 1000) throw new Error("the account list did not end");
  }
  for (const name of KEEP) {
    count(name);
    const st = store(name), { blobs } = await st.list();
    for (const { key } of blobs) {
      const x = await st.getWithMetadata(key, { type: "arrayBuffer" });
      if (x) yield { s: name, k: key, m: x.metadata || {}, d: Buffer.from(x.data) }; // null: deleted since the list was read
    }
  }
}

/** One backup. Everything it touches is passed in. Returns DONE.json's content, or { already: true } when today has one. */
export async function runBackup({ identity, store, names, bucket, pub, now = Date.now(), run = globalThis.crypto.randomUUID().slice(0, 8) }) {
  if (!pub) throw new Error("no backup key");
  const day = dayOf(now), base = "osap/" + day + "/", counts = { identity: 0 }, parts = [];
  if (await bucket.get(base + "DONE.json")) return { already: true, day };
  let lines = [], size = 0;
  const flush = async () => {
    if (!lines.length) return;
    const body = Buffer.from(await seal(lines.join("\n"), [pub])), key = run + "/" + String(parts.length + 1).padStart(4, "0") + ".sealed";
    if (!(await bucket.put(base + key, body))) throw new Error("a backup file of that name is already there");
    parts.push({ key, bytes: body.length, sha256: sha256(body), records: lines.length }); lines = []; size = 0;
  };
  for await (const r of records({ identity, store, count: (n) => { counts[n] = 0; } })) {
    const line = JSON.stringify({ s: r.s, k: r.k, m: r.m, h: sha256(r.d), b: r.d.toString("base64") });
    if (size && size + line.length > PART) await flush();
    lines.push(line); size += line.length; counts[r.s]++;
  }
  await flush();
  if (!counts.identity) throw new Error("the account list came back empty");
  const unknown = names ? (await names()).filter((n) => !KEEP.includes(n) && !(n in SKIP)).sort() : [];
  const done = { schema: "osap-backup/1", day, at: new Date(now).toISOString(), run, counts, parts, unknown };
  if (!(await bucket.put(base + "DONE.json", JSON.stringify(done), "application/json"))) return { already: true, day };
  return done;
}

/* What the read-only standby (standby/worker.mjs) may know of an account: what a sign-in and a plan check need and nothing else. The
   owner is an ordinary Full account there, and staff, QA and named access to owner-only features are left behind. */
export function standbyAccount(u, owner) {
  const m = u.appMetadata || u.app_metadata || {}, keep = {};
  for (const k of ["osap_seat", "osap_comp", "osap_beta", "osap_trial", "osap_terms"]) if (m[k]) keep[k] = m[k];
  return { id: u.id, email: String(u.email || "").trim().toLowerCase(), confirmed_at: u.confirmedAt || u.confirmed_at || null,
    app_metadata: { ...keep, roles: owner ? ["full"] : [].concat(m.roles || []).filter((r) => r === "mid" || r === "full") }, paid: !!(m.osap_plan && m.osap_plan.subscription) };
}
/** The standby's own small list, sealed for the standby's key (not the backup key) into its own bucket. Returns how many accounts. */
export async function saveStandbyList({ identity, bucket, pub, isOwner, now = Date.now() }) {
  const out = [];
  for (let page = 1; page <= 1000; page++) { const b = await identity.listUsers({ page, perPage: 100 }); out.push(...b.map((u) => standbyAccount(u, isOwner(u)))); if (b.length < 100) break; }
  if (!out.length) throw new Error("the account list came back empty");
  await bucket.put("accounts/" + dayOf(now) + ".sealed", Buffer.from(await seal(JSON.stringify({ schema: "osap-standby/1", at: new Date(now).toISOString(), accounts: out }), [pub])));
  return out.length;
}

/** The newest finished backup before a day (up to a week back), or null. */
export async function lastBefore(bucket, now, back = 7) {
  for (let i = 1; i <= back; i++) { const t = await bucket.get("osap/" + dayOf(now - i * 864e5) + "/DONE.json"); if (t) return JSON.parse(t); }
  return null;
}
/** What looks wrong with a finished backup next to the one before it: plain sentences, empty when nothing does. */
export function concerns(done, prev) {
  const out = done.unknown.map((n) => "The store " + n + " is not in the backup's lists, so it was not copied.");
  for (const [n, was] of Object.entries((prev && prev.counts) || {})) {
    const is = done.counts[n] || 0;
    if (n === "osap-deletions" ? is < was : n === "identity" ? is < was * 0.7 : was >= 10 && is < was / 2) out.push((n === "identity" ? "Accounts" : n) + " went from " + was + " to " + is + ".");
  }
  return out;
}

/** Check a downloaded backup and hand over its records. read(key) gives a file's bytes. Throws on the first thing that does not match. */
export async function readBackup({ done, read, priv, pub, each }) {
  if (!done || done.schema !== "osap-backup/1") throw new Error("not an OSAP backup");
  const counts = Object.fromEntries(Object.keys(done.counts).map((k) => [k, 0]));
  for (const p of done.parts) {
    const body = await read(p.key);
    if (sha256(body) !== p.sha256) throw new Error(p.key + " is damaged or was changed");
    const lines = Buffer.from(await open(Buffer.from(body).toString("utf8"), priv, pub)).toString("utf8").split("\n");
    if (lines.length !== p.records) throw new Error(p.key + " holds " + lines.length + " records, not " + p.records);
    for (const l of lines) {
      const r = JSON.parse(l), data = Buffer.from(r.b, "base64");
      if (sha256(data) !== r.h) throw new Error("a record in " + p.key + " does not match its hash");
      counts[r.s] = (counts[r.s] || 0) + 1;
      if (each) await each({ store: r.s, key: r.k, metadata: r.m, data });
    }
  }
  for (const k in done.counts) if (counts[k] !== done.counts[k]) throw new Error(k + " holds " + counts[k] + " records, not " + done.counts[k]);
  return counts;
}
