// Unit test for the Easter egg hunt (assets/osap-hunt.js): every clue is solved here with OSAP's own tools, and the answer the player
// would reach is the one the hunt accepts. Fixtures: real NASA GIBS heat squares over Iceland (public domain).
// Run: node tests/hunt.test.mjs        (--make prints the accepted answers as hashes, for OK in assets/osap-hunt.js)
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { answers } from "../tools/hunt_pack.mjs"; // the answers stay packed: this repository is public
const req = createRequire(import.meta.url), H = req("../assets/osap-hunt.js"), I = req("../assets/osap-illum.js"), P = req("../assets/osap-photocheck.js"), F = req("../assets/osap-heatdates.js"), Q = req("../assets/osap-lineage.js");
const K = answers();
const two = (n) => String(n).padStart(2, "0"), hm = (ms, off = 0) => { const d = new Date(ms + off * 36e5); return two(d.getUTCHours()) + ":" + two(d.getUTCMinutes()); };
// 1. OSAP's own night; local clocks were two hours ahead of UTC
const t0 = Date.parse(K.night + "T10:00:00Z"), night = I.night(49.2422, -0.2745, t0, t0 + 864e5), rise = night.moonrise[0];
// 3. the first day with a detection within about 10 km
const heat = (sat, day) => { const b = readFileSync(new URL(`./fixtures/hunt/${sat}-${day}.mvt`, import.meta.url)); return b.length ? F.readTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)).map((p) => F.dot(p, F.SATS.find((s) => s.id === sat))).filter((p) => p && Math.abs(p.la - 63.889) < 0.1 && Math.abs(p.lo + 22.27) < 0.2) : []; };
const h20 = [...heat("N20", "a"), ...heat("NPP", "a")], h21 = [...heat("N20", "b"), ...heat("NPP", "b")];
// 4. foot of the Monument and tip of its shadow, as read off the picture
const brg = P.bearingOf(...K.foot, ...K.tip), d0 = Date.parse(K.day + "T05:00:00Z"), runs = P.shadowTimes(...K.foot, d0, d0 + 864e5 - 6e4, brg, 5);
if (process.argv.includes("--make")) {
  const C = (id) => H.CLUES.find((c) => c.id === id), set = (id, list) => [id, [...new Set(list.map((v) => H.hash(id + H.norm(C(id).kind, v))))]];
  const times = (a, b) => { const o = []; for (let m = a; m <= b; m += 5) o.push(two(Math.floor(m / 60)) + ":" + two(m % 60)); return o; };
  console.log(JSON.stringify(Object.fromEntries([set("moon", K.accept.moon.flatMap((x) => times(...x))), set("canal", Array.from({ length: (K.accept.canal[1] - K.accept.canal[0]) / 10 + 1 }, (_, i) => K.accept.canal[0] + i * 10)), set("lava", K.accept.lava), set("shadow", K.accept.shadow.flatMap((x) => times(...x)))])));
  process.exit(0);
}
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const c = (id) => H.CLUES.find((x) => x.id === id), say = (id, v) => H.check(c(id), v);
ok(H.CLUES.length === 5 && new Set(H.CLUES.map((x) => x.id)).size === 5, "five clues");
ok(H.CLUES.every((x) => x.q && x.hint && x.go && x.learn && (x.kind === "outlet" || (x.won && x.src.length && x.src.every((s) => /^https:\/\//.test(s[1]))))), "every clue has a hint, what it teaches and a source to open");
ok(say("moon", hm(rise)).ok && say("moon", hm(rise, 2)).ok, "moon: what OSAP works out is accepted, in UTC and in local time");
ok(rise < night.rise.down - 80 * 6e4 && rise > night.rise.down - 100 * 6e4, "moon: it fits what the solved clue says");
ok(K.late.every((v) => !say("moon", v).ok) && say("moon", K.moonAlso).ok, "moon: other times are not accepted; a 12-hour time is read");
ok(K.canal.every((v) => say("canal", v).ok) && K.canalNot.every((v) => !say("canal", v).ok), "canal: bank to bank is accepted, other lengths are not");
ok(h20.length === 0 && h21.length > 0 && hm(Math.min(...h21.map((p) => p.t))) === K.firstHeat, "lava: NASA's own squares agree with the accepted day");
ok(say("lava", K.lava).ok && K.lavaNot.every((v) => !say("lava", v).ok), "lava: only that day is accepted");
ok(runs.length === 1 && Math.abs(runs[0].best - Date.parse(K.taken)) < 10 * 6e4, "shadow: read off the picture, it agrees with the satellite's own record within 10 minutes");
ok(say("shadow", hm(runs[0].best, -5)).ok && K.shadow.every((v) => say("shadow", v).ok) && K.shadowNot.every((v) => !say("shadow", v).ok), "shadow: near the true time is accepted, others are not");
ok(["moon", "canal", "lava", "shadow"].every((id) => !say(id, "").ok && say(id, "").say && !say(id, "<b>x</b>").ok), "an empty or odd answer asks again");
// 5. the last clue reads the story the player opened
const row = (o, u) => [o, "", "", "", "", u, "headline"], story = { rows: [row("Agency A", "https://a.example/1"), row("Paper B", "https://b.example/1"), row("Paper C", "https://c.example/1"), row("Paper D", "https://d.example/1")], lin: { o: 4, k: [2, 1], a: [[1, "n", "Agency A", 0, "", ""], [2, "n", "Agency A", 0, "", ""], [3, "c", "Paper B", 1, "", ""]] } };
const tr = (t, v) => H.check(c("trail"), v, t, Q._t.groups);
ok(tr(story, "agency a").ok && /^2 outlets lead back to Agency A/.test(tr(story, "The Agency A").won), "trail: the outlet most reports lead back to, in any case");
ok(!tr(story, "Paper B").ok && !tr(story, "").ok && !tr(story, "Paper D").ok, "trail: no other outlet");
ok(/another|more outlets/.test(tr({ rows: [row("X", "https://x.example")], lin: { o: 1, k: [0, 0], a: [] } }, "X").say) && /Open a story/.test(tr(null, "X").say), "trail: a story with no repeats, or none opened, says so");
const src = readFileSync(new URL("../assets/osap-hunt.js", import.meta.url), "utf8"), guide = readFileSync(new URL("../assets/osap-guide.js", import.meta.url), "utf8");
ok(existsSync(new URL("../" + c("shadow").img, import.meta.url)), "the picture is there");
ok(!/OSAP_LOCKED_TAG|locked\/|osap-(rfi|radar|gnss|airdark|darkships)/.test(src), "no locked tool is used");
ok(!/Notification|OSAP_PUSH|showNotification/.test(src) && guide.includes("HUNT.on && HUNT.asked"), "it never opens by itself and sends nothing to the player");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
