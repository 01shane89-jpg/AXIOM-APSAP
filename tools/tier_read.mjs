// Reading a data file that may be sealed for the paid plans' key (tools/seal_tier.mjs), for the jobs and the server, without
// writing it back in plain. The key is OSAP_TIER_KEY (a PKCS#8 key, base64url), given only to the steps that need it.
//   readPaid(file)          the file's text, opened when it is sealed for the tier key; throws SealedError when it cannot be opened
//   openPaid(text)          the same for text already in hand
//   unreadable(dir)         the sealed files under dir this process cannot open: a job that rewrites them must stop, because it would
//                           take the days they hold as missing and commit files without them
// A plain file, or one sealed for another key (the hidden areas' files, the owner's), is returned unchanged.
import fs from "node:fs";
import { createPrivateKey, createPublicKey, createHash, createDecipheriv, diffieHellman, hkdfSync } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { envelope, isSealed } from "./seal_lib.mjs";

const b = (s) => Buffer.from(String(s), "base64url");
const fpOf = (spki) => createHash("sha256").update(spki).digest("base64url").slice(0, 16);
export class SealedError extends Error {}

/** the fingerprint of the public half in tools/tier-key.json, or "" while there is none */
export function tierPrint(file = new URL("./tier-key.json", import.meta.url)) {
  try { const pub = JSON.parse(fs.readFileSync(file, "utf8")).pub; return pub ? fpOf(b(pub)) : ""; } catch (e) { return ""; }
}
/** { priv, fp } from OSAP_TIER_KEY, or null when it is not set or not a key */
export function jobKey(pk = process.env.OSAP_TIER_KEY) {
  if (!String(pk || "").trim()) return null;
  try {
    const priv = createPrivateKey({ key: b(String(pk).trim()), format: "der", type: "pkcs8" });
    return { priv, fp: fpOf(createPublicKey(priv).export({ format: "der", type: "spki" })) };
  } catch (e) { return null; }
}
function gcm(key, iv, data) {
  const d = createDecipheriv("aes-256-gcm", key, iv); d.setAuthTag(data.subarray(data.length - 16));
  return Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
}
export function openPaid(text, { key = jobKey(), want = tierPrint() } = {}) {
  if (!isSealed(text)) return text;
  const env = envelope(text), r = env && key && (env.r || []).find((x) => x.f === key.fp);
  if (!r) {
    if (env && want && (env.r || []).some((x) => x.f === want)) throw new SealedError(key ? "OSAP_TIER_KEY is not the key this file is sealed for" : "OSAP_TIER_KEY is not set");
    return text;
  }
  const e = b(r.e), shared = diffieHellman({ privateKey: key.priv, publicKey: createPublicKey({ key: e, format: "der", type: "spki" }) });
  const kek = Buffer.from(hkdfSync("sha256", shared, e, "osap-seal v1", 32));
  return gunzipSync(gcm(gcm(kek, b(r.iv), b(r.w)), b(env.iv), b(env.c))).toString("utf8");
}
/** where a paid file is read from: the copy a job restored from its sealed branch (tools/paid_branch.mjs restore, OSAP_PAID_DIR), or
 *  the checkout when nothing was restored */
export const paidPath = (rel, dir = process.env.OSAP_PAID_DIR) => (dir && fs.existsSync(`${dir}/${rel}`) ? `${dir}/${rel}` : rel);
export const readPaid = (file, o) => openPaid(fs.readFileSync(file, "utf8"), o);
export function unreadable(dir, o) {
  if (!fs.existsSync(dir)) return [];
  const opt = { key: jobKey(), want: tierPrint(), ...o };
  return fs.readdirSync(dir).filter((f) => /\.js$/.test(f)).filter((f) => { try { readPaid(`${dir}/${f}`, opt); return false; } catch (e) { return true; } });
}
