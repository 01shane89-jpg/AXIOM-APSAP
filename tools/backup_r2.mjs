// The one place a backup is written: a private Cloudflare R2 bucket (docs/BACKUP.md). Only what tools/backup.mjs has already sealed
// comes here. Plain S3 requests signed with AWS Signature v4, so no new package. put() never replaces an object that exists
// (If-None-Match: *); the bucket's own lock stops anyone deleting or replacing one for 30 days.
import { createHash, createHmac } from "node:crypto";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const mac = (k, s) => createHmac("sha256", k).update(s).digest();
const uri = (p) => p.split("/").map((x) => encodeURIComponent(x).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())).join("/");

/** The signed headers of one request with no query string. */
export function signV4({ method, host, path, headers = {}, body = "", id, secret, region = "auto", service = "s3", now = new Date() }) {
  const t = now.toISOString().replace(/[-:]|\.\d{3}/g, ""), day = t.slice(0, 8), hash = sha(body);
  const all = { host, "x-amz-content-sha256": hash, "x-amz-date": t };
  for (const k in headers) all[k.toLowerCase()] = String(headers[k]).trim();
  const names = Object.keys(all).sort(), signed = names.join(";");
  const canon = [method, path, "", ...names.map((n) => n + ":" + all[n]), "", signed, hash].join("\n");
  const scope = [day, region, service, "aws4_request"].join("/");
  const key = [region, service, "aws4_request"].reduce(mac, mac("AWS4" + secret, day));
  const sig = createHmac("sha256", key).update(["AWS4-HMAC-SHA256", t, scope, sha(canon)].join("\n")).digest("hex");
  const { host: _, ...out } = all;
  return { ...out, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${signed}, Signature=${sig}` };
}

export function r2({ account, bucket, id, secret, fetchImpl = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!/^[0-9a-f]{32}$/.test(account || "") || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket || "") || !id || !secret) throw new Error("backup storage is not set up");
  const host = account + ".r2.cloudflarestorage.com";
  async function ask(method, key, body = "", headers = {}) {
    const path = uri("/" + bucket + "/" + key);
    for (let i = 0; ; i++) {
      let r = null;
      try { r = await fetchImpl("https://" + host + path, { method, headers: signV4({ method, host, path, headers, body, id, secret }), body: method === "PUT" ? body : undefined, signal: AbortSignal.timeout(60e3) }); }
      catch (e) { if (i >= 2) throw new Error("backup storage did not answer"); }
      if (r && r.status < 500 && r.status !== 429) return r;
      if (i >= 2) throw new Error("backup storage answered " + r.status);
      await wait(1000 * 2 ** i);
    }
  }
  return {
    /** true when written, false when an object of that name was already there (it is left as it is) */
    async put(key, body, type = "application/octet-stream") {
      const r = await ask("PUT", key, body, { "content-type": type, "if-none-match": "*" });
      if (r.status === 412) return false;
      if (!r.ok) throw new Error("backup storage refused the write (" + r.status + ")");
      return true;
    },
    /** the text, or null when there is no such object */
    async get(key) {
      const r = await ask("GET", key);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("backup storage refused the read (" + r.status + ")");
      return r.text();
    },
  };
}
