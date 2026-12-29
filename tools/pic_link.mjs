// The link kept for an outlet's picture, without the store's version id. Outlets on Amazon S3 add "?VersionId=<random text>" to
// their picture addresses; the same picture opens without it. The random text can look like a password: on 29 Dec 2026 one began
// with "nf_", the way a Netlify key does, and Netlify's secret scan refused every build that held it (tests/pic_link.test.mjs).
// A signed address keeps its version id, because the signature covers it. Anything that is not text comes back as it was.
export function cleanPic(u) {
  if (typeof u !== "string" || !/[?&]versionid=/i.test(u) || /[?&](x-amz-signature|signature)=/i.test(u)) return u;
  const [, base, query, hash] = u.match(/^([^?#]*)\??([^#]*)(#.*)?$/) || [];
  if (base === undefined) return u;
  const rest = query.split("&").filter((p) => p && !/^versionid=/i.test(p)).join("&");
  return base + (rest ? "?" + rest : "") + (hash || "");
}
// the same for an item's own img, in place
export function cleanItemPic(i) { if (i && i.img) i.img = cleanPic(i.img); return i; }
