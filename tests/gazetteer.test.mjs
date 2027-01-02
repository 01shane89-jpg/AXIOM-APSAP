// Unit test for tools/gazetteer.mjs placeIn, on a small made-up GeoNames extract (no network).
// Usage: node tests/gazetteer.test.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadGazetteer, placeIn, stripDatelines, addSmallPlaces, metonymOnly, siteMatcher, placeCountry, placeConflictReport, dropMistranslatedPin, PLACE_V } from "../tools/gazetteer.mjs";

// geonameid name ascii alt lat lon class code(7) cc(8) cc2 admin1(10) a2 a3 a4 pop(14) ...
const row = (name, lat, lon, code, cc, a1, pop) => [0, name, name, "", lat, lon, "P", code, cc, "", a1, "", "", "", pop, "", "", "", ""].join("\t");
const cities = [
  row("Hurricane", 37.175, -113.29, "PPL", "US", "UT", 20000),
  row("Honolulu", 21.307, -157.858, "PPLA", "US", "HI", 350000),
  row("Hilo", 19.73, -155.09, "PPL", "US", "HI", 45000),
  row("Salt Lake City", 40.76, -111.89, "PPLA", "US", "UT", 200000),
  row("Paris", 33.66, -95.55, "PPL", "US", "TX", 25000),
  row("Hamilton", -37.78, 175.28, "PPL", "NZ", "E7", 170000),
  row("Hamilton", 43.25, -79.84, "PPL", "CA", "08", 570000),
  row("Victoria", -4.62, 55.45, "PPLC", "SC", "17", 26000),
  row("Houston", 29.76, -95.36, "PPL", "US", "TX", 2300000),
  row("Paris", 48.85, 2.35, "PPLC", "FR", "11", 2100000),
  row("Chicago", 41.85, -87.65, "PPL", "US", "IL", 2700000),
  row("Bangkok", 13.75, 100.5, "PPLC", "TH", "40", 5100000),
  row("Seoul", 37.566, 126.978, "PPLC", "KR", "11", 10000000),
  row("Busan", 35.102, 129.04, "PPLA", "KR", "10", 3400000),
  row("Kramatorsk", 48.72, 37.56, "PPL", "UA", "14", 150000),
  row("Bunia", 1.56, 30.25, "PPLA", "CD", "12", 96000),
  row("Iligan", 8.23, 124.24, "PPL", "PH", "40", 300000),
  row("Toluca", 19.28, -99.66, "PPLA", "MX", "15", 490000),
  // Iran war audit 2026-11-16: government stand-ins, an oil benchmark that is also a town, a country named on its own
  row("Tehran", 35.694, 51.422, "PPLC", "IR", "26", 7000000),
  row("Washington", 38.895, -77.036, "PPLC", "US", "DC", 690000),
  row("Brent", 30.469, -87.236, "PPL", "US", "FL", 27000),
  row("Manama", 26.228, 50.586, "PPLC", "BH", "16", 150000),
  row("Bandar Abbas", 27.186, 56.281, "PPLA", "IR", "11", 530000),
  row("Lincoln", 40.8, -96.667, "PPLA", "US", "NE", 290000),
  row("Riffa", 26.13, 50.555, "PPL", "BH", "17", 110000),
  // Sudan, SITREP 22 Dec 2026: GeoNames' spellings differ from the newsrooms'
  row("Dongola", 19.18, 30.48, "PPLA", "SD", "43", 56000), row("El Obeid", 13.18, 30.22, "PPLA", "SD", "56", 390000),
  row("Al Qadarif", 14.03, 35.38, "PPLA", "SD", "39", 360000), row("Ad-Damazin", 11.79, 34.36, "PPLA", "SD", "42", 186000),
  // Russia–Ukraine tab, 26 Dec 2026: a town that is also a first name, and Russian towns that share a front-line place's name
  row("Vladimir", 56.139, 40.397, "PPLA", "RU", "83", 350000), row("Kirov", 58.6, 49.65, "PPLA", "RU", "33", 460000),
  row("Konstantinovsk", 47.58, 41.1, "PPL", "RU", "61", 18000), row("Rubtsovsk", 51.51, 81.2, "PPL", "RU", "04", 145000),
  row("Kostiantynivka", 48.53, 37.71, "PPL", "UA", "05", 68000),
  row("Kutum", 14.2, 24.67, "PPL", "SD", "55", 35000), row("Al-Junaynah", 13.45, 22.45, "PPLA", "SD", "47", 163000),
].join("\n");
const admin = ["US.UT\tUtah\tUtah\t1", "US.HI\tHawaii\tHawaii\t2", "US.TX\tTexas\tTexas\t3", "US.IL\tIllinois\tIllinois\t4",
  "FR.11\tIle-de-France\tIle-de-France\t5", "TH.40\tBangkok\tBangkok\t6", "KR.11\tSeoul\tSeoul\t7", "KR.10\tBusan\tBusan\t8",
  "UA.14\tDonetsk Oblast\tDonetsk Oblast\t9", "CD.12\tIturi\tIturi\t10", "PH.40\tAgusan del Sur\tAgusan del Sur\t11",
  "MX.15\tMéxico\tMexico\t12", "US.FL\tFlorida\tFlorida\t13", "US.DC\tWashington, D.C.\tWashington, D.C.\t14", "IR.26\tTehran\tTehran\t15", "BH.16\tCapital\tCapital\t16", "BH.17\tSouthern\tSouthern\t17",
  "SD.43\tNorthern State\tNorthern State\t18", "SD.56\tNorth Kordofan\tNorth Kordofan\t19", "SD.39\tAl Qadarif\tAl Qadarif\t20", "SD.42\tBlue Nile\tBlue Nile\t21",
  "SD.55\tNorthern Darfur\tNorthern Darfur\t22", "SD.47\tWestern Darfur\tWestern Darfur\t23"].join("\n");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gz-")), txt = path.join(dir, "cities15000.txt"), zip = path.join(dir, "c.zip");
fs.writeFileSync(txt, cities + "\n");
spawnSync("zip", ["-qj", zip, txt]);
const gz = await loadGazetteer(async (u) => (/cities15000/.test(u) ? fs.readFileSync(zip) : Buffer.from(admin)));

const cases = [
  ["Two civilians killed in drone bombing of Giraf market, Northern Kordofan", "sd", "North Kordofan"],   // was pinned in Northern State
  ["Northern troops advance on the capital", "sd", null],
  ["Flood in Northern State", "sd", "Northern State"],
  ["Nine killed in drone strikes in West Darfur", "sd", "Western Darfur"],
  ["Drone attacks on El Gedaref target SAF HQ", "sd", "Al Qadarif"],
  ["Drone attacks on Dammazin, Karmek and Qisan", "sd", "Ad-Damazin"],
  ["Fighting near El Geneina", "sd", "Al-Junaynah"],
  // Sudan, SITREP 29 Dec 2026: towns GeoNames' lists leave out, in the spellings of the week
  ["Ground attack on Gallabat in Gedaref state and drone bombing of Gedaref and Shawak", "sd", "Gallabat"],
  ["Sudan recalls ambassador to Ethiopia, closes Al-Gallabat crossing", "sd", "Gallabat"],
  ["Drone strikes on Basunda and Doka in Gedaref", "sd", "Basunda"],
  ["Drone attack targets Khashm el-Girba", "sd", "Khashm el Girba"],
  ["Market hit in Um Keddada, North Darfur", "sd", "Umm Keddada"],
  ["Gallabat crossing closed", "et", null],
  ["23 people killed in Ukrainian Armed Forces strike on Lgov", "ru", "Lgov"],
  ["Day of mourning for victims of attack on L'gov in Kursk region", "ru", "Lgov"],
  ["Strike on Lgov", "ua", null],
  // a region spelled like its own country in the local language (México state) is never read for the country's name
  ["Decomisan 620 kilos de cocaína con destino a México", "mx", null],
  ["Balacera en Toluca deja tres heridos, informa México", "mx", "Toluca"],
  ["Hurricane Nolo expected to unleash powerful winds and flash flooding on Hawaii", "us", "Hawaii"],
  ["Hawaii braces for Hurricane Nolo", "us", "Hawaii"],
  ["Flash flood warning for Hilo as Hurricane Nolo nears Hawaii", "us", "Hilo"],
  ["Pope Leo draws 800,000 people to central Paris for open-air Mass", "us", null],
  ["Tornado damage in Paris, Texas", "us", "Paris"],
  ["Hurricane, Utah council votes on water plan", "us", "Utah"],   // "Hurricane" is never read as the town; the state still places it
  ["Texas man arrested in Chicago", "us", "Texas"],
  ["Storms from Texas to Illinois", "us", null],
  ["Record heat in Houston", "us", "Houston"],
  ["Protest in Paris", "fr", "Paris"],
  ["Floods hit Bangkok", "th", "Bangkok"],
  ["More disruption on SH1 near Hamilton after motorcycle crash", "nz", "Hamilton"],   // a bigger Hamilton elsewhere, but under a million
  ["Rerun election count begins in Victoria", "sc", "Victoria"],                       // a capital is not ambiguous against a smaller town
  // a wire dateline is where the reporter filed, not a place the story names
  ["North Korea begins expansion of uranium enrichment facility \n (Seoul = Yonhap) Kang Hun-sang, reporter North Korea's Yongbyon complex", "kr", null],
  ["N. Korea fires missile \n SEOUL, Sept. 30 (Yonhap) -- North Korea fired a ballistic missile", "kr", null],
  ["Typhoon warning \n SEOUL, Sept. 30 (Yonhap) -- Heavy rain hit Busan on Tuesday", "kr", "Busan"],
  ["Ministry rejects claim \n SEOUL, Korea-The foreign ministry rejected the claim", "kr", null],   // "MANILA, Philippines-The": no space either side of the dash
  ["Floods cut road \n SEOUL, Korea-The ministry said Busan was cut off", "kr", "Busan"],
  ["SEOUL -- Flooding closes roads", "kr", null],
  ["Senator seeks shelter subsidy \n SEOUL, Korea - A senator is pushing for a rental subsidy", "kr", null],
  ["Seoul - Busan rail line reopens", "kr", "Seoul"],
  ["Free rides amid strike \n SEOUL, Korea -The ministry deployed buses", "kr", null],   // "-The": no space after the dash                                 // not all capitals: a headline, not a dateline
  ["Coast guard patrols \n MANILA, Philippines-The Department of Foreign Affairs rejected the claim", "ph", null],   // no space either side of the dash
  ["Heavy rain floods roads in Seoul", "kr", "Seoul"],
  // a capital standing for its government is not a place; the same capital as a place still is
  ["Tehran says it hit a US radar in Bahrain", "ir", null],
  ["Explosions heard in Tehran", "ir", "Tehran"],
  ["Washington denies Iran's claim", "us", null],
  ["Tehran warns, then blasts rock Tehran", "ir", "Tehran"],
  ["Oil steadies as Brent crude slips on Bahrain attack", "us", null],
  ["Sirens sound in Riffa", "bh", "Riffa"],
];
let bad = 0;
for (const [t, cc, want] of cases) {
  const r = placeIn(gz, t, [cc]), got = r ? r.name : null;
  const ok = got === want; if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", JSON.stringify(t), "->", got, ok ? "" : "(wanted " + want + ")");
}
// a state's centre is found by its admin-1 code even where a city holds the state's name
const hi = gz.us.regs.get("US.HI"); if (!hi || hi.kind !== "region") bad++;
console.log(hi && hi.kind === "region" ? "ok  " : "FAIL", "state centre by code US.HI ->", hi ? hi.name : null);
// provincial datelines in capitals with the dash straight before the first word are blanked; a hyphenated headline word is not
for (const [t, gone, kept] of [["ILOCOS SUR-A 56-year-old wife died", "ILOCOS", "wife"], ["PAMPANGA-Isang lalaki ang nasawi", "PAMPANGA", "Isang"],
  ["US-China talks resume", null, "US-China"], ["COVID-19 cases rise in Cebu", null, "COVID-19"]]) {
  const out = stripDatelines(t), ok = (!gone || !out.includes(gone)) && out.includes(kept); if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", "dateline", JSON.stringify(t), "->", JSON.stringify(out.trim()));
}

// villages and small towns (cities1000) for the conflict tabs: used only with their region named, or unique and with place words round them
const small = [
  row("Pokrovske", 47.98, 36.23, "PPL", "UA", "14", 9000),
  row("Ivanivka", 49.9, 36.9, "PPL", "UA", "07", 2000), row("Ivanivka", 48.4, 37.9, "PPL", "UA", "14", 1500),
  row("Novoselivka", 48.1, 37.5, "PPL", "UA", "14", 1200), row("Novoselivka", 55.0, 38.0, "PPL", "RU", "47", 1100),
  row("Mambasa", 1.36, 29.05, "PPL", "CD", "12", 9000), row("Bunia", 1.56, 30.25, "PPLA", "CD", "12", 96000),
  row("Hope", 48.0, 37.0, "PPL", "UA", "14", 1000), row("Middle East", 48.2, 37.1, "PPL", "UA", "14", 1000),
  row("Lanao", 48.3, 37.2, "PPL", "UA", "14", 1000), row("Agusan", 8.49, 124.74, "PPL", "PH", "40", 2000), row("Ad-Damazin", 48.5, 37.3, "PPL", "UA", "14", 1000), row("Kyiv", 50.4, 30.5, "PPL", "BY", "01", 1000),
].join("\n");
const stxt = path.join(dir, "cities1000.txt"), szip = path.join(dir, "s.zip");
fs.writeFileSync(stxt, small + "\n"); spawnSync("zip", ["-qj", szip, stxt]);
const nAdded = await addSmallPlaces(gz, ["ua", "cd", "ph"], async () => fs.readFileSync(szip));
console.log(nAdded > 0 ? "ok  " : "FAIL", "small places added:", nAdded); if (!(nAdded > 0)) bad++;
for (const [t, cc, want, prec] of [
  ["Russian strike on Pokrovske kills two", "ua", "Pokrovske", "approx"],
  ["Pokrovske residents prepare for winter", "ua", null],                          // no place words round it, no region: not used
  ["Shelling hits Ivanivka, Donetsk Oblast", "ua", "Ivanivka", "approx"],          // two of the name: the one in the region named
  ["Drone strike in Ivanivka", "ua", null],                                         // two of the name and no region: not used
  ["Attack near Novoselivka", "ua", null],                                          // also a place in another country: not used
  ["77 civilians killed by ADF in Mambasa", "cd", "Mambasa", "approx"],
  ["Clashes in Bunia", "cd", "Bunia", "approx"],                                    // a town is still a town
  ["Strike on Kramatorsk and Pokrovske", "ua", "Kramatorsk", "approx"],            // the first place named wins
  ["Shelling in Donetsk Oblast", "ua", "Donetsk Oblast", "province"],
  ["Hope in Donetsk Oblast fades", "ua", "Donetsk Oblast", "province"],             // a stop word is never a village
  ["Floods hit Bangkok", "th", "Bangkok", "approx"],                                // countries not asked for are unchanged
  ["Oil jumps on Middle East worries", "ua", null],                                 // a name made only of everyday words is never a village
  ["Wanted man killed in a clash in Lanao del Norte", "ua", null],                  // part of a longer name: not the village
  ["RSF drone attacks kill civilians in Ad Damazin", "ua", "Ad-Damazin", "approx"],  // hyphen or space, the same village
  ["3 NPA members surrender after leader killed in Agusan clash", "ph", null],      // the first word of a region's name: not the village
]) {
  const r = placeIn(gz, t, [cc]), got = r ? r.name : null;
  const ok = got === want && (!want || r.prec === prec);
  const latOk = !(want && t.includes("Ivanivka")) || Math.abs(r.lat - 48.4) < 0.01;
  if (!ok || !latOk) bad++;
  console.log(ok && latOk ? "ok  " : "FAIL", "small:", JSON.stringify(t), "->", got, r ? r.prec + " " + r.lat : "");
}
// speed: every village of a big country looked up in thousands of texts takes well under a second (one long pattern took seconds)
{
  const many = []; for (let n = 0; n < 20000; n++) many.push(row("Zyx" + n.toString(36) + "ville", 48, 37, "PPL", "UA", "14", 1000));
  const mtxt = path.join(dir, "cities1000.txt"); fs.writeFileSync(mtxt, many.join("\n") + "\n"); const mzip = path.join(dir, "m.zip"); fs.rmSync(mzip, { force: true }); spawnSync("zip", ["-qj", mzip, mtxt]);
  await addSmallPlaces(gz, ["ua"], async () => fs.readFileSync(mzip));
  const t0 = Date.now(); let hit = 0;
  for (let n = 0; n < 3000; n++) if (placeIn(gz, "Russian drone strike on a village near Kramatorsk kills two, officials say in Zyx" + (n % 20000).toString(36) + "ville " + n, ["ua"])) hit++;
  const ms = Date.now() - t0, ok = ms < 3000 && hit === 3000; if (!ok) bad++;
  console.log(ok ? "ok  " : "FAIL", "small places: 3000 texts against 20,000 villages in", ms, "ms,", hit, "placed");
}

// named sites, the one-country fallback and the placement of a conflict report (refresh_conflicts.mjs)
{
  const site = siteMatcher([{ name: "Jebel Dukhan radar site", lat: 26.03788, lon: 50.54224, aliases: ["Jebel Dukhan", "Jabal ad Dukhan"] },
    { name: "Al Udeid Air Base", lat: 25.12, lon: 51.32, aliases: ["Al Udeid"] }, { name: "No names", lat: 1, lon: 1, aliases: [] }]);
  const conf = { countries: ["ir", "us", "bh", "qa"], parties: ["Iran", "United States", "Israel"] };
  const checks = [
    ["site by alias", site("Satellite image shows radome on Jabal ad-Dukhan"), "Jebel Dukhan radar site", "site"],
    ["first site named wins", site("From Al Udeid to Jebel Dukhan"), "Al Udeid Air Base", "site"],
    ["Qatar's Dukhan is not the Bahrain hill", site("Dukhan Air Base opens to travellers"), null],
    ["a place with no aliases is never matched", site("No names here"), null],
    ["one country named: its capital, rough", placeCountry(gz, "Iran claims drone attack on US base in Bahrain", conf.countries, ["ir", "us", "il"]), "Bahrain", "country"],
    ["two countries named: none", placeCountry(gz, "Bahrain and Qatar condemn attacks", conf.countries, ["ir", "us", "il"]), null],
    ["only warring parties named: none", placeCountry(gz, "Iran and United States trade threats", conf.countries, ["ir", "us", "il"]), null],
  ];
  for (const [label, r, want, prec] of checks) {
    const ok = (r ? r.name : null) === want && (!want || r.prec === prec); if (!ok) bad++;
    console.log(ok ? "ok  " : "FAIL", label, "->", r ? r.name + " " + r.prec : null);
  }
  if (!(metonymOnly("Tehran says it struck", "Tehran") && !metonymOnly("Blasts in Tehran", "Tehran"))) { bad++; console.log("FAIL metonymOnly"); } else console.log("ok   metonymOnly");
  Object.defineProperty(gz, "__small", { value: true, configurable: true });
  const items = [
    // pinned in Washington by an older rule; Washington only stands for the government: re-placed on Bahrain
    [{ title: "Washington says Iran drone attack on Bahrain base failed", geo: { n: "Washington", la: 38.9, lo: -77 }, geo_c: 2 }, "Bahrain", "country"],
    // a town the summary gave (no longer held) is not swapped for the bare country (29 Dec 2026)
    [{ title: "Bahrain says attack repelled near base", geo: { n: "Riffa", la: 26.13, lo: 50.56, p: "approx" }, geo_c: 2 }, "Riffa", "approx"],
    // names the hill: on the site
    [{ title: "Iran claims strike on US radar on Jebel Dukhan", geo_c: 2 }, "Jebel Dukhan radar site", "site"],
    // pinned in Tehran by an older rule, nothing else placed: the stand-in pin is dropped
    [{ title: "Tehran warns of harsher response", geo: { n: "Tehran", la: 35.69, lo: 51.42 }, geo_c: 2 }, null],
    // a pin the news step gave that the new rules do not find, and not a stand-in: kept
    [{ title: "Tanker hit by mine", geo: { n: "Bandar Abbas", la: 27.18, lo: 56.27, p: "approx" }, geo_c: 2 }, "Bandar Abbas", "approx"],
  ];
  for (const [i, want, prec] of items) {
    placeConflictReport(gz, i, conf, site);
    const ok = (i.geo ? i.geo.n : null) === want && (!want || i.geo.p === prec) && i.geo_c === PLACE_V; if (!ok) bad++;
    console.log(ok ? "ok  " : "FAIL", "report:", JSON.stringify(i.title), "->", i.geo ? i.geo.n + " " + i.geo.p : null, "v" + i.geo_c);
  }
  // a weak site (a wide strait) gives way to a town the report names; alone it still places the report
  const site2 = siteMatcher([{ name: "Strait of Hormuz", lat: 26.57, lon: 56.25, aliases: ["Strait of Hormuz"], weak: true }, { name: "Qeshm Island", lat: 26.85, lon: 55.9, aliases: ["Qeshm", "Keshm"] }]);
  const conf2 = { countries: ["ir", "us", "bh"], place_countries: ["ir", "bh"], parties: ["Iran", "United States", "Israel"] };
  for (const [title, want, prec] of [
    ["US strikes boats off Bandar Abbas in the Strait of Hormuz", "Bandar Abbas", "approx"],
    // only the strait is named: unlocated (p "area", a whole area), never a site pin (Claim Trail issue 1, 2026-12-14)
    ["IRGC seizes tanker in the Strait of Hormuz", "Strait of Hormuz", "area"],
    ["Explosions heard on Keshm island", "Qeshm Island", "site"],
    // place_countries: a town in a party's own country (Lincoln, Tucker, Surprise in the US) is not read out of a headline
    ["USS Lincoln heads back to the Gulf as Tucker Carlson warns of a surprise attack", null],
  ]) {
    const i = { title }; placeConflictReport(gz, i, conf2, site2);
    const ok = (i.geo ? i.geo.n : null) === want && (!want || i.geo.p === prec); if (!ok) bad++;
    console.log(ok ? "ok  " : "FAIL", "report:", JSON.stringify(title), "->", i.geo ? i.geo.n + " " + i.geo.p : null);
  }
  // the unlocated placement carries the area's radius and says so; a report pinned on the strait under v4 is re-placed as an area
  {
    const i = { title: "IRGC seizes tanker in the Strait of Hormuz" }; placeConflictReport(gz, i, conf2, site2);
    const ok = i.geo && i.geo.p === "area" && i.geo.b === "area" && i.geo.r === 100 && i.geo.la === 26.57; if (!ok) bad++;
    console.log(ok ? "ok  " : "FAIL", "an area placement has b area and the default 100 km radius", JSON.stringify(i.geo));
    const s3 = siteMatcher([{ name: "Bab el-Mandeb", lat: 12.6, lon: 43.33, aliases: ["Bab el-Mandeb"], weak: true, area_km: 60 }]);
    const r3 = s3.weak("Houthis claim attack on ship in Bab el-Mandeb");
    const ok3 = !s3("Houthis claim attack on ship in Bab el-Mandeb") && r3 && r3.prec === "area" && r3.r === 60 && /unlocated/.test(r3.basis); if (!ok3) bad++;
    console.log(ok3 ? "ok  " : "FAIL", "a weak site is never a strong match; its area keeps its own radius (60 km)");
    const old4 = { title: "IRGC seizes tanker in the Strait of Hormuz", geo: { n: "Strait of Hormuz", la: 26.57, lo: 56.25, p: "site", b: "site" }, geo_c: 4 };
    placeConflictReport(gz, old4, conf2, site2);
    const ok4 = old4.geo.p === "area" && old4.geo_c === PLACE_V && PLACE_V >= 5; if (!ok4) bad++;
    console.log(ok4 ? "ok  " : "FAIL", "a v4 strait site pin is re-placed as unlocated under v" + PLACE_V);
    // "Hormuz" alone is not one of the strait's names: the new rules give nothing, and the old strait pin must not stay a point
    const old5 = { title: "CENTCOM says 4,500 ships have transited Hormuz", geo: { n: "Strait of Hormuz", la: 26.57, lo: 56.25, p: "site", b: "site" }, geo_c: 5 };
    placeConflictReport(gz, old5, conf2, site2);
    const ok5 = old5.geo && old5.geo.p === "area" && old5.geo.r === 100 && old5.geo_c === PLACE_V; if (!ok5) bad++;
    console.log(ok5 ? "ok  " : "FAIL", "a kept older pin on the strait (text says only \"Hormuz\") becomes the unlocated area", JSON.stringify(old5.geo));
    const keep = { title: "Explosion reported", geo: { n: "Qeshm Island", la: 26.85, lo: 55.9, p: "site", b: "site" }, geo_c: 5 };
    placeConflictReport(gz, keep, conf2, site2);
    const ok6 = keep.geo.p === "site" && keep.geo.n === "Qeshm Island"; if (!ok6) bad++;
    console.log(ok6 ? "ok  " : "FAIL", "a kept pin on a real site (Qeshm Island) stays a site");
  }
  // names that are not places, and front-line names that are also Russian towns (SITREP gaps, 20 and 26 Dec 2026)
  {
    const ua = { countries: ["ua", "ru"], parties: ["Ukraine", "Russia"] };
    for (const [title, want, old] of [
      ["Vladimir Putin says ceasefire is holding", null],
      ["Talks in Vladimir Putin's residence", null],
      ["Drones hit a plant in Vladimir", "Vladimir"],
      ["Governor reports drone attack on Vladimir region", "Vladimir"],
      ["Trump welcomes Christmas ceasefire", null, "Vladimir"],            // an old pin read from a summary that is not stored
      ["Fire at a depot in Vladimir after drone attack", "Vladimir", "Vladimir"],
      ["Russian troops advance in the Konstantinovsk direction", "Kostiantynivka", "Konstantinovsk"],
      ["Assault groups liberated Kirov in the DPR", null, "Kirov"],
      ["Troops advance in Rubtsovsk direction", null, "Rubtsovsk"],
      ["Drone attack reported in Kirov", "Kirov"],
      ["Drones hit a chemical plant in Kirov region, east of the front", "Kirov", "Kirov"],
    ]) {
      const i = { title, ...(old ? { geo: { n: old, la: 56, lo: 40, p: "approx" }, geo_c: 7 } : {}) };
      placeConflictReport(gz, i, ua, null);
      const got = i.geo ? i.geo.n : null, ok = got === want; if (!ok) bad++;
      console.log(ok ? "ok  " : "FAIL", "names:", JSON.stringify(title), "->", got);
    }
  }
  // already placed under the current rules: left alone (placement runs once per rule version)
  // 2 Jan 2027: a pin that only a failed machine translation gave ("Lviv" for the Russian town Льгов) goes with it, and the report is placed anew
  {
    const ua = { countries: ["ua", "ru"], parties: ["Russia", "Ukraine"] }, pin = () => ({ n: "Lviv", la: 49.838, lo: 24.023, p: "approx", b: "gazetteer" });
    const was = "The number of victims in the attack on Lviv by Ukrainian Armed Forces rose to 23";
    const a = { title: "Число погибших при атаке ВСУ на Льгов выросло до 23", geo: pin(), geo_c: PLACE_V };
    const b = { title: "Explosions in Lviv", title_en: "Explosions in Lviv", geo: pin(), geo_c: PLACE_V };
    const c = { title: "Взрывы", geo: { ...pin(), b: "site" }, geo_c: PLACE_V };
    const d = { title: "Взрывы", geo: pin(), geo_c: PLACE_V };
    const r = [dropMistranslatedPin(a, was), dropMistranslatedPin(b, was), dropMistranslatedPin(c, was), dropMistranslatedPin(d, "Explosions heard")];
    const stored = { title: a.title, title_en: "The number of victims in the attack by Ukrainian Armed Forces on Lgov rises to 23", geo: pin(), geo_c: 9 };
    placeConflictReport(gz, stored, ua, null);
    const okp = r.join() === "true,false,false,false" && !a.geo && !a.geo_c && b.geo && c.geo && d.geo && stored.geo && stored.geo.n === "Lgov" && stored.geo.lo > 35;
    if (!okp) bad++;
    console.log(okp ? "ok  " : "FAIL", "a pin left by a mistranslated town name is dropped, and a stored one moves to Lgov", r.join(), JSON.stringify(stored.geo));
  }
  const done = { title: "Iran claims strike on US radar on Jebel Dukhan", geo: { n: "Elsewhere", la: 0, lo: 0 }, geo_c: PLACE_V };
  placeConflictReport(gz, done, conf, site);
  const ok = done.geo.n === "Elsewhere"; if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", "a report placed under the current rules is not placed again");
}
process.exit(bad ? 1 : 0);
