// Unit test for the Easter egg hunt (assets/osap-hunt.js): every clue that OSAP can work out is solved here with OSAP's own tools, and the
// answer the player would reach is the one the hunt accepts. Fixtures: real NASA GIBS heat squares for everything south of 54 S on the
// clue's day, from all three satellites (public domain).
// Run: node tests/hunt.test.mjs        (--make prints the accepted answers as hashes, for OK in assets/osap-hunt.js)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { answers } from "../tools/hunt_pack.mjs"; // the answers stay packed: this repository is public
const req = createRequire(import.meta.url), H = req("../assets/osap-hunt.js"), P = req("../assets/osap-photocheck.js"), F = req("../assets/osap-heatdates.js"), Q = req("../assets/osap-lineage.js");
const K = answers(), c = (id) => H.CLUES.find((x) => x.id === id), say = (id, v) => H.check(c(id), v);
if (process.argv.includes("--make")) {
  const set = (id, list) => [id, [...new Set(list.map((v) => H.hash(id + H.norm(c(id).kind, v))))]], A = K.accept;
  console.log(JSON.stringify(Object.fromEntries([set("isle", A.isle), set("ship", Array.from({ length: (A.ship[1] - A.ship[0]) / 10 + 1 }, (_, i) => A.ship[0] + i * 10)), set("fire", A.fire), set("sun", A.sun)])));
  process.exit(0);
}
let fails = 0; const ok = (v, m) => { console.log((v ? "PASS " : "FAIL ") + m); if (!v) fails++; };
ok(H.CLUES.length === 5 && new Set(H.CLUES.map((x) => x.id)).size === 5, "five clues");
ok(H.CLUES.every((x) => x.q && x.hint && x.go && x.learn && (x.kind === "outlet" || (x.won && x.src.length && x.src.every((s) => /^https:\/\//.test(s[1]))))), "every clue has a hint, what it teaches and a source to open");
ok(c("isle").opts.length === 3 && say("isle", K.isle).ok && K.isleNot.every((v) => c("isle").opts.includes(v) && !say("isle", v).ok), "1: one of the three answers is right");
ok(K.ship.every((v) => say("ship", v).ok) && K.shipNot.every((v) => !say("ship", v).ok), "2: a careful measurement is accepted, a wild one is not");
const heat = F.SATS.slice(0, 3).flatMap((s) => [0, 1, 2].flatMap((i) => { const b = readFileSync(new URL(`./fixtures/hunt/${s.id}-${i}.mvt`, import.meta.url)); return F.readTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)).map((p) => F.dot(p, s)).filter((p) => p && p.la < -62).map((p) => ({ ...p, sat: s.id })); }));
ok(heat.length > 5 && new Set(heat.map((p) => p.sat)).size === 3 && heat.every((p) => Math.abs(p.la - K.fireAt[0]) < .03 && Math.abs(p.lo - K.fireAt[1]) < .1), "3: " + heat.length + " detections from three satellites, all in one place");
ok(K.fire.every((v) => say("fire", v).ok) && K.fireNot.every((v) => !say("fire", v).ok), "3: its name is accepted however it is written, other names are not");
const el = P.solar(Date.parse(K.day + "T" + K.time + ":00" + K.off), ...K.place).elApp;
ok(say("sun", String(el.toFixed(1))).ok && K.sun.every((v) => say("sun", v).ok) && K.sunNot.every((v) => !say("sun", v).ok), "4: what Photo check works out is accepted, others are not");
ok(["isle", "ship", "fire", "sun"].every((id) => !say(id, "").ok && say(id, "").say && !say(id, "<b>x</b>").ok), "an empty or odd answer asks again");
// 5. the last clue reads the story the player opened
const row = (o, u) => [o, "", "", "", "", u, "headline"], story = { rows: [row("Agency A", "https://a.example/1"), row("Paper B", "https://b.example/1"), row("Paper C", "https://c.example/1"), row("Paper D", "https://d.example/1")], lin: { o: 4, k: [2, 1], a: [[1, "n", "Agency A", 0, "", ""], [2, "n", "Agency A", 0, "", ""], [3, "c", "Paper B", 1, "", ""]] } };
const tr = (t, v) => H.check(c("trail"), v, t, Q._t.groups);
ok(tr(story, "agency a").ok && /^2 outlets lead back to Agency A/.test(tr(story, "The Agency A").won), "5: the outlet most reports lead back to, in any case");
ok(!tr(story, "Paper B").ok && !tr(story, "").ok && !tr(story, "Paper D").ok, "5: no other outlet");
ok(/another|more outlets/.test(tr({ rows: [row("X", "https://x.example")], lin: { o: 1, k: [0, 0], a: [] } }, "X").say) && /Open a story/.test(tr(null, "X").say), "5: a story with no repeats, or none opened, says so");
const src = readFileSync(new URL("../assets/osap-hunt.js", import.meta.url), "utf8"), guide = readFileSync(new URL("../assets/osap-guide.js", import.meta.url), "utf8");
ok(!/OSAP_LOCKED_TAG|locked\/|osap-(rfi|radar|gnss|airdark|darkships)/.test(src), "no locked tool is used");
ok(!/Notification|OSAP_PUSH|showNotification/.test(src) && guide.includes("HUNT.on && HUNT.asked"), "it never opens by itself and sends nothing to the player");
console.log(fails ? fails + " failed" : "all passed"); process.exit(fails ? 1 : 0);
