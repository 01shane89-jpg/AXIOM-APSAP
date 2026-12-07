// An in-memory stand-in for a Netlify Blobs store (the parts tools/codes.mjs and tools/reviews.mjs use), for tests only.
export function memoryStore() {
  const m = new Map(); let n = 0;
  return {
    m,
    async list(o = {}) { return { blobs: [...m.keys()].filter((k) => !o.prefix || k.startsWith(o.prefix)).map((key) => ({ key })) }; },
    async get(k) { const v = m.get(k); return v ? JSON.parse(v.body) : null; },
    async getWithMetadata(k, o = {}) {
      const v = m.get(k); if (!v) return null;
      if (v.raw) return { data: o.type === "arrayBuffer" ? v.raw.buffer.slice(v.raw.byteOffset, v.raw.byteOffset + v.raw.length) : v.raw, etag: v.etag, metadata: v.metadata || {} };
      return { data: JSON.parse(v.body), etag: v.etag, metadata: {} };
    },
    /* binary blobs (the QA screenshots, netlify/functions/osap-qa.mjs) */
    async set(k, val, o = {}) { m.set(k, { raw: Buffer.from(val), metadata: o.metadata || {}, etag: "e" + ++n }); return { modified: true, etag: "e" + n }; },
    async delete(k) { m.delete(k); },
    async setJSON(k, val, o = {}) {
      const cur = m.get(k);
      if (o.onlyIfNew && cur) return { modified: false };
      if (o.onlyIfMatch && (!cur || cur.etag !== o.onlyIfMatch)) return { modified: false };
      m.set(k, { body: JSON.stringify(val), etag: "e" + ++n }); return { modified: true, etag: "e" + n };
    },
  };
}
