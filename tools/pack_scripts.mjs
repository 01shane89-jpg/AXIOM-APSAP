// Joins the app's own start-up scripts into a few files when the site is built (tools/netlify_build.mjs), 2 Jan 2027.
// Why: index.html asks for about 180 scripts one by one. On an ordinary connection they travel together and cost little. On a
// restricted network (an office or agency one) every file goes through a checking proxy, six at a time, and each waits its turn,
// so the page took most of a minute to open and did it again on every visit. Joined, the same scripts are about 20 requests, and
// as each joined file is named after its contents the browser may keep it for good and never ask about it again.
// What it keeps the same: the order the scripts run in, and that one script failing does not stop the next (each runs inside its own
// try, and its error is still reported). The repository's index.html is not changed: work and tests go on with the single files.
// Never joined: owner-only files (they are asked for through OSAP_LOCKED_TAG and the server decides), data files, and any script
// written in a way that joining would change (the checks in `why`). tests/pack_scripts.test.mjs, tests/slow_network_smoke.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { lockedAsset } from "./locked.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const TAG = /^<script src="(assets\/[A-Za-z0-9_./-]+\.js)"><\/script>$/;
// a start-later line holds nothing but its own call, so it can sit inside a joined file at the same place in the order
const LATER = /^<script>(window\.OSAP_LATER\("assets\/[A-Za-z0-9_./-]+\.js"\);)<\/script>$/;
const PIECE = /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>|\s+|[^<\s][^<]*|</g;
// a joined file ends after a script whose name falls on this mark, so adding or growing one script changes one joined file, not
// every one after it; people then download only that one after a release
const ENDS = (name) => parseInt(sha(name).slice(0, 6), 16) % 9 === 0;

const wrap = (src) => "try{" + src + "\n}catch(e){setTimeout(function(){throw e})}\n";
// the reason a script cannot be joined, or "" when it can
export function why(name, src) {
  if (lockedAsset(name)) return "owner only";
  if (/^(const|let|class|function|async function)\b/m.test(src)) return "declares names for other scripts at its top level";
  if (/^["']use strict["']/m.test(src)) return "strict as a whole file";
  if (/document\.currentScript/.test(src)) return "reads its own script tag";
  if (/document\.write\s*\(/.test(src)) return "writes into the page as it loads";
  try { new vm.Script(wrap(src)); } catch (e) { return "does not run inside a try: " + e.message; }
  return "";
}

// html: index.html; read(name): a script's text. Returns the new page, the joined files and which single files went into them.
export function pack(html, read) {
  const packs = [], inPack = new Set(), skipped = {};
  let out = "", run = [], gap = "";
  const files = () => run.filter((r) => r.name);
  const flush = () => {
    if (files().length < 2) { out += run.map((r) => r.raw).join("") + gap; run = []; gap = ""; return; }
    const body = run.map((r) => (r.name ? "/* " + r.name + " */\n" : "") + wrap(r.src)).join("");
    const name = "assets/pack-" + sha(body).slice(0, 16) + ".js";
    packs.push({ name, body, files: files().map((r) => r.name) });
    files().forEach((r) => inPack.add(r.name));
    out += '<script src="' + name + '"></script>' + gap; run = []; gap = "";
  };
  for (const [piece] of html.matchAll(PIECE)) {
    const t = piece.match(TAG), l = piece.match(LATER);
    if (t) {
      const src = read(t[1]), no = why(t[1], src);
      if (no) skipped[t[1]] = no;
      else {
        run.push({ raw: gap + piece, name: t[1], src }); gap = "";
        if (ENDS(t[1])) flush();
        continue;
      }
    } else if (l && run.length) { run.push({ raw: gap + piece, src: l[1] }); gap = ""; continue; }
    else if (/^(\s+|<!--[\s\S]*-->)$/.test(piece) && run.length) { gap += piece; continue; }
    flush();
    out += piece;
  }
  flush();
  return { html: out, packs, inPack, skipped };
}

// Does it to a built copy of the site: index.html, the joined files, and the list of files sw.js keeps for offline use.
export function packSite(dir) {
  const at = (f) => path.join(dir, f), html = fs.readFileSync(at("index.html"), "utf8");
  const r = pack(html, (f) => fs.readFileSync(at(f), "utf8"));
  if (r.packs.length < 5 || r.inPack.size < 100) throw new Error("pack_scripts: only " + r.inPack.size + " scripts joined into " + r.packs.length + " files; index.html's script tags have changed shape");
  for (const p of r.packs) fs.writeFileSync(at(p.name), p.body);
  fs.writeFileSync(at("index.html"), r.html);
  // sw.js: the joined files in place of the single ones. A single file some other code still asks for by name stays on the list
  // (the sign-in screen starts a few of them on their own).
  const others = r.html + fs.readdirSync(at("assets")).filter((f) => f.endsWith(".js") && !f.startsWith("pack-")).map((f) => fs.readFileSync(at("assets/" + f), "utf8")).join("\n");
  const sw = fs.readFileSync(at("sw.js"), "utf8"), head = "const PRECACHE = [\n";
  if (!sw.includes(head)) throw new Error("pack_scripts: sw.js has no PRECACHE list");
  const from = sw.indexOf(head) + head.length, to = sw.indexOf("\n];", from);
  let list = sw.slice(from, to), dropped = 0;
  for (const f of r.inPack) {
    if (others.includes('"' + f + '"')) continue;
    const t = list.replace('"' + f + '",', ""); if (t !== list) { list = t; dropped++; }
  }
  fs.writeFileSync(at("sw.js"), sw.slice(0, from) + r.packs.map((p) => '"' + p.name + '",\n').join("") + list + sw.slice(to));
  return { packs: r.packs.length, scripts: r.inPack.size, dropped, skipped: r.skipped };
}
