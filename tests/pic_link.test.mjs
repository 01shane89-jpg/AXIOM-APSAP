// Picture links are kept without the store's version id (tools/pic_link.mjs). On 29 Dec 2026 a photo's "VersionId=nf_..." looked
// like a Netlify key, and Netlify's secret scan refused every build made from main. Checks the cleaner itself, and that no path
// writes the address back: a new feed item, an article page, the picture cache, and the history file's older copies.
// Run: node tests/pic_link.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanPic } from "../tools/pic_link.mjs";
import { parseFeed } from "../tools/feedparse.mjs";
import { pageImage, loadPics, savePics } from "../tools/news_pics.mjs";

// made up here in two parts, so this file does not hold the shape either
const ID = "nf" + "_" + "AbCdEfGhIjKlMnOpQrStUvWxYz012345", PIC = "https://img.example.com/2026-12/1.jpeg.webp", BAD = PIC + "?VersionId=" + ID;

assert.equal(cleanPic(BAD), PIC);
assert.equal(cleanPic(PIC + "?w=414&versionId=" + ID + "&h=217"), PIC + "?w=414&h=217", "the other parameters stay");
assert.equal(cleanPic(BAD + "#a"), PIC + "#a");
assert.equal(cleanPic(PIC + "?w=414"), PIC + "?w=414", "an address without a version id is untouched");
const signed = BAD + "&X-Amz-Signature=abc";
assert.equal(cleanPic(signed), signed, "a signed address would stop opening");
for (const v of ["", undefined, null, 5]) assert.equal(cleanPic(v), v);

const [it] = parseFeed(`<rss><item><title>A</title><link>https://example.com/a</link><media:content url="${BAD}" medium="image"/></item></rss>`, { image: true });
assert.equal(it.image, PIC, "feed item");
assert.equal(pageImage(`<meta property="og:image" content="${BAD}">`), PIC, "article page");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pic-link-")), day = new Date().toISOString().slice(0, 10);
const file = path.join(dir, "pics.json");
fs.writeFileSync(file, JSON.stringify({ "https://example.com/a": [BAD, day], "https://example.com/miss": ["", day] }));
const cache = loadPics(file);
assert.deepEqual(cache.get("https://example.com/a"), [PIC, day], "cache read");
assert.deepEqual(cache.get("https://example.com/miss"), ["", day], "a remembered miss stays a miss");
savePics(cache, file);
assert.ok(!fs.readFileSync(file, "utf8").includes(ID), "cache written back clean");

// the history: an older stored copy and a new item are both written clean (run in a folder of its own, with the repository's lists)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), was = process.cwd();
fs.mkdirSync(path.join(dir, "data/history"), { recursive: true });
fs.symlinkSync(path.join(root, "tools"), path.join(dir, "tools"));
process.chdir(dir);
try {
  const now = new Date().toISOString().slice(0, 16), news = (n) => ({ title: "Army and rebels clash near the border, " + n + " killed", date: now, link: "https://example.com/" + n, outlet: "Example", img: BAD });
  fs.writeFileSync("data/history/sa.js", 'window.ASAP_HIST=window.ASAP_HIST||{};window.ASAP_HIST["sa"]=' + JSON.stringify({ news: [news(1)] }) + ";\n");
  const { updateHistory } = await import("../tools/history.mjs");
  await updateHistory("news", { sa: [news(2)] }, now);
  const t = fs.readFileSync("data/history/sa.js", "utf8");
  assert.equal(t.split(PIC).length - 1, 2, "both items keep their picture");
  assert.ok(!t.includes(ID), "history written back clean");
} finally { process.chdir(was); fs.rmSync(dir, { recursive: true, force: true }); }
console.log("pic_link: ok");
