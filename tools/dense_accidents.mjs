// Official air accident and incident investigations, registered into the dense open-data run. Added 28 Dec 2026 (the owner picked it
// from the Public APIs list: a crash story's trail can end at the investigator's own report, not at the headlines).
//   aaib-reports   UK Air Accidents Investigation Branch reports, newest published first, from the GOV.UK search API (keyless).
//                  Open Government Licence v3.0 ("All content is available under the Open Government Licence v3.0, except where
//                  otherwise stated", gov.uk/help/terms-conditions): commercial reuse allowed with the attribution statement.
//   atsb-aviation  Australian Transport Safety Bureau aviation investigations, newest occurrence first, read from the ATSB's own
//                  investigation list and each investigation's page (keyless). CC BY 4.0 with attribution to the ATSB
//                  (atsb.gov.au/copyright-statement); the coat of arms, the ATSB logo and third-party photos are not licensed.
// Left out, checked 28 Dec 2026 from GitHub's runners:
//   NTSB (US)  material "is not subject to copyright" and "may be freely copied" (ntsb.gov Website Policies), but its case API
//              (api.ntsb.gov) answers 401 without a subscription key, and the keyless weekly downloads (data.ntsb.gov/avdata)
//              are Microsoft Access databases. Follow-up, not built here.
//   BEA (France)  its legal notice bars commercial or promotional reuse without express authorisation.
// An investigation item says what the investigator is looking into or has published; a preliminary report is not a finding of
// cause, and OSAP adds no cause of its own.
import { feed, run, sleep, unhtml } from "./dense_lib.mjs";
import { ccsInText } from "./geo_cc.mjs";

// ---- UK AAIB (GOV.UK search API) ----
const AAIB_TYPE = { "field-investigation": "Field investigation bulletin", "correspondence-investigation": "Correspondence investigation bulletin",
  "special-bulletin": "Special bulletin", "formal-report": "Formal report", "foreign-report": "Foreign report" };
const AAIB_CAT = { "commercial-fixed-wing": "Commercial, fixed wing", "commercial-rotorcraft": "Commercial, rotorcraft", "general-aviation-fixed-wing": "General aviation, fixed wing",
  "general-aviation-rotorcraft": "General aviation, rotorcraft", "spaceflight": "Spaceflight", "sport-aviation-and-balloons": "Sport aviation and balloons", "unmanned-aircraft-systems": "Unmanned aircraft" };
const first = (v) => (Array.isArray(v) ? v[0] : v);
const day = (d) => { const t = new Date(d); return isNaN(t) ? "" : t.toISOString().slice(0, 10); };
/** GOV.UK search results (filter_format=aaib_report) -> dense items. Annual reports and safety studies (no single occurrence) are left out. */
export function aaibItems(results) {
  const out = [], seen = new Set();
  for (const r of results || []) {
    const type = first(r.report_type), link = String(r.link || "");
    if (!AAIB_TYPE[type] || !/^\/aaib-reports\//.test(link) || seen.has(link)) continue;
    seen.add(link);
    const ac = String(r.aircraft_type || "").trim(), reg = String(r.registration || "").trim().replace(/^n\/a$/i, ""), where = String(first(r.location) || "").trim();
    const what = String(r.description || "").replace(/\s+/g, " ").trim();
    // a foreign report (another state's investigation the AAIB publishes) is placed where it happened when the place names a country
    const abroad = type === "foreign-report" ? ccsInText(where + " " + what).filter((c) => c !== "gb") : [];
    out.push({
      title: (ac ? ac + (reg ? " (" + reg + ")" : "") + ": " : "") + (what || r.title || "AAIB report"),
      detail: AAIB_TYPE[type] + " by the UK Air Accidents Investigation Branch, published " + day(r.public_timestamp) + "."
        + (r.date_of_occurrence ? " Occurred " + day(r.date_of_occurrence) + (where ? " at " + where : "") + "." : where ? " Location: " + where + "." : "")
        + (AAIB_CAT[first(r.aircraft_category)] ? " Category: " + AAIB_CAT[first(r.aircraft_category)] + "." : "")
        + " The findings are the AAIB's. Contains public sector information licensed under the Open Government Licence v3.0.",
      date: r.public_timestamp || r.date_of_occurrence || "", url: "https://www.gov.uk" + link,
      sev: type === "special-bulletin" || type === "formal-report" ? 2 : 1, kind: "UK AAIB " + AAIB_TYPE[type].toLowerCase(),
      ccs: abroad.length ? abroad.slice(0, 1) : type === "foreign-report" ? [] : ["gb"],
    });
  }
  return out;
}

feed("aaib-reports", { name: "UK air accident investigation reports (AAIB)", org: "Air Accidents Investigation Branch, UK Department for Transport", cat: "Aviation",
  lic: "Open Government Licence v3.0 (commercial reuse allowed with attribution)", url: "https://www.gov.uk/aaib-reports", everyHours: 6 });
run("aaib-reports", async (g) => {
  const j = await g("https://www.gov.uk/api/search.json?filter_format=aaib_report&order=-public_timestamp&count=60"
    + "&fields=title,link,public_timestamp,description,aircraft_category,date_of_occurrence,location,aircraft_type,registration,report_type", "json", { timeout: 45000 });
  const items = aaibItems(j.results);
  return { items, note: (j.results || []).length + " newest AAIB reports read (" + (j.total || "?") + " in all); " + items.length + " about a single occurrence" };
});

// ---- Australia ATSB (investigation list + each investigation's page) ----
/** Investigation ids (AO-2026-108) linked from an ATSB list page, in page order. */
export function atsbIds(html) {
  return [...new Set([...String(html || "").matchAll(/href="(?:https:\/\/www\.atsb\.gov\.au)?\/investigations\/(ao-\d{4}-\d{2,4})"/gi)].map((m) => m[1].toLowerCase()))];
}
const FIELDS = ["Investigation number", "Occurrence date", "Location", "State", "Report status", "Investigation phase", "Investigation status", "Aviation occurrence category",
  "Occurrence class", "Highest injury level", "Manufacturer", "Model", "Registration", "Aircraft operator", "Sector", "Operation type", "Departure point", "Destination", "Injuries", "Damage"];
// labels on the page that end a field but are not read
const STOPS = ["Occurrence time and timezone", "Anticipated completion", "Investigation type", "Mode of transport", "Aircraft details", "Serial number", "Activity", "Summary", "Safety analysis", "Findings"];
/** One ATSB investigation page -> its labelled fields (from the page text) plus the page title. */
export function atsbCase(html) {
  const h = String(html || "");
  const title = unhtml((h.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "").replace(/\s*\|\s*ATSB\s*$/i, "").trim();
  const text = unhtml(h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " "));
  const f = {};
  const at = text.indexOf("Occurrence summary"), body = at >= 0 ? text.slice(at) : text;
  for (let i = 0; i < FIELDS.length; i++) {
    const k = FIELDS[i], m = new RegExp("\\b" + k + "\\s+(.*?)\\s+(?=" + FIELDS.concat(STOPS).filter((x) => x !== k).join("|") + "|Report an accident|$)").exec(body);
    if (m && m[1] && m[1].length < 200) f[k] = m[1].trim();
  }
  return { title, f };
}
const dmy = (s) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || "").trim()); return m ? m[3] + "-" + m[2] + "-" + m[1] : ""; };
/** An ATSB investigation (id, parsed page) -> one dense item, or null when the page did not parse. */
export function atsbItem(id, c) {
  const f = (c && c.f) || {};
  if (!c || !c.title || !f["Occurrence date"]) return null;
  const where = [f.Location, f.State].filter(Boolean).join(", ");
  const ac = [f.Manufacturer, f.Model].filter(Boolean).join(" "), cls = f["Occurrence class"] || "";
  const injury = f["Highest injury level"] || "";
  // ATSB places most occurrences in Australia; one that names another country (an Australian aircraft abroad) goes there too
  const abroad = f.State ? [] : ccsInText(where).filter((x) => x !== "au");
  return {
    title: c.title,
    detail: "ATSB investigation " + (f["Investigation number"] || id.toUpperCase()) + ". " + [cls && "Class: " + cls, injury && "highest injury: " + injury.toLowerCase(),
      f["Aviation occurrence category"] && "category: " + f["Aviation occurrence category"],
      // the page lists each aircraft's details in turn; with two aircraft the title already names both, so only one aircraft is described
      ac && !(f.Registration && c.title.includes(f.Registration) && (c.title.match(/\b[A-Z0-9]{1,2}-[A-Z0-9]{3,5}\b/g) || []).length > 1) && "aircraft: " + ac + (f.Registration ? " (" + f.Registration + ")" : ""),
      f["Investigation status"] && "status: " + f["Investigation status"].toLowerCase() + (f["Investigation phase"] ? ", " + f["Investigation phase"].toLowerCase() : "")].filter(Boolean).join("; ")
      + ". The findings are the ATSB's; an investigation still open has no finding of cause. Source: Australian Transport Safety Bureau, CC BY 4.0.",
    date: dmy(f["Occurrence date"]), url: "https://www.atsb.gov.au/investigations/" + id,
    sev: /fatal/i.test(injury) || /^accident$/i.test(cls) ? 2 : 1, kind: "ATSB aviation investigation",
    ccs: [...new Set(["au", ...abroad.slice(0, 1)])],
  };
}

feed("atsb-aviation", { name: "Australian aviation safety investigations (ATSB)", org: "Australian Transport Safety Bureau", cat: "Aviation",
  lic: "CC BY 4.0, attribution to the Australian Transport Safety Bureau", url: "https://www.atsb.gov.au/aviation-safety-investigation-australia", everyHours: 6 });
run("atsb-aviation", async (g) => {
  const ids = atsbIds(await g("https://www.atsb.gov.au/investigations?atsb_sort=occurrence_date_desc&transport_mode=607", "text", { timeout: 45000 })).slice(0, 15);
  const items = [];
  let bad = 0;
  for (const id of ids) {
    await sleep(1200);   // one page at a time, gently
    try { const it = atsbItem(id, atsbCase(await g("https://www.atsb.gov.au/investigations/" + id, "text", { timeout: 30000 }))); if (it) items.push(it); else bad++; }
    catch { bad++; }
  }
  if (ids.length && !items.length) throw new Error("no investigation page parsed (" + ids.length + " linked)");
  return { items, note: ids.length + " newest aviation investigations linked; " + items.length + " read" + (bad ? ", " + bad + " not read" : "") };
});
