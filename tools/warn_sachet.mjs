// India: the National Disaster Management Authority's SACHET list (warnings from the India Meteorological Department and the state
// authorities). Until 3 Dec 2026 its address served RSS; since then it serves a web page at the same address, which parsed as a
// feed with no items, so OSAP showed no official warning for India for 22 days while the source still read "ok".
// The page gives each alert's headline (often in the state's language), its time and a link to the alert's own CAP file. The CAP
// file is read for the English wording, the severity, the area and the time the warning ends.
import { decodeText } from "./feedparse.mjs";

const HOURS = 24, MAX_READ = 60, LANES = 6;

/** The list page (or the RSS it replaced) -> [{ title, date, link }], newest first. Throws when neither format is there. */
export function sachetList(body) {
  const out = [];
  for (const m of String(body).matchAll(/<a\b[^>]*href="([^"]*FetchXMLFile\?identifier=[^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<dd\b|$)/gi)) {
    const t = Date.parse((m[3].match(/class="comments"[^>]*>([^<]+)</i) || [])[1] || "");
    const title = decodeText(m[2]);
    if (title && !isNaN(t)) out.push({ title, date: new Date(t).toISOString(), link: m[1].replace(/&amp;/g, "&") });
  }
  // an address that answers with something else must fail, not read as "no warnings"
  if (!out.length && !/CAP (Disaster Alert|Integrated Alert)/i.test(String(body))) throw new Error("the alert list is in a format OSAP does not know");
  return out.sort((a, b) => (b.date > a.date ? 1 : -1));
}

/** One alert's CAP file -> what the list lacks, or null for a drill, a cancelled alert or a file with no information block. */
export function sachetCap(xml) {
  const tag = (b, k) => decodeText((b.match(new RegExp("<(?:cap:)?" + k + "\\b[^>]*>([\\s\\S]*?)</(?:cap:)?" + k + ">", "i")) || [])[1] || "");
  if (!/^actual$/i.test(tag(xml, "status")) || /^cancel$/i.test(tag(xml, "msgType"))) return null;
  const infos = String(xml).match(/<(?:cap:)?info\b[\s\S]*?<\/(?:cap:)?info>/gi) || [];
  const b = infos.find((i) => /^en\b/i.test(tag(i, "language"))) || infos[0];
  if (!b) return null;
  return { title: tag(b, "headline"), event: tag(b, "event"), area: tag(b, "areaDesc"), severity: tag(b, "severity"), expires: tag(b, "expires"), sender: tag(xml, "sender") };
}

// a headline marked English that is written in an Indian script is translated like any other
const langOf = (t) => (/[\u0900-\u097F]/.test(t) ? "hi" : /[\u0980-\u09FF]/.test(t) ? "bn" : /[\u0A00-\u0A7F]/.test(t) ? "pa" : /[\u0A80-\u0AFF]/.test(t) ? "gu" : /[\u0B80-\u0BFF]/.test(t) ? "ta" : /[\u0C00-\u0C7F]/.test(t) ? "te" : /[\u0C80-\u0CFF]/.test(t) ? "kn" : /[\u0D00-\u0D7F]/.test(t) ? "ml" : /[\u0B00-\u0B7F]/.test(t) ? "or" : "en");

export async function sachet(f, getText, now = Date.now()) {
  const list = sachetList(await getText(f.url)).filter((i) => Date.parse(i.date) >= now - HOURS * 36e5).slice(0, MAX_READ), out = [];
  let k = 0;
  await Promise.all(Array.from({ length: LANES }, async () => {
    while (k < list.length) {
      const i = list[k++];
      let c;
      // an alert whose own file cannot be read keeps its headline, time and link from the list
      try { c = sachetCap(await getText(i.link)); } catch (e) { c = {}; }
      if (!c) continue;
      const title = c.title || i.title;
      out.push({ title, summary: [c.event, c.area].filter(Boolean).join(", "), date: i.date, link: i.link, severity: c.severity || "", expires: c.expires || "", lang: langOf(title) });
    }
  }));
  return out;
}
