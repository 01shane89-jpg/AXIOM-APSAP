// Radar and land change alerts in Satellite before/after (assets/osap-satradar.js, 4 Dec 2026): CMR and GIBS addresses, orbit
// tracks from granule names, one row per UTC day, GIBS time domains, the before/after pair round a report's day (same track
// preferred for radar), the source a report's words suggest, and the tile plan for a box. Run: node tests/satradar.test.mjs
import { createRequire } from "node:module";
const T = createRequire(import.meta.url)("../assets/osap-satradar.js");
let fails = 0;
function ok(c, m) { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok(same(T.SRC.map((s) => s.id), ["s1", "nisar", "dist", "dswx-s1", "dswx-hls", "nl", "nl-raw", "hls"]), "sources: Sentinel-1 radar, NISAR radar, change alerts, water from radar and optical, night lights (Black Marble, as seen), Landsat + Sentinel-2 (HLS)");
ok(T.cmrUrl("dswx-s1", [1, 2, 3, 4], 0, 864e5).includes("short_name=OPERA_L3_DSWX-S1_V1") && T.tileUrl("dswx-hls", "2026-12-01", 1, 2, 3).includes("/OPERA_L3_Dynamic_Surface_Water_Extent-HLS/default/2026-12-01/GoogleMapsCompatible_Level12/1/2/3.png"), "water maps: CMR collection and GIBS layer");
ok(T.SRC.filter((s) => s.legend).length === 3 && T.srcOf("dswx-s1").legend.some((l) => l[1] === "Open water"), "change alerts and both water maps carry a legend");
ok(T.SRC.every((s) => /^https:\/\//.test(s.link) && s.layer && (s.daily ? !s.short && s.nz === 8 : s.short && s.nz >= 12)), "every source has a GIBS layer, an https info link, and a CMR collection (granule products) or a daily GIBS time domain (night lights, zoom 8)");
const bb = [100.46, 13.71, 100.54, 13.79];
const u = T.cmrUrl("s1", bb, Date.UTC(2026, 9, 1), Date.UTC(2026, 11, 4));
ok(u.startsWith("https://cmr.earthdata.nasa.gov/search/granules.json?short_name=OPERA_L2_RTC-S1_V1&bounding_box=100.46,13.71,100.54,13.79&temporal=2026-10-01T00:00:00Z,2026-12-04T00:00:00Z"), "CMR address: collection, box, period");
ok(!/token|authorization|bearer/i.test(u + T.ddUrl("nisar", 0, 864e5) + T.tileUrl("dist", "2026-12-01", 10, 472, 797)), "no Earthdata token or login in any address the page asks");
ok(T.cmrUrl("nope", bb, 0, 1) === "" && T.cmrUrl("s1", null, 0, 1) === "", "unknown source or no box: no address");
ok(T.ddUrl("nisar", Date.UTC(2026, 8, 1), Date.UTC(2026, 11, 4)) === "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/NISAR_L2_Geocoded_Polarimetric_Covariance/default/GoogleMapsCompatible_Level13/all/2026-09-01--2026-12-04.xml", "GIBS DescribeDomains address for NISAR (Level13)");
ok(T.tileUrl("dist", "2026-12-01", 10, 472, 797) === "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/OPERA_L3_DIST-ALERT-HLS_Color_Index/default/2026-12-01/GoogleMapsCompatible_Level12/10/472/797.png", "GIBS tile address (z/y/x)");

// tracks (real granule names from CMR, 4 Dec 2026, Bangkok)
ok(T.trackOf("s1", "OPERA_L2_RTC-S1_T062-132018-IW2_20261130T230852Z_20261201T110537Z_S1D_30_v1.0") === "T062", "Sentinel-1 RTC track T062");
ok(T.trackOf("nisar", "NISAR_L2_PR_GCOV_037_004_D_082_4005_DHDH_A_20261129T114747_20261129T114822_P05036_N_F_J_001") === "004D", "NISAR track 004 descending (cycle 037 ignored)");
ok(T.trackOf("nisar", "NISAR_L2_PR_GCOV_036_004_D_082_4005_DHDH_A_20261117T114747") === "004D", "the same NISAR track one cycle earlier has the same key");
ok(T.trackOf("dist", "OPERA_L3_DIST-ALERT-HLS_T47PPR_20261201T034119Z") === "" && T.trackOf("s1", "junk") === "", "no track for change alerts or names that do not match");

// days
const E = [
  { title: "OPERA_L2_RTC-S1_T062-132018-IW2_a", time_start: "2026-11-30T23:08:52.000Z" },
  { title: "OPERA_L2_RTC-S1_T062-132019-IW2_b", time_start: "2026-11-30T23:08:55.000Z" },
  { title: "OPERA_L2_RTC-S1_T172-367372-IW2_c", time_start: "2026-11-26T11:28:23.000Z" },
  { title: "OPERA_L2_RTC-S1_T062-132018-IW2_d", time_start: "2026-11-24T23:08:40.000Z" },
  { title: "OPERA_L2_RTC-S1_T172-367372-IW2_e", time_start: "2026-11-14T11:28:23.000Z" },
  { title: "bad", time_start: "not a date" }];
const R = T.daysOf("s1", E);
ok(same(R.map((r) => r.day), ["2026-11-30", "2026-11-26", "2026-11-24", "2026-11-14"]), "one row per UTC day, newest first, bad dates dropped");
ok(R[0].n === 2 && same(R[0].tracks, ["T062"]), "two bursts on one day fold into one row with one track");
ok(same(T.daysOf("s1", null), []), "no entries: no rows");

// GIBS time domains
const dom = T.parseDomain("<Domains><DimensionDomain><Domain>2026-09-01/2026-11-15/P1D,2026-11-17/2026-11-28/P1D,2026-11-30/2026-12-01/P1D</Domain></DimensionDomain></Domains>");
ok(same(dom, [["2026-09-01", "2026-11-15"], ["2026-11-17", "2026-11-28"], ["2026-11-30", "2026-12-01"]]), "DescribeDomains ranges read");
ok(!T.inDomain("2026-11-29", dom) && T.inDomain("2026-11-30", dom) && T.inDomain("2026-11-16", dom) === false, "a day CMR lists but GIBS has not drawn (11-29) is out");
ok(T.parseDomain("<html>error</html>") === null && T.inDomain("2026-11-29", null), "no domain answer: every CMR day is kept");

// before/after
const day = (s) => Date.parse(s + "T12:00:00Z");
let p = T.pickPair(R, NaN, true);
ok(p.after.day === "2026-11-30" && p.before.day === "2026-11-24", "no report: After newest, Before the newest older day on the same track (T062), not the newer T172 day");
p = T.pickPair(R, day("2026-11-25"), true);
ok(p.after.day === "2026-11-26" && p.before.day === "2026-11-14", "report 25 Nov: After the first day from then (26 Nov, T172), Before the last T172 day ahead of it");
p = T.pickPair(R, day("2026-11-25"), false);
ok(p.after.day === "2026-11-26" && p.before.day === "2026-11-24", "change alerts: Before simply the last day ahead of the report day");
p = T.pickPair(R, day("2026-12-03"), true);
ok(p.after.day === "2026-11-30" && p.before.day === "2026-11-24", "report after the newest day: After newest, Before older on the same track");
p = T.pickPair([{ day: "2026-11-30", tracks: ["T062"] }, { day: "2026-11-26", tracks: ["T172"] }], NaN, true);
ok(p.before.day === "2026-11-26", "no same-track day: the newest older day still serves as Before");
ok(same(T.pickPair([], NaN, true), { before: null, after: null }), "no rows: nothing picked");

// words
ok(T.suggestSrc("Wildfire burns 2,000 hectares") === "dist" && T.suggestSrc("Illegal logging and land clearing in the reserve") === "dist" && T.suggestSrc("Landslide buries village") === "dist", "plant-cover loss words: change alerts");
ok(T.suggestSrc("Floods cut the highway") === "dswx-s1" && T.suggestSrc("Flash flood after dam breach") === "dswx-s1" && T.suggestSrc("Villages submerged as river rises") === "dswx-s1", "flood words: the radar water map");
ok(T.suggestSrc("Flood after wildfire burns hillside") === "dswx-s1", "flood words win over fire words");
ok(T.suggestSrc("Air strike on the port") === "s1" && T.suggestSrc("") === "s1", "anything else: Sentinel-1 radar");

// tile plan
const pl = T.plan([100.463, 13.714, 100.537, 13.786], 12, 640);
ok(pl.z === 12 && pl.tiles.length >= 1 && pl.tiles.length <= 36 && pl.w > 150 && pl.h > 150, "8 km box: zoom 12 (the layer's own), " + pl.tiles.length + " tiles, " + pl.w + " x " + pl.h + " px");
ok(pl.tiles.every((t) => t.dx > -256 && t.dy > -256 && t.dx < pl.w && t.dy < pl.h), "every tile overlaps the box");
const big = T.plan([98, 12, 100.5, 14.5], 13, 640);
ok(big.tiles.length <= 36 && big.w >= 300 && big.w <= 1300, "2.5 degree box: " + big.tiles.length + " tiles at zoom " + big.z + ", " + big.w + " px wide");
const n13 = T.plan([100.48, 13.73, 100.52, 13.77], 13, 640);
ok(n13.z === 13, "NISAR goes to zoom 13 on a small box");
const wrap = T.plan([179.9, 0, 180, 0.1], 12, 640);
ok(wrap.tiles.every((t) => t.x >= 0 && t.x < 4096), "tile x stays inside the world at the antimeridian");

// night lights
const nb = T.boxFor("nl", [100.46, 13.71, 100.54, 13.79]);
ok(nb[2] - nb[0] > 0.5 && nb[3] - nb[1] > 0.5 && Math.abs((nb[0] + nb[2]) / 2 - 100.5) < 1e-9, "night lights widen an 8 km box to 60 km round the same middle");
ok(same(T.boxFor("s1", [1, 2, 3, 4]), [1, 2, 3, 4]) && same(T.boxFor("nl", [90, 5, 110, 20]), [90, 5, 110, 20]), "radar boxes and boxes already wide are left alone");
ok(T.tooBigFor("s1", [97, 5, 106, 21]) && !T.tooBigFor("nl", [97, 5, 106, 21]) && T.tooBigFor("nl", [60, 0, 100, 30]), "Thailand's whole map view: too big for 30 m radar, fine for night lights; a 40 degree box too big for both");
const dr = T.dailyRows([["2026-09-01", "2026-11-28"], ["2026-11-30", "2026-12-02"]], Date.UTC(2026, 10, 25), Date.UTC(2026, 11, 3));
ok(same(dr.map((r) => r.day), ["2026-12-02", "2026-12-01", "2026-11-30", "2026-11-28", "2026-11-27", "2026-11-26", "2026-11-25"]), "nightly rows: every night GIBS has in the period, newest first, the gap left out");
ok(same(T.dailyRows(null, 0, 864e5 * 3), []), "no time domain: no nights listed (nothing to guess)");
const np = T.pickPair(dr, Date.parse("2026-11-29T15:00:00Z"), false);
ok(np.after.day === "2026-11-30" && np.before.day === "2026-11-28", "outage on 29 Nov (no picture that night): After 30 Nov, Before 28 Nov");
ok(T.suggestSrc("Blackout hits 5 provinces") === "nl" && T.suggestSrc("Typhoon floods city, 2 million without power") === "nl" && T.suggestSrc("Drone strike: substation hit, load shedding") === "nl", "power-cut words: night lights (before flood words)");
ok(T.tileUrl("nl", "2026-11-30", 8, 120, 200) === "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_GapFilled_BRDF_Corrected_DayNightBand_Radiance/default/2026-11-30/GoogleMapsCompatible_Level8/8/120/200.png", "Black Marble tile address (Level8)");

// HLS
const hu = T.cmrUrl("hls", [100.46, 13.71, 100.54, 13.79], Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 4));
ok(hu.includes("?short_name=HLSL30&short_name=HLSS30&bounding_box="), "HLS asks CMR for both Landsat and Sentinel-2 granules in one search");
ok(T.kindOf("HLS.L30.T47PPR.2026330T033753.v2.0") === "L" && T.kindOf("HLS.S30.T47PPR.2026330T034101.v2.0") === "S" && T.kindOf("OPERA_x") === "", "HLS satellite from the granule name");
ok(T.tileUrl("hls", "2026-11-26", 12, 1, 2, "S").includes("/HLS_S30_Nadir_BRDF_Adjusted_Reflectance/default/2026-11-26/") && T.tileUrl("hls", "2026-11-26", 12, 1, 2, "L").includes("/HLS_L30_") && T.ddUrl("hls", 0, 864e5, "S").includes("/HLS_S30_"), "HLS tiles and dates from the satellite's own GIBS layer");
const HE = [["HLS.S30.T47PPR.2026335T034119.v2.0", "2026-12-01T03:54:28Z", 53], ["HLS.S30.T47PPR.2026332T034151.v2.0", "2026-11-28T03:54:30Z", 25],
  ["HLS.S30.T47PPR.2026330T034101.v2.0", "2026-11-26T03:54:25Z", 9], ["HLS.L30.T47PPR.2026330T033753.v2.0", "2026-11-26T03:37:53Z", 5],
  ["HLS.L30.T47PPR.2026322T033757.v2.0", "2026-11-18T03:37:57Z", 45], ["HLS.S30.T47PPR.2026320T034021.v2.0", "2026-11-16T03:54:23Z", 31], ["HLS.L30.T47PPR.2026314T033754.v2.0", "2026-11-10T03:37:54Z", 2]]
  .map(([title, time_start, cloud_cover]) => ({ title, time_start, cloud_cover }));
const HR = T.daysOf("hls", HE);
ok(same(HR.map((r) => r.day + r.k + r.cloud), ["2026-12-01S53", "2026-11-28S25", "2026-11-26L5", "2026-11-18L45", "2026-11-16S31", "2026-11-10L2"]), "one row a day, the satellite with less cloud (26 Nov: Landsat 5% over Sentinel-2 9%)");
let hp = T.pickPair(HR, NaN, false, true);
ok(hp.after.day === "2026-11-28" && hp.before.day === "2026-11-26", "no report: newest clear day (28 Nov, 25%) over the cloudy newest (1 Dec, 53%), Before the clear day ahead of it");
hp = T.pickPair(HR, Date.parse("2026-11-17T06:00:00Z"), false, true);
ok(hp.after.day === "2026-11-26" && hp.before.day === "2026-11-10", "report 17 Nov: After the first clear day from then (26 Nov, skipping 18 Nov at 45%), Before the last clear day ahead (10 Nov, skipping 16 Nov at 31%)");
hp = T.pickPair([{ day: "2026-12-01", cloud: 80, tracks: [] }, { day: "2026-11-20", cloud: 70, tracks: [] }], NaN, false, true);
ok(hp.after.day === "2026-12-01" && hp.before.day === "2026-11-20", "only cloudy days: still picks the nearest");

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
