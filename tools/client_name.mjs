// The one place that decides what name OSAP's jobs and relays give the outside sites they read (the User-Agent header).
//
// Default: CLIENT, a plain generic name. It says the request comes from an automated reader and nothing about who runs it. It is
// never a browser's name: a site that refuses CLIENT is left off or falls to its stand-in source, not asked again under a disguise.
// Exception: the services in NAMED_HOSTS ask every automated client to say which project it is; they get NAMED.
// The U.S. SEC asks for a company and a contact address as well: tools/sec_ua.mjs. GitHub's own API, called with this
// repository's token, keeps its job names.
//
// robots.txt: a job that reads a site's rules follows the ones for "*", for CLIENT's name and for OSAP's (isUs below), so a site
// that shut OSAP out by name stays shut under the plain name.
//
// tests/client_name.test.mjs fails when any other file sends a name of its own. Python jobs: tools/client_name.py reads this file.
export const CLIENT = "PublicFeedReader/1.0";
export const NAMED = "AXIOM-OSAP/1.0 (+https://osap.axiom-intelligence-systems.com/)";

// host (it and its sub-hosts) -> why it is told
export const NAMED_HOSTS = {
  "wikipedia.org": "Wikimedia's User-Agent policy asks for the project and a contact",
  "wikidata.org": "Wikimedia's User-Agent policy",
  "wikimedia.org": "Wikimedia's User-Agent policy",
  "openstreetmap.org": "OpenStreetMap's tile and API policies ask for a User-Agent that identifies the application",
  "openstreetmap.de": "OpenStreetMap community server, same rule",
  "overpass-api.de": "OpenStreetMap query server, same rule; generic names get HTTP 406",
  "overpass.kumi.systems": "OpenStreetMap query server, same rule",
  "overpass.private.coffee": "OpenStreetMap query server, same rule",
  "postpass.geofabrik.de": "OpenStreetMap query server, same rule",
  "photon.komoot.io": "OpenStreetMap place search, same rule",
  "api.weather.gov": "The U.S. National Weather Service API requires a User-Agent that identifies the application",
  "api.met.no": "MET Norway's terms require a User-Agent that identifies the application",
  "digitraffic.fi": "Fintraffic asks clients to name themselves (Digitraffic-User)",
  "ais.openwaters.io": "Open Waters: read with OSAP's own token, and permission was asked for in OSAP's name",
  "api.reliefweb.int": "ReliefWeb: the API is used under a registered app name",
};

/** The User-Agent for one address. Anything that is not a web address gets the plain name. */
export function clientFor(url) {
  let h = ""; try { h = new URL(String(url)).hostname.toLowerCase(); } catch (e) { return CLIENT; }
  return Object.keys(NAMED_HOSTS).some((k) => h === k || h.endsWith("." + k)) ? NAMED : CLIENT;
}
/** Does a robots.txt "User-agent:" value speak to this client? */
export const isUs = (v) => v === "*" || /osap|publicfeedreader/i.test(String(v));
