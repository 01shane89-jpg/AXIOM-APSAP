// Japan's and Taiwan's weather warnings with the areas they cover (tools/warn_coded.mjs): the agencies' bulletins read, advisories,
// drills and lifted warnings left out, a repeat of a warning kept as one, and the page's file written from the area shapes.
// Run from the repo root: node tests/warn_coded.test.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { settle, jmaKind, jmaBulletin, jmaTitle, jmaRead, jmaInfo, twTime, twAlert, twTitle, ncdr } from "../tools/warn_coded.mjs";
import { buildCoded, writeCoded } from "../tools/warn_areas.mjs";
import { topoGeoms } from "../tools/warn_shapes.mjs";
let bad = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const H = 36e5, T = Date.parse("2026-12-25T00:00:00Z"), JP = JSON.parse(fs.readFileSync("tools/warn_shapes/jp.json", "utf8")), TW = JSON.parse(fs.readFileSync("tools/warn_shapes/tw.json", "utf8"));
const inside = (la, lo, f) => { let c = false; for (let i = 0, k = f.length - 2; i < f.length; k = i, i += 2) if ((f[i] > la) !== (f[k] > la) && lo < (f[k + 1] - f[i + 1]) * (la - f[i]) / (f[k] - f[i]) + f[i + 1]) c = !c; return c; };
const at = (S, la, lo) => Object.keys(S).filter((k) => S[k].r && S[k].r.some((r) => inside(la, lo, r)));

ok(Object.values(JP).filter((a) => a.r).length === 142 && Object.values(TW).length === 368 && [...Object.values(JP), ...Object.values(TW)].every((a) => a.n && (!a.r || (a.r.length && a.r.every((r) => r.length >= 6)))), "every area has a name and a shape");
ok(at(JP, 40.82, 140.74).join() === "020010" && at(JP, 26.21, 127.68).join() === "471010" && at(TW, 25.034, 121.564).join() === "臺北市信義區" && at(TW, 24.43, 118.32).join() === "金門縣金城鎮", "and cities fall in the right one");
const topo = { transform: { scale: [1, 1], translate: [10, 20] }, arcs: [[[0, 0], [2, 0]], [[0, 0], [0, 2], [2, 0], [0, -2]]], objects: { x: { geometries: [{ type: "Polygon", properties: { a: 1 }, arcs: [[0, -2]] }] } } };
ok(JSON.stringify(topoGeoms(topo, "x")[0].geometry.coordinates[0][0]) === "[[10,20],[12,20],[12,22],[10,22],[10,20]]", "shared borders are joined, one of them read backwards");

ok(jmaKind("レベル３高潮警報").en === "Level 3 storm surge warning" && jmaKind("レベル４土砂災害危険警報").rank === 2 && jmaKind("暴風雪特別警報").en === "Snowstorm emergency warning", "warning names in the agency's own English");
ok(!jmaKind("レベル２大雨注意報") && !jmaKind("") && jmaKind("降灰警報").en === "Weather warning", "advisories are not warnings; a hazard not known yet still shows");
const kind = (n, s = "発表", last = "") => `<Kind><Name>${n}</Name><Code>1</Code><Status>${s}</Status>${last ? `<LastKind><Name>${last}</Name></LastKind>` : ""}</Kind>`;
const bul = (areas, { status = "通常", info = "発表", date = "2026-12-25T18:33:00+09:00" } = {}) => `<Report><Control><Title>x</Title><Status>${status}</Status></Control><Head><Title>青森県暴風（雪）警報・注意報</Title><ReportDateTime>${date}</ReportDateTime><InfoType>${info}</InfoType><Headline><Text>警戒してください。</Text></Headline></Head><Body><Warning type="気象警報・注意報（一次細分区域等）">` +
  areas.map(([a, ...k]) => `<Item>${k.join("")}<Area><Name>x</Name><Code>${a}</Code></Area></Item>`).join("") + "</Warning></Body></Report>";
const b = jmaBulletin(bul([["020010", kind("暴風雪警報", "継続")], ["020020", kind("暴風雪警報", "解除")], ["020030", kind("風雪注意報", "発表", "暴風雪警報"), "<Kind><Status>発表警報・注意報はなし</Status></Kind>"]]));
ok(b.on.length === 1 && b.on[0][1] === "020010" && b.text === "警戒してください。", "a lifted warning, and one lowered to an advisory, are over");
ok(!jmaBulletin(bul([], { status: "訓練" })).ok && !jmaBulletin(bul([["020010", kind("暴風雪警報")]], { info: "取消" })).on.length, "drills and withdrawn bulletins raise nothing");
let threw = 0; try { jmaBulletin("<Report><Control><Status>通常</Status></Control><Head/></Report>"); } catch (e) { threw = 1; } ok(threw, "a bulletin in another format is a failure, not an all-clear");
ok(jmaTitle([["暴風雪警報", "020010"], ["暴風雪警報", "020020"]], "020000", JP) === "Snowstorm warning: Tsugaru, Shimokita (Aomori)", "the title names the places in English");

let s = settle({}, { a: 1 }, T, "u1", "d1");
s = settle(s, { a: 1 }, T + 6 * H, "u2", "d2"); ok(s.u === "u1" && s.d === "d1", "a repeat keeps the first issue's link and time");
s = settle(s, { b: 1 }, T + 12 * H, "u3", "d3"); ok(s.u === "u3", "a new area makes it new");
s = settle(s, { a: 1, b: 1 }, T + 18 * H, "u4", "d4"); ok(s.u === "u3", "an area back within a day does not");
s = settle(s, { a: 2 }, T + 19 * H, "u5", "d5"); ok(s.u === "u5", "more severe does");
s = settle(s, { b: 1 }, T + 60 * H, "u6", "d6"); ok(s.u === "u6", "and so does an area back after two days");

const cwd = process.cwd(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "warncoded-")); process.chdir(dir); fs.mkdirSync("data/live", { recursive: true });
const log = console.log, quiet = async (f) => { console.log = () => {}; try { return await f(); } finally { console.log = log; } };
const X = "https://www.data.jma.go.jp/developer/xml/data/", entry = (n) => `<entry><title>t</title><updated>2026-12-25T00:00:00Z</updated><link type="application/xml" href="${X}${n}.xml"/><content type="text">c</content></entry>`;
let files = {}, asked = []; const get = async (u) => { asked.push(u); if (files[u] == null) throw new Error("HTTP 404"); return files[u]; };
const F = "https://www.data.jma.go.jp/developer/xml/feed/";
files[F + "extra.xml"] = [entry("20261225093335_0_VPWW58_020000"), entry("20261225093000_0_VPWW61_020000"), entry("20261225093000_0_VPWW54_020000"), entry("20261225093000_0_VPFJ51_020000"), entry("20261225093000_0_VPFJ50_020000")].join("");
files[F + "extra_l.xml"] = entry("20261224093335_0_VPWW58_020000") + entry("20261224093335_0_VPWW55_471000");
files[X + "20261225093335_0_VPWW58_020000.xml"] = bul([["020010", kind("暴風雪警報")]]);
files[X + "20261224093335_0_VPWW55_471000.xml"] = bul([["471010", kind("レベル４大雨危険警報")]]);
let r = await quiet(() => jmaRead(get, { now: T }));
ok(r.length === 3 && r.filter((i) => i.zones).length === 2 && asked.length === 4, "only the newest bulletin of each hazard and office is read; explanatory bulletins stay listed, once");
ok(r.find((i) => i.zones && i.zones[0] === "471010").severity === "Severe" && !r.find((i) => i.zones && i.zones[0] === "020010").severity, "an urgent warning is marked severe");
ok(new Set(r.map((i) => i.link.split("#")[0])).size === 3, "each has its own address, without the part after #, so none hides another");
ok(r.filter((i) => i.zones).every((i) => i.summary_en === i.title_en && /codes/.test(i.mt) && i.summary) && r.filter((i) => !i.zones).every((i) => !i.mt), "a warning's English comes from its codes, never the translator, which changes place names; the Japanese is kept");
const first = r.find((i) => i.zones && i.zones[0] === "020010").link; asked = [];
files[F + "extra.xml"] = entry("20261225123335_0_VPWW58_020000"); delete files[F + "extra_l.xml"];
r = await quiet(() => jmaRead(get, { now: T + 3 * H })); ok(r.length === 2 && asked.length === 2, "a bulletin that cannot be read leaves the last one standing");
files[X + "20261225123335_0_VPWW58_020000.xml"] = bul([["020010", kind("暴風雪警報", "継続")]]); files[F + "extra_l.xml"] = "";
r = await quiet(() => jmaRead(get, { now: T + 3.5 * H })); ok(r.find((i) => i.zones[0] === "020010").link === first, "it is asked for again, and a repeat keeps its address");
files[F + "extra.xml"] = entry("20261225133335_0_VPWW58_020000"); files[X + "20261225133335_0_VPWW58_020000.xml"] = bul([["020010", "<Kind><Status>発表警報・注意報はなし</Status></Kind>"]]);
r = await quiet(() => jmaRead(get, { now: T + 4 * H })); ok(r.length === 1 && r[0].zones[0] === "471010", "a warning is gone once its office says so");
ok(jmaInfo(Array(20).fill(entry("20261225093000_0_VPFJ51_020000")).join("")).length === 10, "at most ten explanatory bulletins, so they never crowd out the warnings");

ok(twTime("2026/12/25 下午 08:09:00") === Date.parse("2026-12-25T20:09:00+08:00") && twTime("2026/12/26 上午 12:30:00") === Date.parse("2026-12-26T00:30:00+08:00") && twTime("2026/12/26 下午 12:30:00") === Date.parse("2026-12-26T12:30:00+08:00"), "Taiwan's morning and afternoon times");
const area = (n, x = "") => `<area><areaDesc>${n}</areaDesc>${x}</area>`, cap = (refs, infos) => `<alert><references>${refs.map((x) => "a," + x + ",t").join(" ")}</references>${infos.map(([sev, h, ...a]) => `<info><severity>${sev}</severity><headline>${h}</headline>${a.join("")}</info>`).join("")}</alert>`;
let c = twAlert(cap(["p"], [["Moderate", "黃色", area("台北市信義區"), area("嘉義市")], ["Severe", "橙色", area("臺北市 信義區")]]), TW);
ok(c.top === 2 && c.title === "橙色" && c.z["臺北市信義區"] === 2 && c.z["嘉義市東區"] === 1 && c.z["嘉義市西區"] === 1 && Object.keys(c.z).length === 3 && c.r.join() === "p", "townships, a whole county as its townships, and the most severe grade");
c = twAlert(cap([], [["Extreme", "道路封閉", area("台14甲線", "<polygon>24.1,121.2 24.2,121.2 24.2,121.3 24.1,121.2</polygon>"), area("某地", "<circle>23.5,121.5 10</circle>")]]), TW);
ok(c.g.length === 2 && !Object.keys(c.z).length, "an alert that names no township keeps its own shape");
ok(twTitle("陸上強風特報(黃色燈號)", ["臺北市信義區", "臺北市大安區", "嘉義市東區"], TW) === "Strong wind advisory (yellow): Taipei City, Chiayi City" && twTitle("海上陸上颱風警報", [], TW) === "Sea and land typhoon warning" && twTitle("超大豪雨特報", [], TW) === "Extremely torrential rain advisory", "titles in the weather agency's own English, with the counties");
ok(twTitle("省道台14甲線 32K+782~41K+533 道路封閉", [], TW) === "Road closed: Provincial Highway 14A, km 32 to 41" && twTitle("寶山第二水庫(放水至 石井溪)：自由溢流", ["新竹市東區"], TW) === "Reservoir release: Hsinchu City" && twTitle("地震報告", [], TW) === "" && twTitle("解除大雨特報", [], TW) === "", "closed roads and reservoirs in words; anything else is left to the translator");
const N = "https://alerts.ncdr.nat.gov.tw/", te = (id, h, { m = "Alert", over = "2026/12/26 下午 08:00:00", who = "中央氣象署" } = {}) => `<entry><id>${id}</id><title>強風</title><updated>${new Date(T + h * H).toISOString()}</updated><author><name>${who}</name></author><link rel="alternate" href="${N}${id}.cap" /><summary type="html">s</summary><cap:msgType>${m}</cap:msgType><cap:expires>${over}</cap:expires></entry>`;
const xy = area("臺北市信義區"), hl = area("花蓮縣花蓮市"), feed = { url: N + "f" };
files = { [N + "f"]: te("w2", 6, { m: "Update" }) + te("w1", 0) + te("old", -90, { over: "2026/12/22 上午 08:00:00" }) + te("road", 1, { who: "交通部公路局" }) + te("c2", 5, { m: "Cancel", over: "2026/12/25 下午 01:10:00" }) + te("c1", 2),
  [N + "w1.cap"]: cap([], [["Moderate", "h", xy]]), [N + "w2.cap"]: cap(["w1"], [["Moderate", "h", xy]]), [N + "old.cap"]: cap([], [["Severe", "h", xy]]), [N + "road.cap"]: cap([], [["Extreme", "r", hl]]), [N + "c1.cap"]: cap([], [["Severe", "h", xy]]), [N + "c2.cap"]: cap(["c1"], [["Minor", "h", xy]]) }; asked = [];
r = await quiet(() => ncdr(feed, get, { now: T + 7 * H }));
ok(r.length === 2 && r.map((i) => i.title).sort().join() === "h,r", "an alert that is over, replaced or cancelled is left out");
ok(r.find((i) => i.title === "h").link === N + "w1.cap" && r.find((i) => i.title === "h").severity === "Moderate" && r.find((i) => i.title === "r").severity === "", "a repeat keeps the first link; only the weather agency's grades count as severity");
asked = []; files[N + "f"] = te("w3", 12, { m: "Update" }) + files[N + "f"]; files[N + "w3.cap"] = cap(["w2", "w1"], [["Moderate", "h", xy, hl]]);
r = await quiet(() => ncdr(feed, get, { now: T + 13 * H }));
ok(asked.length === 2 && r.length === 2 && r.find((i) => i.title === "h").link === N + "w3.cap", "nothing is read twice, and a wider warning is new");
delete files[N + "w4.cap"]; files[N + "f"] = te("w4", 14) + files[N + "f"]; r = await quiet(() => ncdr(feed, get, { now: T + 15 * H }));
ok(r.length === 3 && r.some((i) => i.title === "強風" && !i.zones.length), "an alert whose file cannot be read is still listed");

const items = [{ title: "原", title_en: "English", summary: "文", summary_en: "", lang: "ja", mt: "untranslated", date: "d", link: "u", severity: "", zones: ["020010", "nope"] }, { title: "a", lang: "zh", zones: [], rings: [[1, 2, 3, 4, 5, 6]] }, { title: "b", zones: ["nope"] }], bc = buildCoded(items, JP, "now");
ok(bc.none === 1 && bc.body.items[0].z.join() === "020010" && bc.body.items[0].o === "原" && bc.body.items[0].m === "untranslated" && bc.body.zones["020010"] && bc.body.items[1].g.length === 1, "the page's file keeps the original words and the shapes used");
await quiet(() => writeCoded("oki", items.slice(0, 1), "now")); const window = {}; new Function("window", fs.readFileSync("data/live/warn-areas/oki.js", "utf8"))(window);
ok(window.ASAP_WARNAREA.oki.items.length === 1 && window.ASAP_WARNAREA.oki.zones["020010"], "and it reads back; Okinawa uses Japan's shapes");
process.chdir(cwd); fs.rmSync(dir, { recursive: true });
console.log(bad ? bad + " failed" : "all passed"); process.exit(bad ? 1 : 0);
