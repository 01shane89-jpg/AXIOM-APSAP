// A capital is where reporters file from and where a government sits, so its name in a report's summary says little about where the
// story happened: "Meralco on 24/7 alert for New Year" was pinned in Manila and "India achieves 20% ethanol blending" in Muscat, and an alert
// drawn round a capital counted them (28 and 29 Dec 2026). Rule capital-v1, for a news pin that sits on the country's capital:
//   - the headline (English or original) names the capital: the pin stays;
//   - only the summary named it: the pin stays when the headline reports something that happened at a spot (INCIDENT below) and names no
//     other country; otherwise the story is left unplaced. It stays in every list, it only loses its pin.
// When unsure it leaves the story unplaced, as tools/gazetteer.mjs does. Other towns are not touched: a summary names them for a reason.
// Summaries are never stored, so the rule reads the headline alone and also works on stored items (tools/history.mjs).
import fs from "node:fs";
import { ccsInText } from "./geo_cc.mjs";

export const RULE = "capital-v1", NEAR_KM = 30;
// something that happened at one spot: crime, accident, fire, violence on the ground, a crowd, a closure
export const INCIDENT = /\b(?:arrest(?:s|ed)?|detain(?:s|ed)?|murder(?:s|ed)?|kill(?:s|ed)?|dead|dies|died|deaths?|bod(?:y|ies)|stab\w*|shot|shooting|gunm[ae]n|gunfire|robb(?:ed|ers?|ery|eries)|burglar\w*|theft|kidnap\w*|abduct\w*|assault(?:s|ed)?|raid(?:s|ed)?|seiz(?:e|es|ed|ure)|crash(?:es|ed)?|collision|collid\w*|overturn\w*|derail\w*|collaps\w*|fires?|blaze|explo\w*|blasts?|bomb(?:s|ed|ing|ings)?|injur\w*|wounded|hurt|rescu\w*|evacuat\w*|missing|drown\w*|flood(?:s|ed|ing)?|landslides?|power cuts?|outages?|protest(?:s|ers?)?|riots?|clash(?:es|ed)?|demonstrat(?:ion|ions|ors?)|stampede|crush|barricad\w*|clos(?:ed|ure|ures))\b/i;

const fold = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
let CAPS = null;
function capitals() {
  if (!CAPS) {
    CAPS = {};
    try { const t = fs.readFileSync(new URL("../data/basemap/capitals.js", import.meta.url), "utf8"), a = t.indexOf("{"); CAPS = JSON.parse(t.slice(a, t.lastIndexOf("}") + 1)).caps || {}; }
    catch (e) { console.error("capital list unreadable, pins on capitals are kept as they are:", e.message); }
  }
  return CAPS;
}
const km = (a, b, c, d) => Math.hypot((a - c) * 111.2, (b - d) * 111.2 * Math.cos((a * Math.PI) / 180));
const names = (text, n) => { const t = " " + fold(text) + " ", k = fold(n); for (let at = t.indexOf(k); k && at > 0; at = t.indexOf(k, at + 1)) if (!/[\p{L}\p{N}]/u.test(t[at - 1]) && !/[\p{L}\p{N}]/u.test(t[at + k.length] || " ")) return true; return false; };

/** true when item's pin is on cc's capital only because its summary named the city, and the headline gives no reason to keep it */
export function weakCapitalPin(cc, item, caps) {
  const g = item && item.geo; if (!g || g.p !== "approx" || !isFinite(g.la) || !isFinite(g.lo)) return false;
  const c = (caps || capitals())[cc]; if (!c || km(g.la, g.lo, c[1], c[2]) > NEAR_KM) return false;
  const heads = [item.title_en, item.title].filter(Boolean).join(" \n ");
  if (!heads || !names(g.n, c[0]) && !names(c[0], g.n)) return false;   // a suburb or another town beside the capital has its own name
  if (names(heads, c[0]) || names(heads, g.n)) return false;
  // a headline still in its own language can name the city in a script this list does not hold
  if (!item.title_en && !/^en\b/i.test(item.lang || "")) return false;
  const head = item.title_en || item.title;
  return !(INCIDENT.test(head) && !ccsInText(head).some((x) => x !== cc));
}
/** drops such a pin from the item; returns the item */
export function dropWeakCapitalPin(cc, item, caps) { if (weakCapitalPin(cc, item, caps)) item.geo = null; return item; }
