// The start-up scripts joined at build time (tools/pack_scripts.mjs): same order, one failure never stops the next, owner-only
// and oddly written scripts stay on their own, and the built site's page and offline list name files that are there.
// Run from the repo root: node tests/pack_scripts.test.mjs
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import vm from "node:vm";
import { pack, why } from "../tools/pack_scripts.mjs";
import { lockedAsset, LOCKED_ASSETS } from "../tools/locked.mjs";
let fails = 0;
const ok = (c, m, x) => { console.log((c ? "PASS " : "FAIL ") + m + (x === undefined ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const T = (n) => `<script src="assets/${n}.js"></script>`;

{ // a small page
  const src = { a: "ran.push('a')", b: "ran.push('b'); throw new Error('b broke')", c: "// ends in a note\nran.push('c') // here", d: "ran.push('d')", e: "ran.push('e')", lex: "const shared = 1; ran.push('lex')" };
  const html = `<p>x</p>${T("a")}\n<!-- a note with ${T("zz")} in it -->\n${T("b")}\n<script>window.OSAP_LATER("assets/later.js");</script>\n${T("c")}\n<script>ran.push('inline ${T("zz").replace("</", "<\\/")}')</script>\n${T("d")}${T("lex")}${T("e")}<b>end</b>`;
  const r = pack(html, (f) => src[f.slice(7, -3)]);
  const ran = [], late = [], errs = [], ctx = vm.createContext({ ran, setTimeout: (f) => { try { f(); } catch (e) { errs.push(e.message); } } });
  ctx.window = ctx; ctx.OSAP_LATER = (s) => { late.push(s); ran.push("later"); };
  const files = Object.fromEntries(r.packs.map((p) => [p.name, p.body]));
  for (const [, s, body] of r.html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) vm.runInContext(s ? files[s] || src[s.slice(7, -3)] : body, ctx);
  ok(ran.map((x) => x.split(" ")[0]).join() === "a,b,later,c,inline,d,lex,e", "every script runs, in the page's order, past one that fails", ran);
  ok(errs.join() === "b broke", "the failure is still reported", errs);
  ok(late.join() === "assets/later.js", "a start-later line keeps its place");
  ok(r.skipped["assets/lex.js"] && !r.inPack.has("assets/lex.js"), "a script that shares names at its top level stays on its own");
  ok(r.html.startsWith("<p>x</p>") && r.html.endsWith("<b>end</b>"), "the rest of the page is unchanged");
}
ok(LOCKED_ASSETS.length > 10 && LOCKED_ASSETS.every((f) => why(f, "") === "owner only"), "an owner-only file is never joined");
{ // adding one script changes few joined files
  const html = readFileSync("index.html", "utf8"), read = (f) => readFileSync(f, "utf8"), one = pack(html, read), had = new Set(one.packs.map((p) => p.name));
  const two = pack(html, (f) => read(f) + (f === "assets/osap-news.js" ? "\n;" : ""));
  ok(two.packs.filter((p) => !had.has(p.name)).length === 1, "a change to one script changes one joined file");
}
{ // the built site
  const dir = mkdtempSync(join(tmpdir(), "osap-pack-")), site = (f) => join(dir, "_site", f);
  execFileSync(process.execPath, [resolve("tools/netlify_build.mjs")], { cwd: dir, env: { ...process.env, OSAP_COMMERCIAL: "true", OSAP_PACK: "" }, stdio: "ignore" });
  const html = readFileSync(site("index.html"), "utf8"), sw = readFileSync(site("sw.js"), "utf8");
  const tags = [...html.matchAll(/^<script src="(assets\/[^"]+)"><\/script>/gm)].map((m) => m[1]), packs = [...html.matchAll(/"(assets\/pack-[0-9a-f]{16}\.js)"/g)].map((m) => m[1]);
  ok(packs.length > 10 && tags.length < 60, "the built page asks for few script files", { packs: packs.length, tags: tags.length });
  ok(packs.every((f) => existsSync(site(f))), "every joined file is there");
  const text = packs.map((f) => readFileSync(site(f), "utf8")).join("\n"), inside = [...text.matchAll(/^\/\* (assets\/\S+) \*\/$/gm)].map((m) => m[1]);
  ok(inside.length > 150 && !inside.some((f) => lockedAsset(f)), "no owner-only file in any of them", inside.length);
  const list = JSON.parse(sw.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]), set = new Set(list);
  ok(list.length === set.size && packs.every((f) => set.has(f)), "the offline list has every joined file once");
  const src = JSON.parse(readFileSync("sw.js", "utf8").match(/const PRECACHE = (\[[\s\S]*?\]);/)[1]);
  const gone = src.filter((f) => !set.has(f) && !inside.includes(f) && f !== "assets/osap-seatransit.js");
  ok(gone.length === 0, "nothing left the offline list but files now inside a joined one", gone);
  ok(/window\.OSAP_SOLD = true/.test(text), "the site's own settings are in the joined copy");
  ok(list.filter((f) => f.startsWith("assets/") && !existsSync(site(f))).length === 0, "every listed app file exists");
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? fails + " FAILED" : "ALL PASS");
process.exit(fails ? 1 : 0);
