// Sport and show-business stories stay out of OSAP's news, while real security events at a game or a show stay in.
// 2026-12-21: Fox News "Micah Parsons asked if Caleb Williams is best QB he's faced, gives blunt answer that'll fuel Bears vs
// Packers" (filed under /outkick-sports/) was in the US Local news list: "fuel" is an infrastructure keep word, and neither the
// link's sport section nor the American-football words counted. Across the stored news (588k headlines), about 2,800 items in
// outlets' sport, celebrity, entertainment and lifestyle sections were kept the same way ("Arsenal bids to boost attack",
// "Raptors edge Rockets", "box-office war drama").
// tools/relevance.json soft_sections + drop.sport; tools/topics_lib.mjs softSection, relevance, itemRelevance.
// Usage: node tests/relevance_sport_sections.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { compileRelevance, relevance, itemRelevance, preTranslation, softSection, kept } from "../tools/topics_lib.mjs";

const topics = JSON.parse(fs.readFileSync("tools/topics.json", "utf8")).topics;
const R = compileRelevance(JSON.parse(fs.readFileSync("tools/relevance.json", "utf8")), topics);
const item = (title, link, extra) => ({ title, title_en: title, link, lang: "en", mt: null, ...extra });

// the story in the screenshot: left out by its section and by its words, before and after translation
const micah = item("Micah Parsons asked if Caleb Williams is best QB he's faced, gives blunt answer that'll fuel Bears vs Packers",
  "https://www.foxnews.com/outkick-sports/micah-parsons-asked-if-caleb-williams-best-qb-hes-faced-gives-blunt-answer-fuel-bears-vs-packers");
assert.equal(softSection(R, micah.link), true, "outkick-sports is a sport section");
assert.ok(!kept(itemRelevance(R, micah)), "left out: " + micah.title);
assert.equal(preTranslation(R, micah), false, "left out before translation too");
assert.ok(!kept(relevance(R, micah.title)), "left out on its words alone (QB, Packers), as a search result with no section would be");

// sections: only the link's folders count, not the article's slug, and a long folder is a slug
const sec = (u) => softSection(R, u);
for (const u of ["https://www.bbc.com/sport/football/articles/c123", "https://x.com/sports/2026/12/21/story", "https://www.hln.be/celebrities/story~a1/",
  "https://thewest.com.au/entertainment/music/frankie-valli-dead", "https://n1info.rs/magazin/lifestyle/zasto-imamo"]) assert.ok(sec(u), "section: " + u);
for (const u of ["https://www.japantimes.co.jp/news/2026/12/20/ukrainian-sports-minister-slams-ioc/",
  "https://www.telegraaf.nl/buitenland/live-nieuwe-golf-van-aanvallen-op-krimbrug-treinverkeer-stilgelegd/166525057.html",
  "https://www.reuters.com/world/europe/story", "not a link", ""]) assert.ok(!sec(u), "not a section: " + u);

// in a sport or show-business section, keep words and loose security words do not keep a story
for (const [t, u] of [
  ["Arsenal eye winger Nusa as Arteta bids to boost attack", "https://nilepost.co.ug/sports/1"],
  ["Raptors edge Rockets to drop Houston off NBA Spurs pace", "https://iraqinews.com/sports/raptors"],
  ["Xabi Alonso issues Alejandro Garnacho transfer verdict amid Chelsea star's loan struggles", "https://standard.co.uk/sport/football/x"],
  ["Army dominates 10th National Games, Police and APFC follow", "https://risingnepaldaily.com/sports/1"],
  ["Box office: Salman Khan's war drama inches up", "https://example.in/entertainment/bollywood/x"],
  ["Minnie Driver rocks striped swimsuit in Mexico four months after car crash in France", "https://www.foxnews.com/entertainment/minnie"],
  ["Laura Kuenssberg blasted over 'disgusting' Meghan Markle question", "https://example.co.uk/showbiz/royals/x"],
  ["Iedereen zegt eigenlijk: wat voor eikel ben je dan", "https://www.hln.be/sport/voetbal/x"],
]) assert.ok(!kept(itemRelevance(R, item(t, u))), "left out: " + t);

// real events at games and shows are still news, in any section
for (const [t, u] of [
  ["Former South African football star found murdered in Johannesburg", "https://myjoyonline.com/sports/x"],
  ["Six teenagers arrested over alleged plot to kidnap Kylian Mbappe", "https://example.com/sport/football/x"],
  ["Planned Moses Bliss collaboration cut short as crash kills nine Agape Band members", "https://premiumtimesng.com/entertainment/x"],
  ["Europe's Christmas markets could be target for terrorist attack", "https://example.com/lifestyle/x"],
  ["Crowd crush at stadium gate leaves dozens hurt", "https://example.com/sport/x"],
  ["Stampede at concert venue kills four", "https://example.com/entertainment/music/x"],
  ["Clash between Sevilla and Malaga fans: fireballs, clubs and injuries", "https://www.tanea.gr/2026/12/07/sports/x"],
  ["Thirteen arrested after fans storm, clash with police at Teddy Stadium", "https://www.jpost.com/israel-news/sport/x"],
  ["Emergency services at Bayern's training ground after masked man climbs floodlight", "https://example.com/Sports/World/x"],
  ["Robbery and shooting near England team hotel in South Africa", "https://www.prothomalo.com/sports/cricket/x"],
  ["Two ABA League matches postponed due to Baric explosion", "https://www.oslobodjenje.ba/sport/kosarka/x"],
  ["Gunman opens fire outside football stadium", "https://example.com/sport/x"],
]) assert.ok(kept(itemRelevance(R, item(t, u))), "kept: " + t);

// outside a sport section nothing changes for news, and strong words still beat sport words
for (const t of ["Shooting outside football stadium kills two", "Goalkeeper shot dead in Medellin", "Fuel prices rise for third week",
  "Police arrest protesters outside the stadium"]) assert.ok(kept(relevance(R, t)), "kept: " + t);
for (const t of ["Packers waive Super Bowl champion", "Quarterback throws three touchdowns", "Lakers beat Celtics in overtime"])
  assert.ok(!kept(relevance(R, t)), "left out: " + t);
// "IED" is a word, not the start of Dutch "iedereen" or Latvian "iedzīvotāji"; IEDs still count
assert.equal(relevance(R, "Iedereen kan op Mypension.be zijn pensioendatum zien"), "none");
assert.equal(relevance(R, "Two soldiers hurt by IEDs on patrol road"), "strong");
// an untranslated headline in a sport section waits for translation instead of being dropped on English words
assert.equal(preTranslation(R, item("Attentat au stade: deux morts", "https://example.fr/sport/x", { lang: "fr" })), true);
console.log("sport section relevance ok");
