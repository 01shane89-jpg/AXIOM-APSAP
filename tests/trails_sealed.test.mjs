// The jobs that read the claim trails (data/live/threads) and the claim ledgers (data/live/ledger), once those are sealed for the
// paid plans' key (tools/seal_tier.mjs): with the key each job makes the same files as from plain ones; without it, or with the
// wrong key, it stops and changes nothing, so no ledger or proposal is lost. Everything runs in a throwaway copy with a key pair
// made here; the real tools/tier-key.json is not touched. No network. Run from the repo root: node tests/trails_sealed.test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { b64u, isSealed, seal } from "../tools/seal_lib.mjs";

const { subtle } = globalThis.crypto, ROOT = process.cwd(), H = 36e5;
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
async function pair() {
  const k = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { pub: b64u(await subtle.exportKey("spki", k.publicKey)), pk: b64u(await subtle.exportKey("pkcs8", k.privateKey)) };
}
const A = await pair(), B = await pair();
const T = fs.mkdtempSync(path.join(os.tmpdir(), "trails-sealed-")), live = path.join(T, "data/live");
fs.cpSync(path.join(ROOT, "tools"), path.join(T, "tools"), { recursive: true });
fs.writeFileSync(path.join(T, "tools/tier-key.json"), JSON.stringify({ pub: A.pub }));
for (const d of ["threads", "news-index", "x", "conflicts", "stories", "ledger"]) fs.mkdirSync(path.join(live, d), { recursive: true });
for (const [from, to, skip] of [[ROOT, T, /^(data|tools|\.git|node_modules)$/], [path.join(ROOT, "data"), path.join(T, "data"), /^live$/]])
  for (const n of fs.readdirSync(from)) if (!skip.test(n)) fs.symlinkSync(path.join(from, n), path.join(to, n));

// one planted story (the claim watch's own planted case) as a claim trail, and its reports in the headline index
const fx = JSON.parse(fs.readFileSync("tools/claim_proof_case.json", "utf8"));
const last = Math.max(...fx.start.map((r) => r.h)), base = Math.floor((Date.now() - (last + 2) * H) / 6e4) * 6e4, END = new Date().toISOString().slice(0, 16) + "Z";
const at = (h) => new Date(base + h * H).toISOString().slice(0, 16), reps = fx.start.map((r, i) => ({ ...r, link: `https://planted.osap.invalid/${i}` }));
const thread = { id: "planted0claim", t: reps[0].title, u: reps[0].link, d0: at(reps[0].h), d: at(last), n: reps.length, w: fx.words, fig: [["missing", "missing", []]],
  rows: reps.map((r) => [r.outlet, "other", "dom", fx.cc, at(r.h), r.link, r.title, 0, 0]) };
const TH = path.join(live, "threads", fx.cc + ".js"), LG = path.join(live, "ledger", fx.cc + ".js");
const plainThreads = "window.OSAP_THREADS=" + JSON.stringify({ threads: [thread] }) + ";\n";
const days = {}; for (const r of reps) (days[at(r.h).slice(0, 10)] ||= []).push([fx.cc, at(r.h), r.title, "", r.outlet, r.link, "", "", "", ""]);
for (const [d, l] of Object.entries(days)) fs.writeFileSync(path.join(live, "news-index", d + ".js"), `window.OSAP_NEWSIX_DAY=window.OSAP_NEWSIX_DAY||{};window.OSAP_NEWSIX_DAY["${d}"]=` + JSON.stringify(l) + ";\n");
fs.writeFileSync(path.join(live, "x/feeds.js"), "window.OSAP_XFEEDS=" + JSON.stringify({ feeds: {}, globals: {} }) + ";\n");

const env = (pk, more) => ({ ...process.env, OSAP_TIER_KEY: pk || "", LEDGER_END: END, FIGMOVE_END: END, XLANG_END: END, VOYAGE_API_KEY: "", GITHUB_TOKEN: "", GITHUB_REPOSITORY: "", ...more });
const run = (tool, pk, more) => { const r = spawnSync("node", ["tools/" + tool + ".mjs"], { cwd: T, encoding: "utf8", env: env(pk, more) }); return { code: r.status, out: r.stdout + r.stderr }; };
// every file under data/live, with run times taken out (each job stamps its own minute)
const snap = () => { const o = {}; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else o[path.relative(live, p)] = fs.readFileSync(p, "utf8").replace(/"asof":\s*"[^"]*"/g, ""); } })(live); return JSON.stringify(o); };
const sealFile = async (f, rel) => fs.writeFileSync(f, await seal(fs.readFileSync(f), [A.pub], rel));
const REL = "data/live/threads/" + fx.cc + ".js", RELL = "data/live/ledger/" + fx.cc + ".js";

// 1. the claim ledgers and the figures record, from the trails
fs.writeFileSync(TH, plainThreads);
const p1 = run("claim_ledger"), ledgerPlain = fs.existsSync(LG) ? fs.readFileSync(LG, "utf8") : "", p2 = run("figmove"), after = snap();
ok(p1.code === 0 && /"ledgers":\[\{/.test(ledgerPlain) && p2.code === 0 && / from 1 threads/.test(p2.out), "plain trails: a ledger and the figures record are made, as today");
fs.rmSync(path.join(live, "ledger-state.json")); fs.rmSync(path.join(live, "figmove-state.json")); fs.rmSync(path.join(live, "figmove.js")); fs.rmSync(LG);
await sealFile(TH, REL);
ok(isSealed(fs.readFileSync(TH, "utf8")), "the trail is sealed");
const s1 = run("claim_ledger", A.pk), s2 = run("figmove", A.pk);
ok(s1.code === 0 && s2.code === 0 && fs.readFileSync(LG, "utf8") === ledgerPlain, "sealed trails with the key: the same ledger, byte for byte");
const sealedTrail = fs.readFileSync(TH, "utf8"); fs.writeFileSync(TH, plainThreads); ok(snap() === after, "and the same figures record and state files"); fs.writeFileSync(TH, sealedTrail);
for (const [name, pk] of [["no key", ""], ["the wrong key", B.pk]]) for (const tool of ["claim_ledger", "figmove"]) {
  const b = snap(), r = run(tool, pk);
  ok(r.code === 1 && /nothing changed/.test(r.out) && snap() === b && !(pk && r.out.includes(pk.slice(0, 40))), `${tool} with ${name}: stops and changes no file`);
}

// 2. the proposals beside the ledgers
await sealFile(LG, RELL);
fs.mkdirSync(path.join(live, "papers"), { recursive: true }); fs.writeFileSync(path.join(live, "papers", fx.cc + ".js"), "kept\n");
fs.mkdirSync(path.join(live, "ledger-x"), { recursive: true }); fs.writeFileSync(path.join(live, "ledger-x", fx.cc + ".js"), "kept\n");
let b = snap(), r = run("papers");
ok(r.code === 1 && /nothing changed/.test(r.out) && snap() === b, "papers without the key: stops and keeps the proposals it made before");
r = run("ledger_xlang", "", { VOYAGE_API_KEY: "test-only", XLANG_URL: "http://127.0.0.1:9/" });
ok(r.code === 1 && /nothing changed/.test(r.out) && snap() === b, "ledger_xlang without the key: stops, keeps its proposals and sends nothing");
r = run("papers", A.pk);
ok(r.code === 0 && / of 1 ledgers/.test(r.out), "papers with the key reads the sealed ledger");

// 3. the owner's link decisions: a ledger that cannot be opened is an error, never "no such claim"
const id = JSON.parse(ledgerPlain.slice(ledgerPlain.indexOf("=") + 1).trim().replace(/;$/, "")).ledgers[0].id;
r = spawnSync("node", ["--input-type=module", "-e", `const { readLedgers } = await import("./tools/claim_links.mjs"); console.log(readLedgers().get("${fx.cc}")?.has("${id}"));`], { cwd: T, encoding: "utf8", env: env(A.pk) });
ok(r.stdout.trim() === "true", "claim_links with the key finds the claim in the sealed ledger");
const srv = path.join(T, "fake.mjs");
fs.writeFileSync(srv, `globalThis.fetch = async () => new Response(JSON.stringify([{ number: 1, title: "OSAP claim link decision: x", body: "", user: { login: "o" } }]), { status: 200 });\n`);
b = snap();
r = spawnSync("node", ["--import", "./fake.mjs", "tools/claim_links.mjs"], { cwd: T, encoding: "utf8", env: env("", { GITHUB_TOKEN: "t", GITHUB_REPOSITORY: "o/r", GITHUB_REPOSITORY_OWNER: "o", RUNNER_TEMP: T }) });
ok(r.status !== 0 && /claim ledgers are sealed/.test(r.stdout + r.stderr) && snap() === b && !fs.existsSync(path.join(T, "osap-claim-link-replies.json")), "claim_links without the key: an error before any decision is refused or answered");

// 4. every step that runs one of these jobs is given the key
const JOBS = { "refresh-flood.yml": ["claim_ledger", "figmove", "papers", "ledger_xlang", "push_watches"], "refresh-conflicts.yml": ["refresh_sensors"], "record-claim-links.yml": ["claim_links"] };
for (const [f, tools] of Object.entries(JOBS)) {
  const steps = fs.readFileSync(path.join(".github/workflows", f), "utf8").split(/\n(?= {6}- )/);
  for (const t of tools) { const s = steps.filter((x) => new RegExp("^[^#\\n]*node tools/" + t + "\\.mjs", "m").test(x) && !/PROBE=1/.test(x)); ok(s.length && s.every((x) => /OSAP_TIER_KEY: \$\{\{ secrets\.OSAP_TIER_KEY \}\}/.test(x)), `${f}: the ${t} step has the key`); }
}
// 5. World's daily summary, from every country's story coverage: the same from sealed files the job restored (OSAP_PAID_DIR)
{
  const SD = path.join(live, "stories"), PD = path.join(T, "paid"), W = path.join(live, "daily/ww.js");
  if (!fs.existsSync(path.join(T, "data/layers"))) fs.mkdirSync(path.join(T, "data/layers")); // a partial checkout
  r = run("news_stories"); const made = fs.readdirSync(SD).filter((f) => /^[a-z]{2,3}\.js$/.test(f));
  ok(r.code === 0 && made.includes(fx.cc + ".js"), "story coverage is made from the planted reports");
  const day = { DAILY_ONLY: "ww", DAILY_FORCE: "1", DAILY_END: END, ANTHROPIC_API_KEY: "" };
  const world = () => { const t = fs.existsSync(W) ? fs.readFileSync(W, "utf8") : ""; fs.rmSync(path.join(live, "daily"), { recursive: true, force: true }); fs.rmSync(path.join(live, "daily.js"), { force: true }); return t.replace(/"(asof|made)":\s*"[^"]*"/g, ""); };
  world(); r = run("refresh_daily", "", day); const plain = world();
  ok(r.code === 0 && plain.includes(reps[0].title.slice(0, 20)), "plain story coverage: World's summary names the planted story");
  fs.mkdirSync(path.join(PD, "data/live/stories"), { recursive: true });
  for (const f of made) fs.writeFileSync(path.join(PD, "data/live/stories", f), await seal(fs.readFileSync(path.join(SD, f)), [A.pub], "data/live/stories/" + f));
  fs.rmSync(SD, { recursive: true });
  r = run("refresh_daily", A.pk, { ...day, OSAP_PAID_DIR: PD }); ok(r.code === 0 && world() === plain, "sealed story coverage, nothing on main, with the key: the same summary");
  const G = (...a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...a], { encoding: "utf8" }), RM = path.join(T, "remote.git");
  fs.writeFileSync(path.join(PD, "_manifest.json"), '{"schema":"osap-paid/1"}\n'); G("init", "-q", "--bare", RM); G("init", "-q", PD); G("-C", PD, "add", "-A"); G("-C", PD, "commit", "-qm", "x"); G("-C", PD, "push", "-q", RM, "HEAD:refs/heads/live-paid-trails");
  G("init", "-q", T); G("-C", T, "remote", "add", "origin", RM);
  r = run("refresh_daily", A.pk, { ...day, OSAP_PAID_DIR: "", GITHUB_ACTIONS: "true" }); ok(r.code === 0 && world() === plain, "and the same when the tool fetches the branch itself on a runner");
  r = run("refresh_daily", "", { ...day, OSAP_PAID_DIR: PD }); ok(r.code === 1 && /nothing changed/.test(r.out) && !world(), "without the key: stops and writes no summary");
}
fs.rmSync(T, { recursive: true, force: true });
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
