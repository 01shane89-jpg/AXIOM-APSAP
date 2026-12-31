// Where a story is (tools/story_place.mjs) and World headlines taking it (tools/world_lib.mjs worldNews). No network: a small
// GeoNames extract stands in. Run from the repo root: node tests/story_place.test.mjs
import assert from "node:assert/strict";
import { ownPlace, storyPlace, placeAll } from "../tools/story_place.mjs";
import { worldNews } from "../tools/world_lib.mjs";
const town = (name, lat, lon, a1, extra = {}) => ({ name, lat, lon, pop: 1e5, kind: "city", cap: false, seat: false, a1, amb: false, ...extra });
const area = (list, capital) => ({ m: new Map(list.map((p) => [p.name.toLowerCase(), p])), capital, regs: new Map(), re: new RegExp("(?<![\\p{L}\\p{N}])(" + list.map((p) => p.name).join("|") + ")(?![\\p{L}\\p{N}])", "giu") });
const berlin = town("Berlin", 52.52, 13.41, "DE.16", { cap: true }), gz = { de: area([berlin, town("Leverkusen", 51.03, 6.98, "DE.07"), town("Bonn", 50.73, 7.1, "DE.07")], berlin) };
const row = (o, t) => [o, "other", "out", "", "2026-12-29T10:00", "https://" + o + "/1", t, 0, 0];
const say = (n, t, k = "o") => Array.from({ length: n }, (_, i) => row(k + i, t));

const lev = say(4, "Building collapses in Leverkusen"), none = say(6, "Apartment building collapses in Germany", "g");
assert.deepEqual(storyPlace(gz, "de", [...none, ...lev]), { n: "Leverkusen", la: 51.03, lo: 6.98, p: "approx", o: 4 }, "the town the outlets agree on, with how many name it");
assert.equal(storyPlace(gz, "de", [...none, ...lev.slice(0, 2)]), null, "two outlets are too few");
assert.equal(storyPlace(gz, "de", [...lev, ...lev.map((r) => [...r])].map((r, i) => [i < 9 ? "same" : r[0], ...r.slice(1)])), null, "one outlet's many headlines count once");
assert.equal(storyPlace(gz, "de", [...lev, ...say(3, "Rescuers from Bonn search the rubble", "b")]), null, "outlets that name different towns: no place");
assert.equal(storyPlace(gz, "de", [...say(41, "Apartment building collapses", "z"), ...lev]), null, "a side detail in a few of many headlines is not the story's place");
assert.equal(storyPlace(gz, "de", say(9, "Berlin protest over Cuba strikes")), null, "never the capital from other outlets' headlines");
assert.equal(storyPlace(gz, "de", say(5, "Ana Perez de Bonn wins the vote")), null, "a surname is not a town");
assert.equal(storyPlace(null, "de", lev), null); assert.equal(storyPlace(gz, "xx", lev), null, "no place names for that country: no place");
assert.equal(ownPlace(gz, "de", "Fire in Bonn kills two").n, "Bonn", "the headline's own town");
assert.equal(ownPlace(gz, "de", "Germany to buy drones"), null);

const A = placeAll(gz, [["de", [...none, ...lev]], ["xx", lev]]);
assert.equal(A.pl[0].n, "Leverkusen"); assert.equal(A.pl[1], null); assert.equal(A.own.de["https://o0/1"].n, "Leverkusen"); assert.ok(!A.own.de["https://g0/1"]);

const S = (u, pl) => ({ t: "T " + u, u, s: "X", cc: "de", n: 5, src: [["X", "other", "dom", "", "2026-12-29T10:00", u, "T " + u, 0, 0]], ...(pl ? { pl } : {}) });
const kept = { n: "Bonn", la: 1, lo: 2, p: "approx" }, pl = { n: "Leverkusen", la: 3, lo: 4, p: "approx", o: 4 };
const w = worldNews({ stories: [S("https://a/1", pl), S("https://a/2", pl), S("https://a/3")] }, () => [{ title: "a", link: "https://a/1", geo: kept }], "x", null, (s) => s.pl || null).items.ww;
assert.deepEqual(w.map((i) => i.geo), [kept, pl, null], "World keeps the news item's own place, fills a missing one, and stays empty when there is none");
console.log("PASS story place");
