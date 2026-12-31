// Flash alerts (tools/push_watches.mjs): which push alerts are "flash" first reports, and when a single-source event that was
// already sent has since been carried by more sources (one "now reported by N sources" follow-up, never more).
// A match comes from window.OSAP_WATCH.matches (index.html wMatches): sev 1-3, ns = how many different sources carry the event,
// off = 1 when one of its reports is an official statement or an instrument reading (not news or social media).
// A flash alert is still a notice about reports, never a finding: it says who reported it and "reported, not verified".

export const FLASH_SEV = 3;

// Serious enough for a flash: the highest severity, or a headline about violence, a mass-casualty hazard or emergency powers.
// On 2026-10-24 only 2 of about 1,950 events from the last 48 h in Thailand, the Philippines, Ukraine and Myanmar carried
// severity 3, so severity alone would almost never fire. Headlines are matched in English (m.t is the event's headline, m.rt the
// report's own title, translated when the feed has a translation). Looking back (anniversary, trial, sentenced, inquiry) or
// rehearsing (drill, exercise) is not a flash.
// 15 Dec 2026 (CEO rules 15 Dec, item 4): a hand check of 60 headlines the old single word list passed found only about one in three
// serious (daily-briefing/actions-2026-12-09/flash-serious-check-2026-12-14.md). So: TRAPS are phrases that use a violence word for
// something else (cyber or heart attack, a "clash over" a policy, a landslide win) and are taken out before matching; STRONG words
// count on their own; WEAK words (killed, dead, shooting, clash, missile...) count only with a number of people (two or more) or an
// armed actor in the same headline, so one road death or one murder is not a flash; TAKEOVER phrases catch armed takeovers worded
// without violence words ("fighters take control of the city").
export const TRAPS = /\b(cyber[- ]?attack\w*|cyber[- ]?attackers?|heart attacks?|panic attacks?|asthma attacks?|(shark|dog|tiger|bear|elephant|crocodile|leopard|snake|wildlife|animal|ai|ai-powered|online|digital|phishing|ransomware|hacker) attacks?|(fans|supporters) attack\w*|attack(s|ed|ing)? on (the )?(policy|plan|budget|bill|press|media|reputation|character)|clash(es|ed)? (over|on) |landslide (\w+ ){0,2}(win|wins|victory|victories|majority|re-?election|vote|defeat)|kill(s|ed|ing)? (it|the mood|time|christmas \w+|shopping|sales|the deal|the bill)|deadline|dead heat|dead end|explosive (growth|rise|interview|claims?|report)|terror(ified)? (of|for) (fans|voters)|bomb(shell| threat hoax)|blast (from the past|off)|fire ?fighters?|freedom fighters?|crime ?fighters?)\b/gi;
export const STRONG = /\b(massacre\w*|explosions?|explod\w*|blasts?|bomb(ed|ing|ings|er|ers)|ieds?|car bomb|suicide bomb\w*|mass shooting|gunmen|gunman|armed (men|man|group|groups|gang)|gun ?fire|gun ?fight\w*|attack(s|ed|ers?)?|ambush\w*|air ?strikes?|drone strikes?|shell(ing|ed)|artillery|hostages?|kidnap\w*|abduct\w*|coup|curfew|martial law|state of emergency|evacuat\w*|tsunami|landslides?|stampede|riots?|assassinat\w*|terror\w*|insurgen\w*|militants?|uprising|beheaded|massacred|fighters|rebels?)\b/i;
export const WEAK = /\b(kill(s|ed|ing)?|dead|deaths?|died|dies|fatal\w*|shot dead|shoot(ing|ings|out)|clash(es|ed)?|bombs?|grenades?|missiles?|rockets?)\b/i;
// two or more people, or a death toll: "kills 11", "at least 61", "three soldiers dead", "dozens hurt" ("in his 30s" and "50-year-old" do not count)
const NUM = "(\\d{1,3}(,\\d{3})*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|dozens?|scores|hundreds|thousands|several|many)";
export const MANY = new RegExp("\\b(death toll|toll rises|casualties|(at least|more than|over|up to|nearly|some) " + NUM + "\\b|(kill(s|ed|ing)?|leaves?|left) (at least |more than |over )?" + NUM + "\\b(?![-./]?\\d|-year)|" + NUM + "(?![-./]?\\d|-year) (\\w+ ){0,3}(dead|killed|die|died|deaths|injured|hurt|wounded|missing|trapped|feared dead))", "i");
export const ARMED = /\b(troops|soldiers?|army|military|militar\w+|forces|militants?|rebels?|insurgents?|fighters|gunmen|jihadists?|terrorists?|war|warplanes?|strikes?|drones?|front ?line|checkpoint|convoy|base|camp|border guards?)\b/i;
export const TAKEOVER = /\b((take|takes|took|taken|taking|seize[sd]?|seizing|gain(s|ed)?|wrest(s|ed)?) (full )?control of|seiz\w* (the )?(town|city|village|capital|airport|port|base|province|district|region|border|crossing|oil field)|captur\w* (the )?(town|city|village|capital|airport|port|base|province|district|region|border|crossing|oil field)|(town|city|village|capital|airport|base|district) (falls?|fell) to|overr(an|un|uns) (the )?(town|city|village|base|positions?))\b/i;
export const NOT_NOW = /\b(anniversar\w*|memorial|commemorat\w*|remember\w*|years? ago|years? (later|on|after)|months? (later|on)|trial|arrest\w*|sentenc\w*|convict\w*|verdict|court|acquit\w*|inquiry|inquest|recount|drills?|exercises?|rehears\w*|simulat\w*|film|movie|game|match|novel|museum|passed away|funeral|laid to rest|obituar\w*|illness|cancer)\b/i;

/* Official weather warnings (m.wx, index.html wWx). Many agencies file routine notices at their second highest severity: on 25 Dec
   2026 "Severe" held 22 US river flood warnings, freezing spray and storm warnings for ships, and India's dense fog. Those are not
   flashes. A warning is one when the agency gives it its highest severity (CAP "Extreme", Japan's emergency
   warning), when it tells people to leave now (Japan's urgent warning, Level 4: heavy rain, flood, landslide or storm surge), or when it is for something that strikes within minutes or hours. A watch means "possible", so it never is. */
const WX_TOP = /^extreme\b|特別警報|危険警報|\b(emergency|urgent) warning\b/i;
const WX_FAST = /\b(tornado|flash flood|tsunami|hurricane|typhoon|tropical cyclone|cyclonic storm|storm surge|extreme wind|dam (break|failure)|debris flow|mudslide|landslide|volcan\w*|cloud ?burst|evacuat\w*)\b/i;
const WX_POSSIBLE = /\b(watch|outlook|statement)\b/i;
export const wxUrgent = (t) => { const s = String(t || ""), title = s.slice(s.indexOf(" | ") < 0 ? 0 : s.indexOf(" | ") + 3); return !WX_POSSIBLE.test(title.split(":")[0]) && (WX_TOP.test(s) || WX_FAST.test(title)); };

export function serious(m) {
  if (!m) return false;
  const wx = m.wx && Array.isArray(m.wx.t) ? m.wx : null;
  if (wx && wx.t.some(wxUrgent)) return true;
  if (wx && wx.only) return false;
  if (!wx && (+m.sev || 1) >= FLASH_SEV) return true;
  const txt = [m.t, m.rt].filter(Boolean).join(" ").replace(TRAPS, " ");
  if (NOT_NOW.test(txt)) return false;
  return STRONG.test(txt) || TAKEOVER.test(txt) || (WEAK.test(txt) && (MANY.test(txt) || ARMED.test(txt)));
}

/* A flash is news of something that has just been reported. m.t0 is the time of the earliest report OSAP holds of the event, so a
   visit, a charge or a rising toll that joins an event from yesterday is not a flash however serious the headline sounds (CEO rules
   16 Dec 2026, item 12). On 24 Dec 2026, 154 events on nine country pages (Ukraine, Iran, Israel, Sudan, the US and others) passed
   the rest of the flash rule; the earliest report of 120 of them was more than 6 hours old. Such a match still goes out as an
   ordinary alert on a watch that takes every report.
   m.t0d = 1: the report gives a day and no hour (t0 is then noon UTC of that day), so it counts as fresh while that UTC day lasts.
   No usable t0: age cannot be judged, and the rest of the rule decides alone. */
export const FRESH_H = 6;
export function freshEvent(m, now = Date.now()) {
  const t = m && m.t0 != null ? +m.t0 : NaN;
  if (!isFinite(t) || t <= 0) return true;
  return now - t <= (m.t0d ? 12 : FRESH_H) * 36e5;
}

/* serious, first reported within FRESH_H hours, and either an official source or at least two different sources */
export function isFlash(m, now = Date.now()) {
  if (!serious(m) || !freshEvent(m, now)) return false;
  return !!m.off || (+m.ns || 1) >= 2;
}

/* what a match adds to a serious event already sent: "corroborated" when it was sent while one non-official source carried it
   and now two or more do, or an official source has joined; null otherwise. `was` is what was kept at sending: { ns, off }. */
export function upgradeOf(was, m) {
  if (!was || !m) return null;
  if (was.up) return null;                                   // one follow-up per event
  const weak = (+was.ns || 1) < 2 && !was.off;
  if (!weak || !serious(m)) return null;                     // follow-ups only for serious events, not routine news
  if ((+m.ns || 1) >= 2 || m.off) return "corroborated";
  return null;
}

/* which matches a watch sends: a flash-only watch sends flash alerts only */
export function wanted(w, m) { return !(w && w.flash) || isFlash(m); }

/* minutes from the event's first report to now, or null when the report time is unknown */
export function lagMin(m, now) {
  const t = +m.t0;
  return isFinite(t) && t > 0 && t <= now + 36e5 ? Math.max(0, Math.round((now - t) / 6e4)) : null;
}

/* median of a list of numbers, or null */
export function median(a) {
  const s = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : Math.round((s[h - 1] + s[h]) / 2);
}

/* Why a child step (e.g. tools/refresh_feeds.mjs FEEDS=gdacs) failed, in one log line: how long it ran, then the killed-at-limit
   note or its exit code, then its last stderr line (feed hosts and HTTP codes only; refresh_feeds.mjs never prints report text).
   Added 9 Dec 2026: the GDACS fast-lane step failed about 1 run in 4 with stdio ignored, so the log said only "step failed". */
export function stepReason(e, ms, capMs) {
  const err = String((e && e.stderr) || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const killed = e && (e.signal === "SIGTERM" || e.signal === "SIGKILL" || e.code === "ETIMEDOUT");
  const how = killed ? `stopped at the ${Math.round(capMs / 1000)} s limit` : `exit ${e && e.status != null ? e.status : "?"}`;
  const last = err.length ? err[err.length - 1].replace(/\s+/g, " ").slice(0, 140) : "no error text";
  return `after ${Math.round(ms / 100) / 10} s, ${how}: ${last}`;
}
