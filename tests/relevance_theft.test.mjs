// Theft and cargo-theft headlines reach the news pool (tools/relevance.json keep.crime), and Southern California has
// local-TV and official police/sheriff feeds (tools/news_feeds.json).
// 2026-12-16: Fontana police said two stolen tractor-trailers held Nvidia chips worth more than $200 million. OSAP held
// nothing on it: no Southern California feed carried it, and the headlines that did run ("... recovered in California cargo
// theft case", "... Found in Stolen Big-Rig Trucks") matched no relevance word, so they would have been left out anyway.
// Usage: node tests/relevance_theft.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { compileRelevance, relevance, kept } from "../tools/topics_lib.mjs";

const topics = JSON.parse(fs.readFileSync("tools/topics.json", "utf8")).topics;
const R = compileRelevance(JSON.parse(fs.readFileSync("tools/relevance.json", "utf8")), topics);

for (const t of [
  "Nvidia chips worth more than $200M recovered in California cargo theft case",
  "Nvidia Chips Worth $200 Million Found in Stolen Big-Rig Trucks",
  "2 arrested after $200M of stolen Nvidia chips recovered from stolen tractor-trailers in Fontana",
  "Thieves steal copper wire from rail line, trains delayed",
  "Jewelry store heist in Anaheim",
  "Armed robbery at bank branch",
  "Truck hijacked on the 10 Freeway",
  "Carjacking suspect in custody",
  "Looting reported after the storm",
  "Burglary ring targeted homes in Irvine",
]) assert.ok(kept(relevance(R, t)), "kept: " + t);
// sport and celebrity still leave the pool, even with a theft word
for (const t of ["Footballer signs new contract", "NBA guard leads the league in steals", "Actress says she stole the show at the premiere"])
  assert.ok(!kept(relevance(R, t)), "left out: " + t);
// words that only start like a theft word do not count
for (const t of ["Stolen Valor podcast new episode", "Stealth mode startup raises funds"]) assert.ok(!kept(relevance(R, t)), "left out: " + t);

const feeds = JSON.parse(fs.readFileSync("tools/news_feeds.json", "utf8")).feeds;
const ca = feeds.filter((f) => f.cc === "us" && f.st === "CA");
for (const u of ["https://abc7.com/feed/", "https://www.foxla.com/rss/category/news", "https://ktla.com/feed/", "https://www.nbclosangeles.com/?rss=y"]) {
  const f = ca.find((x) => x.url === u);
  assert.ok(f, "Southern California station feed listed: " + u);
  assert.equal(f.local, true, "station feed kept only for California items: " + u);
}
for (const o of ["Fontana Police Department", "Orange County Sheriff's Department"]) {
  const f = ca.find((x) => x.outlet === o);
  assert.ok(f && f.tier === "official" && f.state === true, "official police feed, read as that agency's statements: " + o);
}
console.log("theft relevance ok");
