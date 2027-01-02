// Protected mode's relay (netlify/edge-functions/osap-px.js, assets/osap-protect.js): the outside services OSAP's server may
// fetch for a page in protected mode, so that the service sees OSAP's server instead of the user. Only map tiles, weather,
// place search, routing and the public hazard feeds the app reads itself; never cameras, push, sync relays, the AI model
// download or any address a feed or a user could supply. assets/osap-protect.js keeps the same list (tests/protect_smoke.mjs
// checks they match). A host ending in a dot-less name matches only itself; a leading "." matches that domain's sub-hosts.
// PATHS narrows a shared host (a cloud bucket) to the one bucket the app reads.
import { REPO } from "./repo_home.mjs";

export const PX_HOSTS = [
  // base maps and overlays
  "tile.openstreetmap.org", "tiles.openfreemap.org", "server.arcgisonline.com", "services.arcgisonline.com",
  "clarity.maptiles.arcgis.com", "metadata.maptiles.arcgis.com", "ibasemaps-api.arcgis.com", "basemaps-api.arcgis.com", "ic.imagery1.arcgis.com",
  // the Esri maps drawn from the site's ArcGIS key (assets/osap-sold.js OSAP_ESRI_STYLE / OSAP_ESRI_STATIC): the style, its
  // plain-tile stand-in and the style's sprite on cdn.arcgis.com (missing until 2026-12-20, so in protected mode every Esri
  // map and the Hybrid labels were blank: owner, iPhone Safari, "ESRI maps are not loading")
  "basemapstyles-api.arcgis.com", "static-map-tiles-api.arcgis.com", "cdn.arcgis.com", ".tile.opentopomap.org", "tiles.maps.eox.at",
  "gibs.earthdata.nasa.gov", "cyberjapandata.gsi.go.jp", "service.pdok.nl", "wmts.geo.admin.ch", "data.geopf.fr", "tms-pnoa-ma.idee.es", "mapsneu.wien.gv.at", "wmts.nlsc.gov.tw", "imagery.nationalmap.gov", "s3.amazonaws.com", "storage.googleapis.com",
  "tiles.mapterhorn.com", "download.mapterhorn.com", "nowcoast.noaa.gov",
  // national rain radar networks (assets/osap-weather.js NAT_RADAR)
  "geo.weather.gc.ca", "maps.dwd.de", "openwms.fmi.fi", "geoservices.knmi.nl", "www.jma.go.jp",
  // weather, search, routing, places
  "api.open-meteo.com", "marine-api.open-meteo.com", "air-quality-api.open-meteo.com", "geocoding-api.open-meteo.com",
  "photon.komoot.io", "routing.openstreetmap.de", "valhalla1.openstreetmap.de", "router.project-osrm.org",
  "postpass.geofabrik.de", "overpass-api.de", "maps.mail.ru", "overpass.kumi.systems", "overpass.private.coffee", "query.wikidata.org", "www.wikidata.org",
  // hazard and situation feeds the page reads live
  "earthquake.usgs.gov", "www.gdacs.org", "eonet.gsfc.nasa.gov", "firms.modaps.eosdis.nasa.gov", "api-v3.thaiwater.net",
  "telemetry.dwr.go.th", "gistdaportal.gistda.or.th", "earth-search.aws.element84.com", "date.nager.at",
  // gaps found in the 2026-12-16 user privacy audit: newest-imagery search and tiles (Planetary Computer, NASA CMR), the craft
  // photo picture (Wikimedia), and the live layers read from this repository's live-* branches (air, radiation, aviation weather,
  // drones, picture prints)
  "planetarycomputer.microsoft.com", "cmr.earthdata.nasa.gov", "upload.wikimedia.org", "thumb.wikimedia.org", "raw.githubusercontent.com",
  // tree heights for Terrain analysis (assets/terrain/canopy.js): the Meta / WRI canopy height files, a bucket with no CORS,
  // so every page (not only protected mode) reads them through the relay
  "dataforgood-fb-data.s3.amazonaws.com",
  // Landsat back to 1972 (assets/osap-sat.js): the USGS scene list answers only its own pages, so it is always read through the
  // relay; the pictures only in protected mode
  "landsatlook.usgs.gov",
];
export const PX_PATHS = { "s3.amazonaws.com": "/elevation-tiles-prod/", "storage.googleapis.com": "/global-surface-water/", "maps.mail.ru": "/osm/tools/overpass/", "www.jma.go.jp": "/bosai/jmatile/",
  "planetarycomputer.microsoft.com": "/api/", "cmr.earthdata.nasa.gov": "/search/", "upload.wikimedia.org": "/wikipedia/commons/", "thumb.wikimedia.org": "/wikipedia/commons/",
  "raw.githubusercontent.com": "/" + REPO + "/", "cdn.arcgis.com": "/sharing/rest/content/items/",
  "dataforgood-fb-data.s3.amazonaws.com": "/forests/v1/alsgedi_global_v6_float_epsg4326_v3_10deg/" };

export function pxAllowed(u) {
  let url;
  try { url = new URL(u); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const h = url.hostname.toLowerCase();
  const ok = PX_HOSTS.some((x) => (x[0] === "." ? h.endsWith(x) && h.length > x.length : h === x));
  if (!ok) return false;
  const p = PX_PATHS[h];
  return !p || url.pathname.startsWith(p);
}

// Esri's Basemap Styles and Static Basemap Tiles services check the site's ArcGIS key against the page's address (the key's
// allowed referrers) and answer 401 "Token Invalid" to a request with none, as the relay's are. For Esri hosts only, the relay
// names OSAP's own site (the address the relay itself was asked on), never the user's page, address or anything about them.
export function pxReferer(u, siteOrigin) {
  let h;
  try { h = new URL(u).hostname.toLowerCase(); } catch { return null; }
  if (!/(^|\.)arcgis\.com$/.test(h)) return null;
  try { const o = new URL(siteOrigin); return o.protocol === "https:" ? o.origin + "/" : null; } catch { return null; }
}
