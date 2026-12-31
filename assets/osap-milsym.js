/* AXIOM OSAP: icons for your own map points.
   - A point's icon is one short string kept with the point (localStorage "osap-atak-pts", field "sym"):
       "ms:<20-digit code>"        a military or planning icon. The digits are the MIL-STD-2525D code, kept because KML, ATAK and TAK
                                   exports carry it to other programs; OSAP itself draws a plain picture for all but units (PICS below, pictures
                                   in assets/osap-symbols.js), with the side the user picked as the color of its edge
       "sh:<shape>:<rrggbb>"       a plain shape       "pn:<rrggbb>"  a pin       none: the default marker
       "ic:<icon id>:<rrggbb>"     an icon from one of the marker palettes (assets/osap-icons-cat.js, built by
                                   tools/build_icon_palettes.mjs: incident command, hazards, responders and medical, air
                                   operations, field and navigation, places): its frame drawn in the colour. The colour is
                                   part of the string, so KML and ATAK exports keep it without the palette file.
   - Military units, and the tanks, artillery, missile launchers and air defense weapons units are known by, are drawn as NATO symbols from
     their code by milsymbol (MIT, assets/vendor), with the side, size and headquarters staff in the code (owner 2026-12-29: "Only the
     military specific symbols stay nato style"). Everything else gets a plain picture (owner 2026-12-28: "lets replace all nato
     symbols"), also on points saved with a NATO symbol before. isNato() below is the one place that decides.
   - The picker's Military and plans tab: the side (none unless picked), common icons by group, a search over every function name
     (assets/osap-milsym-cat.js, built by tools/build_milsym_catalog.mjs) and the size of a unit. The other palettes and plain shapes
     and pins are one tab away each (owner 2026-10-31: "more map marker palettes"); recently used icons sit on top.
   - milsymbol loads only when the picker opens or a saved point is a unit; until then, or offline without it, a unit shows its plain
     picture. The function names load only when the picker opens or a saved military icon is named; the palette file loads only when a palette
     tab opens or a stored point uses one of its icons.
   The icon is the analyst's own mark on their own point: it is not a report and nothing is sent anywhere. */
(function () {
  "use strict";
  var W = window, D = document, L = W.L, map = W.__asapMap;
  if (!L || !map) return;
  var mapEl = map.getContainer();
  var LIB = "assets/vendor/milsymbol-3.0.4.js", CAT = "assets/osap-milsym-cat.js", ICONS = "assets/osap-icons-cat.js", K_RECENT = "osap-sym-recent";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* ---------- the military and planning icons ---------- */
  var AFF = [["1", "No side", "#ffffff", ""], ["3", "Friend", "#1d6ff2", "f"], ["6", "Hostile", "#ff1f1f", "h"], ["4", "Neutral", "#2fb344", "n"], ["2", "Assumed friend", "#7cc4ff", "a"], ["5", "Suspect", "#ff9d96", "s"]];
  var ECH = [["11", "Team, crew"], ["12", "Squad"], ["13", "Section"], ["14", "Platoon, detachment"], ["15", "Company, battery, troop"], ["16", "Battalion, squadron"],
    ["17", "Regiment, group"], ["18", "Brigade"], ["21", "Division"], ["22", "Corps"], ["23", "Army"], ["24", "Army group, front"], ["25", "Region, theater"], ["26", "Command"]];
  /* which picture (a key of assets/osap-symbols.js) a code gets: "<symbol set>:<start of its function number>"; the longest start wins */
  var PICS = {};
  ("10:u_unit 10:11=u_hq 10:1101=u_sig 10:1102=u_people 10:1103=u_people 10:1104=u_info 10:1105=u_people 10:1106=u_info 10:1107=u_sig 10:1108=u_sig 10:1109=u_sig 10:1110=u_sig 10:1111=u_sig 10:1112=g_sensor 10:1113=u_space 10:1114=u_sof " +
    "10:1201=u_heli 10:1202=u_airpt 10:1204=u_missile 10:1205=u_tank 10:1206=u_heli 10:1207=u_plane 10:1208=u_plane 10:1211=u_inf 10:1212=u_recon 10:1213=u_recon 10:1214=u_sof 10:1215=u_sniper 10:1216=u_recon 10:1217=u_sof 10:1218=u_sof 10:1219=u_drone 10:1220=u_sof " +
    "10:13=u_art 10:1301=u_ad 10:1306=u_wx 10:1307=u_missile 10:1309=u_map 10:14=u_sec 10:1401=u_cbrn 10:1403=u_mp 10:1404=u_diver 10:1405=u_dog 10:1406=u_eng 10:1407=u_eng 10:1408=u_bomb 10:1409=u_eng 10:1410=i_fire 10:1411=u_map 10:1412=u_mp 10:1413=u_mine 10:1414=u_mine 10:1415=u_mine 10:1416=u_mine 10:1418=u_rescue 10:1419=u_mp 10:1420=u_mp 10:1421=u_map 10:1422=u_ad " +
    "10:15=u_intel 10:1503=u_ew 10:1504=u_ew 10:1505=u_ew 10:1506=u_ew 10:1508=u_jam 10:1512=u_radar 10:16=u_log 10:1601=u_people 10:1603=i_air 10:1604=ms_depot 10:1607=u_money 10:1608=u_law 10:1609=u_people 10:1611=u_maint 10:1613=u_med 10:1614=u_med 10:1615=u_people 10:1616=u_grave 10:1620=g_fuel 10:1623=ms_depot 10:1624=u_people 10:1625=g_fuel 10:1628=u_info 10:1630=i_rail 10:1631=u_church 10:1632=u_people 10:1633=i_port 10:1635=u_info 10:1644=u_med 10:1648=i_watert 10:1649=u_sig 10:1651=u_people 10:1655=u_para " +
    "10:17=u_ship 10:18=u_hq 10:19=a_emerg 10:20=u_mp 10:2008=i_prison 10:2011=u_boat 11:u_people 11:1102=la_gov 11:1103=la_person 11:1104=la_group 11:1105=a_killing 11:1106=a_killing 11:1107=a_crime 11:1108=a_spy 11:1110=g_amb " +
    "15:g_supply 15:11=u_weapon 15:1105=u_ad 15:1106=u_art 15:1107=u_art 15:1108=u_art 15:1109=u_art 15:1110=u_missile 15:1111=u_ad 15:1112=u_missile 15:1113=u_missile 15:1114=u_art 15:1115=u_missile 15:1116=u_missile 15:1117=u_missile 15:12=u_jeep 15:1201=u_tank 15:1202=u_tank 15:1203=u_tank 15:13=u_eng 15:1301=i_bridge 15:1302=i_bridge 15:1303=i_bridge 15:1304=i_bridge 15:1305=i_bridge 15:1306=i_bridge 15:1308=u_dozer 15:1309=u_mine 15:1310=u_mine 15:1311=u_dozer 15:1312=u_tank 15:1313=u_tank 15:1314=u_dozer 15:1315=u_dozer 15:1316=i_ferry " +
    "15:14=u_log 15:1402=g_amb 15:1403=g_amb 15:1404=g_amb 15:1405=u_bus 15:1409=g_fuel 15:1410=i_watert 15:15=i_rail 15:16=u_car 15:1602=u_log 15:1606=u_log 15:1607=u_log 15:17=u_mp 15:18=u_horse 15:19=u_missile 15:2001=u_sig 15:2002=u_bomb 15:2003=u_bomb 15:2004=u_cbrn 15:2005=u_cyber 15:2007=i_gen 15:2008=u_ad 15:2009=u_sig 15:2010=u_radar 15:2011=u_info 15:2013=u_base 15:2015=g_amb 15:21=u_mine 15:2104=u_bomb 15:22=u_radar 15:23=g_amb 15:2302=i_fire 15:24=u_unit 15:25=u_heli " +
    "20:i_gov 20:1101=u_factory 20:1102=ms_depot 20:1103=ms_depot 20:1104=ms_depot 20:1106=u_cbrn 20:1107=u_factory 20:110701=i_bridge 20:1108=u_factory 20:1109=i_govlead 20:1111=u_grave 20:1112=u_ware 20:1113=u_mine 20:1114=u_missile 20:1115=i_nuclear 20:1116=u_mail 20:1117=u_sec 20:1105=u_point 20:1110=u_point 20:1118=u_point 20:1119=u_base 20:1120=u_ware 20:1121=i_police 20:112102=i_customs 20:112103=i_customs 20:112108=i_prison 20:1122=a_emerg 20:112201=i_fire 20:112202=g_amb " +
    "20:12=u_factory 20:1201=u_farm 20:120103=u_shop 20:120107=u_shop 20:1202=u_money 20:1203=u_factory 20:120301=u_cbrn 20:120303=u_shop 20:120304=u_cbrn 20:120305=u_cbrn 20:120309=u_cbrn 20:120310=u_cbrn 20:1204=school 20:1205=i_power 20:120502=i_gen 20:120503=i_natgas 20:120504=i_petrol 20:120505=i_pol 20:120506=i_natgas 20:1206=i_gov 20:1207=+ 20:1208=milbase 20:120801=ms_depot 20:1209=u_mail 20:1210=u_shop 20:121004=u_church 20:1211=u_people 20:1212=i_telecom 20:121201=i_tower 20:121203=i_tower " +
    "20:1213=u_log 20:121301=i_air 20:121302=u_airpt 20:121303=u_bus 20:121304=i_ferry 20:121305=i_heli 20:121306=u_maint 20:121307=i_rail 20:121309=i_port 20:121310=i_port 20:121313=i_tunnel 20:1214=i_watert 20:121402=i_dam 20:121409=i_sewage 20:121410=i_water " +
    "01:u_plane 01:110101=g_amb 01:110102=u_jet 01:110104=u_jet 01:110105=u_jet 01:110130=u_jet 01:110120=u_rescue 01:110125=u_rescue 01:1102=u_heli 01:1103=u_drone 01:1104=u_drone 01:1105=u_balloon 01:1106=u_balloon 01:1107=u_balloon 01:12=u_civair 01:1202=i_heli 01:1203=u_drone 01:1204=u_balloon 01:1205=u_balloon 01:1206=u_balloon 01:1301=u_bomb 02:u_missile 06:u_missile 05:u_sat 05:1100=u_space 05:1102=u_space 05:1103=u_space 05:1104=u_space 05:1105=u_space 05:1116=u_space 05:1119=u_missile 05:1200=u_space 05:1201=u_space 05:1202=u_space 05:1210=u_space 05:13=u_space " +
    "30:u_ship 30:1201=u_carrier 30:1203=u_carrier 30:1204=u_mine 30:1205=u_boat 30:1207=u_drone 30:1208=u_boat 30:1209=u_boat 30:1211=u_radar 30:14=u_boat 30:1401=u_merch 30:1402=u_fish 30:1404=u_sail 30:1407=u_drone 30:15=u_boat 30:16=u_boat 30:17=u_boat 35:u_sub 35:1105=u_diver 35:1203=u_diver 35:1301=u_torp 35:1302=u_bomb 36:u_mine 36:12=u_bomb 36:20=u_wx 36:21=u_diver " +
    "40:a_incident 40:1101=a_crime 40:110101=a_arrest 40:110102=a_arson 40:110104=a_shooting 40:110105=a_drug 40:110108=a_killing 40:110110=a_riot 40:110111=a_bomb 40:110114=a_riot 40:110116=a_robbery 40:110117=a_theft 40:110118=a_theft 40:110119=a_smuggling 40:110120=a_riot 40:110121=a_killing 40:110122=a_sabotage 40:110123=a_suspicious 40:1102=a_bomb 40:110201=a_bombthreat 40:1103=a_ied 40:110304=a_suicide 40:1104=a_shooting 40:110401=a_sniping 40:1105=a_drug 40:110501=a_traffick 40:1106=a_explosion 40:110601=a_grenade 40:110603=a_mine 40:110604=a_mortar 40:110605=a_rocket 40:110606=a_bomb " +
    "40:12=a_disturb 40:1201=a_demo 40:13=a_operation 40:1301=a_patrol 40:1302=u_info 40:1303=a_suspicious 40:1304=u_people 40:1305=a_mine 40:1306=a_spy 40:1307=a_lawenf 40:1310=a_meeting 40:131001=a_election 40:1311=a_raid 40:1312=a_emerg 40:131201=a_evac 40:131202=a_shelter 40:131206=a_shelter 40:131208=a_shelter 40:1313=u_med 40:131304=u_grave 40:1314=a_fire 40:131402=i_fire 40:1315=a_lawenf 40:131502=i_customs 40:131503=i_customs 40:131507=i_police 40:131508=i_prison 40:14=a_fire 40:1403=a_hotspot 40:1408=a_wildfire 40:15=a_hazmat 40:150111=a_radio 40:150113=a_toxic 40:150115=a_uxo " +
    "40:16=a_vehicle 40:1601=a_air 40:1602=a_marine 40:1603=a_rail 40:1605=a_explosion 40:17=a_geo 40:170101=a_quake 40:170102=a_avalanche 40:170103=a_quake 40:170104=a_landslide 40:170105=a_landslide 40:170106=a_volcano 40:170107=a_volcthreat 40:1702=a_hydromet 40:170201=a_drought 40:170202=a_flood 40:170203=a_tsunami 40:1703=a_infest 40:170301=a_bird 40:170303=a_microbe 40:18=la_person 40:1801=u_church 40:1802=u_info " +
    "50:u_ew 51:u_ew 52:u_ew 53:u_ew 54:u_ew 60:u_cyber 60:11=u_malware 60:12=u_malware 60:1302=u_jam 60:1304=u_jam 60:16=u_jam " +
    "25:u_point 25:1303=g_check 25:1305=a_meeting 25:1306=u_rally 25:1308=u_rescue 25:1309=crossing 25:1310=u_radar 25:1311=u_rally 25:1313=g_poi 25:131301=u_missile 25:1314=u_rally 25:1315=g_release 25:1316=g_start 25:1318=g_waypoint 25:1319=airport 25:1320=u_target 25:1321=keyterrain 25:1601=g_op 25:1602=g_op 25:160203=u_cbrn 25:160204=g_sensor 25:160205=u_bunker 25:1603=u_target 25:1604=g_start " +
    "25:18=u_airpt 25:1802=g_comcheck 25:1803=u_rescue 25:1807=u_jet 25:1808=u_radar 25:1809=u_sub 25:1811=g_supply 25:1812=g_fuel 25:1813=u_sub 25:1814=u_jet 25:1815=u_heli 25:1816=u_mine 25:1817=u_mine 25:1819=u_rescue 25:1820=u_drone 25:1821=u_drone 25:1822=u_orbit 25:1823=u_orbit 25:1824=u_orbit 25:1825=u_orbit 25:20=u_ship 25:2101=u_ship 25:2102=u_target 25:2106=a_explosion 25:2107=a_explosion 25:2108=u_target 25:2109=u_target 25:2110=u_torp 25:2111=u_missile 25:2116=u_radar 25:2117=u_sub 25:2128=i_port 25:2129=i_port 25:2131=g_op 25:2132=g_op 25:2133=g_op 25:2135=u_radar 25:2148=g_waypoint 25:2149=u_sub 25:215=u_sub 25:2156=u_ship 25:2157=u_ship 25:2158=u_mine 25:2159=u_boat 25:216=u_ship 25:2163=u_rescue 25:2170=u_sig 25:217=u_route 25:2178=u_point 25:2179=u_point 25:2180=u_rescue 25:2181=u_rescue 25:2182=u_rescue 25:2185=u_rig 25:2186=u_mine 25:2189=u_fish 25:2191=u_boat 25:2192=u_boat " +
    "25:24=u_target 25:2409=u_art 25:25=u_missile 25:2505=u_map 25:27=u_barrier 25:28=u_barrier 25:2802=u_mine 25:2803=u_mine 25:2804=u_mine 25:2805=u_mine 25:2806=u_mine 25:2807=u_bomb 25:2808=u_eng 25:2809=u_bunker 25:2810=u_bunker 25:2811=u_bunker 25:2812=u_bunker 25:2813=a_toxic 25:2814=a_microbe 25:2815=a_radio 25:2816=a_radio 25:2817=a_radio 25:2818=u_cbrn 25:2820=i_tower 25:32=g_supply 25:3201=g_amb 25:320101=g_axp 25:3202=ms_depot 25:3203=ms_depot 25:3204=u_maint 25:3205=g_ccp 25:3206=u_people 25:3207=u_sec 25:3208=u_sec 25:3209=u_log 25:3210=u_maint 25:3211=g_medevac 25:3212=g_fuel 25:3213=g_fuel 25:3214=g_check 25:3215=u_log 25:3216=u_maint 25:321703=g_fuel 25:321705=ms_depot 25:321709=g_fuel 25:321711=ms_depot 25:321714=u_med 25:3218=u_med 25:34=u_target 25:35=u_space")
    .split(" ").forEach(function (t) { var m = /^(\d+):(\d*)=?(.*)$/.exec(t) || /^(\d+):()(.*)$/.exec(t); if (m) PICS[m[1] + ":" + m[2]] = m[3]; });
  /* the picture's key for a function; "+" is the red cross (hospitals keep it, everywhere in OSAP) */
  function picOf(set, ent) {
    for (var n = 6; n >= 0; n--) { var k = PICS[set + ":" + ent.slice(0, n)]; if (k) return k; }
    return "u_point";
  }
  /* drawn NATO style: every land unit, and the weapons units are known by */
  function isNato(set, ent) { return set === "10" || (set === "15" && /^u_(tank|art|missile|ad)$/.test(picOf(set, ent))); }
  /* the icons offered before a search: group, then [set:function, plain name] */
  var COMMON = [
    ["Units", [["10:000000", "Unit"], ["10:110000", "Headquarters"], ["10:121100", "Infantry"], ["10:120500", "Armor, tanks"], ["10:130300", "Artillery"], ["10:130100", "Air defense"], ["10:130700", "Missile unit"], ["10:121300", "Reconnaissance"],
      ["10:121800", "Special operations"], ["10:140700", "Engineers"], ["10:141200", "Military police"], ["10:150000", "Intelligence"], ["10:150500", "Electronic warfare"], ["10:111000", "Signals, radio"], ["10:163600", "Transport, supply"], ["10:161100", "Maintenance"], ["10:161300", "Medical unit"], ["10:140800", "Bomb disposal"]]],
    ["Vehicles and weapons", [["15:120200", "Tank"], ["15:120100", "Armored vehicle"], ["15:140100", "Military vehicle"], ["15:160100", "Car"], ["15:140500", "Bus"], ["15:110900", "Howitzer"], ["15:111600", "Rocket launcher"], ["15:111100", "Air defense missile"], ["15:220300", "Radar"], ["15:110000", "Weapon"], ["15:210100", "Land mine"], ["15:210400", "IED"], ["15:230100", "Ambulance"]]],
    ["Aircraft", [["01:110100", "Military aircraft"], ["01:110104", "Fighter"], ["01:110200", "Helicopter"], ["01:110300", "Drone"], ["01:120100", "Civilian aircraft"], ["01:110500", "Balloon, airship"], ["02:110000", "Missile in flight"], ["05:110700", "Satellite"]]],
    ["Ships", [["30:120000", "Warship"], ["30:120100", "Aircraft carrier"], ["30:120500", "Patrol boat"], ["30:140100", "Merchant ship"], ["30:140200", "Fishing vessel"], ["30:140400", "Sailing boat"], ["35:110100", "Submarine"], ["35:110500", "Diver"], ["36:110000", "Sea mine"]]],
    ["Places", [["20:120802", "Military base"], ["20:121301", "Airport, air base"], ["20:121305", "Helicopter landing site"], ["20:121309", "Port, naval base"], ["20:110300", "Ammunition store"], ["20:111900", "Camp"], ["20:112000", "Warehouse"], ["20:120600", "Government site"], ["20:112107", "Police"], ["20:112201", "Fire station"], ["20:112108", "Prison"], ["20:120402", "School"], ["20:120502", "Power plant"], ["20:120504", "Refinery"], ["20:121202", "Telecoms site"], ["20:121402", "Dam"], ["20:110701", "Bridge"], ["20:120306", "Industrial site"]]],
    ["Plan points", [["25:130300", "Checkpoint"], ["25:131400", "Rally point"], ["25:130500", "Contact point"], ["25:131600", "Start point"], ["25:131500", "Release point"], ["25:131100", "Linkup point"], ["25:131800", "Waypoint"], ["25:160100", "Observation post"], ["25:160300", "Target reference point"], ["25:180100", "Air control point"], ["25:131300", "Point of interest"], ["25:320500", "Casualty collection point"], ["25:321100", "MEDEVAC pick-up"], ["25:321700", "Supply point"], ["25:321300", "Fuel point"]]],
    ["Events", [["40:110400", "Shooting"], ["40:110600", "Explosion"], ["40:110200", "Bombing"], ["40:110605", "Rocket"], ["40:110101", "Arrest"], ["40:120100", "Protest"], ["40:120000", "Unrest"], ["40:140000", "Fire"], ["40:160400", "Road incident"], ["40:160200", "Maritime incident"], ["40:170202", "Flood"], ["40:170103", "Earthquake"], ["40:131000", "Meeting"], ["40:131200", "Emergency"]]]
  ];
  var SHAPES = ["diamond", "square", "circle", "triangle", "pentagon", "hexagon", "star", "cross", "flag"];
  /* "medcross": a red cross inside a dark-outlined square, the map sign for a hospital or aid post (owner 2026-10-29). It is
     drawn inside a frame so it stays a map icon, not the bare protected red cross emblem. Not one of the colour rows. */
  var MEDSHAPES = ["medcross"];
  /* the Medical row above the tabs */
  var MEDICAL = [["sh:medcross:e03131", "Hospital, red cross"], ["ms:10011000001613000000", "Medical unit"], ["ms:10011500002301000000", "Ambulance"], ["ms:10012500003205000000", "Casualty collection point"]];
  var COLOURS = ["15aabf", "1a73e8", "2b8a3e", "f59f00", "e03131", "ae3ec9", "212529", "ffffff"];
  var CNAME = { "15aabf": "teal", "1a73e8": "blue", "2b8a3e": "green", "f59f00": "amber", "e03131": "red", "ae3ec9": "purple", "212529": "black", "ffffff": "white" };

  /* a stored icon string is checked before it is used, so nothing else can reach the page's HTML */
  var RE_MS = /^ms:(\d{20})$/, RE_SH = /^sh:([a-z]+):([0-9a-f]{6})$/, RE_PN = /^pn:([0-9a-f]{6})$/, RE_IC = /^ic:([a-z0-9_-]{1,40}):([0-9a-f]{6})$/;
  function valid(s) {
    if (typeof s !== "string") return false;
    var m; if (RE_MS.test(s) || RE_PN.test(s) || RE_IC.test(s)) return true;
    return !!((m = RE_SH.exec(s)) && (SHAPES.indexOf(m[1]) >= 0 || MEDSHAPES.indexOf(m[1]) >= 0));
  }

  /* ---------- the function names, loaded when they are first needed ---------- */
  var libP = null;
  function inject(src) {
    return new Promise(function (res, rej) {
      var s = D.createElement("script"); s.src = src; s.async = true;
      s.onload = function () { res(); }; s.onerror = function () { rej(new Error("Could not load " + src)); };
      D.head.appendChild(s);
    });
  }
  function load() {
    if (!libP) {
      libP = (W.OSAP_MSCAT ? Promise.resolve() : inject(CAT)).then(function () { if (!W.OSAP_MSCAT) throw new Error("Icon names did not load"); });
      libP.catch(function () { libP = null; });
    }
    return libP;
  }
  function ready() { return !!W.OSAP_MSCAT; }
  /* the NATO drawing library, loaded when the first unit is drawn; then the points and the open picker are drawn again */
  var ntP = null;
  function loadNato() {
    if (!ntP) {
      ntP = (W.ms && W.ms.Symbol ? Promise.resolve() : inject(LIB)).then(function () { if (!W.ms || !W.ms.Symbol) throw new Error("NATO symbols did not load"); });
      ntP.then(function () {
        var A = W.OSAP_ATAK; if (A && A.pts) { A.pts.draw(); A.pts.paint(); }
        if (!pk.hidden) { paintRecent(); paintList(); paintNow(); }
      }, function () { setTimeout(function () { ntP = null; }, 30000); });
    }
    return ntP;
  }
  /* the marker palettes: one data file, loaded on first use */
  var icP = null, icIdx = null;
  function loadIcons() {
    if (!icP) {
      icP = (W.OSAP_ICONS ? Promise.resolve() : inject(ICONS)).then(function () { if (!W.OSAP_ICONS || !W.OSAP_ICONS.i) throw new Error("Marker palettes did not load"); index(); });
      icP.catch(function () { icP = null; });
    }
    return icP;
  }
  function icReady() { if (W.OSAP_ICONS && !icIdx) index(); return !!icIdx; }
  function index() { icIdx = {}; W.OSAP_ICONS.i.forEach(function (r) { icIdx[r[0]] = r; }); }
  function palName(id) { var P = W.OSAP_ICONS && W.OSAP_ICONS.pals || []; for (var i = 0; i < P.length; i++) if (P[i][0] === id) return P[i][1]; return ""; }

  /* ---------- drawing ---------- */
  function sideOf(d) { if (d.substr(4, 2) === "25") return ""; var a = AFF.filter(function (x) { return x[0] === d.charAt(3); })[0]; return a ? a[3] : ""; }
  /* a unit as its NATO symbol, or null while the library is not here (or cannot draw the code) */
  var NC = {};
  function nato(d, px) {
    if (!isNato(d.substr(4, 2), d.substr(10, 6))) return null;
    if (!W.ms || !W.ms.Symbol) { loadNato().catch(function () {}); return null; }
    var k = d + "@" + px;
    if (!(k in NC)) {
      NC[k] = null;
      try {
        var s = new W.ms.Symbol(d, { size: px, outlineWidth: 3, outlineColor: "rgba(255,255,255,.9)" });
        if (s.isValid()) { var z = s.getSize(), a = s.getAnchor(), o = s.getOctagonAnchor(); NC[k] = { html: s.asSVG(), w: Math.ceil(z.width), h: Math.ceil(z.height), ax: Math.round(a.x), ay: Math.round(a.y), cy: Math.round(o.y) }; }
      } catch (e) {}
    }
    return NC[k];
  }
  function msSvg(d, px) {
    var n = nato(d, Math.round(px * 0.7)); if (n) return n.html;
    var k = picOf(d.substr(4, 2), d.substr(10, 6)), S = W.OSAP_SYM;
    if (k === "+") return shapeSvg("medcross", "e03131", px);
    return S && S.d[k] ? S.side(k, sideOf(d)).replace("<svg ", '<svg width="' + px + '" height="' + px + '" aria-hidden="true" ') : "";
  }
  var PATHS = {
    diamond: '<path d="M12 1.5 22.5 12 12 22.5 1.5 12z"/>', square: '<rect x="3" y="3" width="18" height="18"/>', circle: '<circle cx="12" cy="12" r="10"/>',
    triangle: '<path d="M12 2 22.5 21h-21z"/>', pentagon: '<path d="M12 1.5 22.5 9.2 18.5 21.5h-13L1.5 9.2z"/>', hexagon: '<path d="M6.5 2.5h11L23 12l-5.5 9.5h-11L1 12z"/>',
    star: '<path d="m12 1.5 3.1 6.9 7.4.7-5.6 5 1.7 7.4L12 17.7l-6.6 3.8 1.7-7.4-5.6-5 7.4-.7z"/>', cross: '<path d="M8.5 1.5h7v7h7v7h-7v7h-7v-7h-7v-7h7z"/>',
    flag: '<path d="M4 22V2m0 1h15l-3.5 5L19 13H4" stroke-linejoin="round"/>'
  };
  function shapeSvg(shape, col, px) {
    var dark = col === "ffffff" || col === "f59f00" ? "#222" : "#fff";
    if (shape === "medcross") return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '" aria-hidden="true" style="filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.55))"><rect x="1.5" y="1.5" width="21" height="21" rx="3" fill="#fff" stroke="#222" stroke-width="1.8"/><path d="M9.6 4.5h4.8v5.1h5.1v4.8h-5.1v5.1H9.6v-5.1H4.5V9.6h5.1z" fill="#' + col + '"/></svg>';
    var inner = shape === "flag" ? '<path d="M4 3h15l-3.5 5L19 13H4z" fill="#' + col + '" stroke="' + dark + '" stroke-width="1.6"/><path d="M4 22V2" stroke="' + dark + '" stroke-width="2.4" stroke-linecap="round"/>'
      : '<g fill="#' + col + '" stroke="' + dark + '" stroke-width="1.8">' + PATHS[shape] + "</g>";
    return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '" aria-hidden="true" style="filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.55))">' + inner + "</svg>";
  }
  function pinSvg(col, px) {
    var dark = col === "ffffff" || col === "f59f00" ? "#222" : "#fff";
    return '<svg viewBox="0 0 24 32" width="' + Math.round(px * 0.75) + '" height="' + px + '" aria-hidden="true" style="filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.55))"><path d="M12 31s10-11.2 10-19A10 10 0 0 0 2 12c0 7.8 10 19 10 19z" fill="#' + col + '" stroke="' + dark + '" stroke-width="1.8"/><circle cx="12" cy="12" r="3.6" fill="' + dark + '"/></svg>';
  }
  /* a palette icon: the picture (a public-domain glyph or OSAP's own letters) inside its frame, in the chosen colour */
  function glyph(ref, x, y, sz, fill) {
    var g = W.OSAP_ICONS.g[ref]; if (!g) return "";
    return '<svg x="' + x + '" y="' + y + '" width="' + sz + '" height="' + sz + '" viewBox="' + esc(g[0]) + '"><g fill="' + fill + '">' + g[1].map(function (d) { return '<path d="' + esc(d) + '"/>'; }).join("") + "</g></svg>";
  }
  function letters(txt, avail, maxF, fill) {
    var n = txt.length, fs = Math.max(6.5, Math.min(maxF, avail / (n * 0.62))), wide = n * fs * 0.62 > avail;
    return '<text x="12" y="12.3" text-anchor="middle" dominant-baseline="central" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="' + fs.toFixed(1) + '" fill="' + fill + '"' +
      (wide ? ' textLength="' + avail + '" lengthAdjust="spacingAndGlyphs"' : "") + ">" + esc(txt) + "</text>";
  }
  function icSvg(r, col, px) {
    var fr = r[3], art = r[5], c = "#" + col, light = col === "ffffff" || col === "f2c200" || col === "f59f00", on = light ? "#222" : "#fff", body, inner, box, maxF, avail;
    if (fr === "d") { body = '<path d="M12 .8 23.2 12 12 23.2 .8 12z" fill="#fff" stroke="' + c + '" stroke-width="2" stroke-linejoin="round"/>'; inner = c; box = [6.5, 6.5, 11]; maxF = 7.5; avail = 12.5; }
    else if (fr === "b") { body = '<rect x="1" y="4" width="22" height="16" rx="3" fill="' + c + '" stroke="' + on + '" stroke-width="1.2"/>'; inner = on; box = [6.5, 6.5, 11]; maxF = 10.5; avail = 19.5; }
    else if (fr === "s") { body = '<rect x="2" y="2" width="20" height="20" rx="3" fill="' + c + '" stroke="' + on + '" stroke-width="1.2"/>'; inner = on; box = [6, 6, 12]; maxF = 11; avail = 16.5; }
    else if (fr === "o") { body = '<circle cx="12" cy="12" r="10.6" fill="' + c + '" stroke="' + on + '" stroke-width="1.3"/>'; inner = on; box = [6, 6, 12]; maxF = 10.5; avail = 15; }
    else { body = '<circle cx="12" cy="12" r="10.4" fill="#fff" stroke="' + c + '" stroke-width="2.2"/>'; inner = c; box = [6, 6, 12]; maxF = 10.5; avail = 15; }
    var pic = /^t:/.test(art) ? letters(art.slice(2), avail, maxF, inner) : glyph(art, box[0], box[1], box[2], inner);
    return '<svg viewBox="0 0 24 24" width="' + px + '" height="' + px + '" aria-hidden="true" style="filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.55))">' + body + pic + "</svg>";
  }
  /* -> {html, w, h, ax, ay, cy} for the map marker (cy: the middle of the frame, where the name label sits), or null when the point keeps the default marker (or its palette is not here yet) */
  function draw(sym, size) {
    if (!valid(sym)) return null;
    var px = size || 24, m;
    if ((m = RE_MS.exec(sym))) { var nt = nato(m[1], px); if (nt) return nt; var mp = Math.round(px * 1.35), mh = msSvg(m[1], mp); return mh ? { html: mh, w: mp, h: mp, ax: mp / 2, ay: mp / 2, cy: mp / 2 } : null; }
    if ((m = RE_IC.exec(sym))) {
      if (!icReady()) { needIcons(); return null; }
      var ir = icIdx[m[1]], ip = px + 6;
      /* an icon this copy of OSAP does not know (a newer palette): keep the colour as a plain circle */
      return { html: ir ? icSvg(ir, m[2], ip) : shapeSvg("circle", m[2], ip - 4), w: ip, h: ip, ax: ip / 2, ay: ip / 2, cy: ip / 2 };
    }
    if ((m = RE_PN.exec(sym))) return { html: pinSvg(m[1], px + 4), w: Math.round((px + 4) * 0.75), h: px + 4, ax: Math.round((px + 4) * 0.375), ay: px + 3, cy: Math.round((px + 4) * 0.375) };
    m = RE_SH.exec(sym); return { html: shapeSvg(m[1], m[2], px - 2), w: px - 2, h: px - 2, ax: (px - 2) / 2, ay: (px - 2) / 2, cy: (px - 2) / 2 };
  }
  /* a saved military icon is being named but the names are not here: load them once, then say it again */
  var needing = false;
  function need() {
    if (needing || ready()) return; needing = true;
    load().then(function () { var A = W.OSAP_ATAK; if (A && A.pts) A.pts.paint(); }, function () {}).then(function () { needing = false; });
  }

  var needingIc = false;
  function needIcons() {
    if (needingIc) return; needingIc = true;
    loadIcons().then(function () { var A = W.OSAP_ATAK; if (A && A.pts) { A.pts.draw(); A.pts.paint(); } }, function () {}).then(function () { needingIc = false; });
  }

  /* plain words for a stored icon, for the popup and the editor */
  function findFn(set, ent) { var C = W.OSAP_MSCAT, a = C && C.e[set] || []; for (var i = 0; i < a.length; i++) if (a[i][0] === ent) return a[i]; return null; }
  function findIn(list, code) { for (var i = 0; i < list.length; i++) if (list[i][0] === code) return list[i][1]; return ""; }
  function label(sym) {
    if (!valid(sym)) return "Default marker";
    var m;
    if ((m = RE_PN.exec(sym))) return "Pin, " + (CNAME[m[1]] || "#" + m[1]);
    if ((m = RE_IC.exec(sym))) { var ir = icReady() && icIdx[m[1]]; return ir ? ir[2] + " (" + palName(ir[1]) + ")" : "Palette icon"; }
    if ((m = RE_SH.exec(sym)) && m[1] === "medcross") return "Hospital, red cross";
    if (m) return m[1].charAt(0).toUpperCase() + m[1].slice(1) + ", " + (CNAME[m[2]] || "#" + m[2]);
    var d = RE_MS.exec(sym)[1], set = d.substr(4, 2), ent = d.substr(10, 6), out = [], S = W.OSAP_SYM, k = picOf(set, ent);
    var f = findFn(set, ent), a = AFF.filter(function (x) { return x[0] === d.charAt(3); })[0], e = set === "10" || set === "11" ? findIn(ECH, d.substr(8, 2)) : "";
    if (!ready()) need();
    out.push(common(set, ent) || (f ? fnName(f[1]) : k === "+" ? "Hospital" : S && S.m[k] ? S.m[k][0] : "Map icon"));
    if (e) out.push(e);
    if (a && a[3] && set !== "25") out.push(a[1].toLowerCase() + " (your mark)");
    if (d.charAt(6) === "1") out.push("planned");
    return out.join(" · ");
  }
  function common(set, ent) { var c = set + ":" + ent; for (var i = 0; i < COMMON.length; i++) for (var j = 0; j < COMMON[i][1].length; j++) if (COMMON[i][1][j][0] === c) return COMMON[i][1][j][1]; return ""; }
  /* the standard's names, without its supply-class owners */
  function fnName(n) { return n.replace(/^(NATO|US) (Supply )?Class - ALL/, "All supply classes").replace(/^(NATO|US|Allied Command Operations NATO) (?=(Multiple )?(Supply )?Class)/, "").replace(/\u2013/g, "-"); }

  /* ---------- recently used ---------- */
  function recent() { try { var a = JSON.parse(lsGet(K_RECENT) || "[]"); return Array.isArray(a) ? a.filter(valid).slice(0, 12) : []; } catch (e) { return []; } }
  function remember(sym) { if (!valid(sym)) return; var a = recent().filter(function (x) { return x !== sym; }); a.unshift(sym); lsSet(K_RECENT, JSON.stringify(a.slice(0, 12))); }

  /* ---------- the picker: a sheet over the point editor ---------- */
  /* the palettes, one tab each: military and plans, the icon palettes (assets/osap-icons-cat.js) and plain shapes and pins */
  var TABS = [["mil", "Military and plans", "Units, vehicles, aircraft, ships, places, plan points and events, with a side if you want one"],
    ["p:inc", "Incident command", "Command posts, staging, bases and work areas (ICS terms)"], ["p:haz", "Hazards", "Explosive, CBRN, fire, weather and ground hazards, spill actions"],
    ["p:resp", "Responders and medical", "Medical, fire, police, rescue and people"], ["p:air", "Air operations", "Landing and drop zones, aircraft and airspace"],
    ["p:nav", "Field and navigation", "Waypoints, rendezvous, observation and terrain"], ["p:osm", "Places (OSM)", "Map icons for places and features, by theme (OpenStreetMap style)"],
    ["shp", "Shapes and pins", "Plain shapes and pins in eight colors"]];
  var pk = D.createElement("aside"); pk.id = "ms-pick"; pk.className = "leaflet-control"; pk.hidden = true;
  pk.setAttribute("role", "dialog"); pk.setAttribute("aria-label", "Select an icon");
  pk.innerHTML = '<div class="ms-h"><button type="button" class="ms-back" data-mk="back" aria-label="Back to the point">‹ <span class="ms-pn">Point</span></button><h2>Select an icon</h2></div>' +
    '<div class="ms-b"><div class="ms-quick"></div><div class="ms-rec"></div>' +
    '<div class="ms-tabs" role="tablist" aria-label="Marker palettes">' + TABS.map(function (t) { return '<button type="button" role="tab" data-tab="' + t[0] + '" title="' + esc(t[2]) + '">' + esc(t[1]) + "</button>"; }).join("") + "</div>" +
    '<div class="ms-mil"></div><div class="ms-pal" hidden></div><div class="ms-shp" hidden></div></div>' +
    '<div class="ms-foot"><div class="ms-now"></div><button type="button" class="pt-btn pri" data-mk="use">Use this icon</button></div>';
  L.DomEvent.disableClickPropagation(pk); L.DomEvent.disableScrollPropagation(pk);
  var st = { cb: null, tab: "mil", pal: "inc", col: "", pq: "", pshown: 240, id: "1", set: "10", ent: "000000", ech: "00", hq: "0", m1: "00", m2: "00", plan: false, q: "", shown: 60 };
  function sidc() { return "100" + (st.set === "25" ? "1" : st.id) + st.set + (st.plan ? "1" : "0") + st.hq + st.ech + st.ent + st.m1 + st.m2; }
  function tile(sym, title, pressed, attr) {
    var r = draw(sym, 22), inner = r ? r.html : '<span class="ms-def"></span>';
    return '<button type="button" class="ms-t" ' + attr + ' title="' + esc(title) + '" aria-label="' + esc(title) + '"' + (pressed ? ' aria-pressed="true"' : "") + ">" + inner + "</button>";
  }
  function paintRecent() {
    var a = recent(), el = pk.querySelector(".ms-rec");
    if (!icReady() && a.some(function (s) { return RE_IC.test(s); })) loadIcons().then(function () { if (!pk.hidden) paintRecent(); }, function () {});
    pk.querySelector(".ms-quick").innerHTML = '<h3>Medical</h3><div class="ms-row ms-med">' + MEDICAL.map(function (x) { return tile(x[0], x[1], x[0] === st.cur, 'data-sym="' + x[0] + '"'); }).join("") + "</div>";
    el.innerHTML = a.length ? '<h3>Recently used</h3><div class="ms-row">' + a.map(function (s) { return tile(s, label(s), false, 'data-sym="' + esc(s) + '"'); }).join("") + "</div>" : "";
  }
  function selectOpts(list, cur, none) { return (none ? '<option value="' + none[0] + '">' + esc(none[1]) + "</option>" : "") + list.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cur ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join(""); }
  function results() {
    var C = W.OSAP_MSCAT, q = st.q.toLowerCase().split(/\s+/).filter(Boolean), out = [];
    C.order.forEach(function (set) {
      C.e[set].forEach(function (f) {
        if (f[1].charAt(0) === "{") return;
        var hay = (f[1] + " " + common(set, f[0]) + " " + f[2] + " " + C.sets[set][0]).toLowerCase(); for (var i = 0; i < q.length; i++) if (hay.indexOf(q[i]) < 0) return;
        out.push([set, f]);
      });
    });
    function rank(r) { return common(r[0], r[1][0]) ? 0 : r[1][1].toLowerCase().indexOf(q[0]) === 0 ? 1 : 2; }
    return out.map(function (r, i) { return [r, rank(r), i]; }).sort(function (a, b) { return a[1] - b[1] || a[2] - b[2]; }).map(function (x) { return x[0]; });
  }
  function code(set, ent) { return "100" + (set === "25" ? "1" : st.id) + set + "0000" + ent + "0000"; }
  function paintList() {
    var el = pk.querySelector(".ms-list"); if (!el) return;
    var h = "";
    if (!st.q) {
      h = COMMON.map(function (g) {
        return "<h4>" + g[0] + '</h4><div class="ms-cgrid">' + g[1].map(function (x) {
          var p = x[0].split(":"), on = p[0] === st.set && p[1] === st.ent;
          return '<button type="button" class="ms-c" data-fn="' + x[0] + '"' + (on ? ' aria-pressed="true"' : "") + ">" + msSvg(code(p[0], p[1]), 32) + "<span>" + esc(x[1]) + "</span></button>"; }).join("") + "</div>";
      }).join("");
      el.innerHTML = h; return;
    }
    if (!ready()) {
      el.innerHTML = '<p class="obs">Loading the full list of names…</p>';
      load().then(function () { if (!pk.hidden && st.q) paintList(); }, function () { el.innerHTML = '<p class="obs">The full list of names could not be loaded. It needs one download while online. Clear the search to pick from the common icons.</p>'; });
      return;
    }
    var C = W.OSAP_MSCAT, R = results();
    R.slice(0, st.shown).forEach(function (r) {
      var set = r[0], f = r[1], on = set === st.set && f[0] === st.ent;
      h += '<button type="button" class="ms-fn" data-fn="' + set + ":" + f[0] + '"' + (on ? ' aria-pressed="true"' : "") + ">" + msSvg(code(set, f[0]), 32) +
        "<span><b>" + esc(common(set, f[0]) || fnName(f[1])) + "</b><small>" + esc(C.sets[set][0] + (f[2] ? " › " + f[2] : "")) + "</small></span></button>";
    });
    if (!R.length) h = '<p class="obs">No icon matches “' + esc(st.q) + '”. Try fewer words, or another name (for example “infantry”, “radar”, “checkpoint”).</p>';
    if (R.length > st.shown) h += '<button type="button" class="pt-btn ms-more" data-mk="more">Show more (' + (R.length - st.shown) + ")</button>";
    el.innerHTML = h;
  }
  function paintMods() {
    var el = pk.querySelector(".ms-mods"); if (!el) return;
    el.innerHTML = st.set === "10" || st.set === "11" ? '<label class="pt-f"><span>Size of the unit (drawn above the symbol)</span><select data-md="ech">' + selectOpts(ECH, st.ech, ["00", "Not set"]) + "</select></label>" : "";
  }
  function paintNow() {
    var el = pk.querySelector(".ms-now"), use = pk.querySelector('[data-mk="use"]');
    use.hidden = st.tab !== "mil";
    if (st.tab !== "mil") { el.innerHTML = '<span class="obs">' + (st.tab === "shp" ? "Tap a shape or pin to use it." : "Pick a color if you want one, then tap an icon to use it.") + "</span>"; return; }
    var s = "ms:" + sidc(), r = draw(s, 30);
    el.innerHTML = (r ? '<span class="ms-big">' + r.html + "</span>" : "") + '<span class="ms-desc">' + esc(label(s)) + "</span>";
  }
  function paintMil() {
    var el = pk.querySelector(".ms-mil");
    el.innerHTML =
      '<h3>Side (your own mark)</h3><div class="ms-seg" role="radiogroup" aria-label="Side">' + AFF.slice(0, 4).map(function (a) {
        return '<button type="button" role="radio" data-aff="' + a[0] + '" aria-checked="' + (st.id === a[0]) + '"><i style="background:' + a[2] + '"></i>' + a[1] + "</button>"; }).join("") + "</div>" +
      '<input type="search" class="ms-q" placeholder="Search: infantry, radar, checkpoint…" aria-label="Search icons" value="' + esc(st.q) + '">' +
      '<div class="ms-list"></div><div class="ms-mods"></div>';
    paintList(); paintMods(); paintNow();
  }
  function paintShp() {
    pk.querySelector(".ms-shp").innerHTML = '<h3>Shapes</h3>' + COLOURS.map(function (c) {
      return '<div class="ms-row">' + SHAPES.map(function (s) { var k = "sh:" + s + ":" + c; return tile(k, label(k), k === st.cur, 'data-sym="' + k + '"'); }).join("") + "</div>"; }).join("") +
      '<h3>Pins</h3><div class="ms-row">' + COLOURS.map(function (c) { var k = "pn:" + c; return tile(k, label(k), k === st.cur, 'data-sym="' + k + '"'); }).join("") + "</div>" +
      '<h3>Default</h3><div class="ms-row">' + tile("", "Default marker", !st.cur, 'data-sym=""') + "</div>";
  }
  /* ---------- the icon palettes ---------- */
  function icSym(r) { return "ic:" + r[0] + ":" + (st.col || r[4]); }
  function paintPal() {
    var el = pk.querySelector(".ms-pal"), want = st.tab;
    if (!icReady()) {
      el.innerHTML = '<p class="obs ms-load">Loading the marker palettes…</p>';
      loadIcons().then(function () { if (!pk.hidden && st.tab === want) { paintPal(); paintRecent(); } }, function () {
        if (st.tab === want) el.innerHTML = '<p class="obs">The marker palettes could not be loaded. They need one download while online; after that they work offline. Shapes and pins work now.</p>';
      });
      return;
    }
    var T = TABS.filter(function (t) { return t[0] === "p:" + st.pal; })[0];
    el.innerHTML = '<p class="obs ms-pblurb">' + esc(T ? T[2] : "") + "</p>" +
      '<div class="ms-cols" role="radiogroup" aria-label="Color"><button type="button" role="radio" data-col="" aria-checked="' + !st.col + '" title="Each icon\'s own color">Own</button>' +
      COLOURS.map(function (c) { return '<button type="button" role="radio" data-col="' + c + '" aria-checked="' + (st.col === c) + '" title="' + CNAME[c] + '" aria-label="' + CNAME[c] + '"><i style="background:#' + c + '"></i></button>'; }).join("") + "</div>" +
      '<input type="search" class="ms-pq" placeholder="Search every palette: hospital, HLZ, checkpoint…" aria-label="Search the marker palettes" value="' + esc(st.pq) + '">' +
      '<div class="ms-pgrid"></div>';
    paintGrid();
  }
  function palRows() {
    var q = st.pq.toLowerCase().split(/\s+/).filter(Boolean), A = W.OSAP_ICONS.i;
    if (!q.length) return A.filter(function (r) { return r[1] === st.pal; });
    var out = A.filter(function (r) { var hay = (r[2] + " " + r[7] + " " + r[6] + " " + palName(r[1]) + " " + (/^t:/.test(r[5]) ? r[5].slice(2) : "")).toLowerCase(); for (var i = 0; i < q.length; i++) if (hay.indexOf(q[i]) < 0) return false; return true; });
    /* names that start with the first word first, then the palette being looked at */
    return out.map(function (r, i) { return [r, (r[2].toLowerCase().indexOf(q[0]) === 0 ? 0 : 2) + (r[1] === st.pal ? 0 : 1), i]; }).sort(function (a, b) { return a[1] - b[1] || a[2] - b[2]; }).map(function (x) { return x[0]; });
  }
  function paintGrid() {
    var el = pk.querySelector(".ms-pgrid"); if (!el) return;
    var R = palRows(), h = "", last = "", row = [];
    function flush() { if (row.length) h += '<div class="ms-row">' + row.join("") + "</div>"; row = []; }
    R.slice(0, st.pshown).forEach(function (r) {
      var head = st.pq ? palName(r[1]) : r[6];
      if (head !== last) { flush(); h += "<h4>" + esc(head) + "</h4>"; last = head; }
      var k = icSym(r);
      row.push(tile(k, r[2], k === st.cur, 'data-sym="' + esc(k) + '"'));
    });
    flush();
    if (!R.length) h = '<p class="obs">No icon matches “' + esc(st.pq) + '”. Try another word (for example “medical”, “landing”, “fuel”), or the Military and plans tab.</p>';
    if (R.length > st.pshown) h += '<button type="button" class="pt-btn ms-more" data-mk="pmore">Show more (' + (R.length - st.pshown) + ")</button>";
    el.innerHTML = h;
  }
  function tab(t) {
    st.tab = t;
    var pal = /^p:(.+)$/.exec(t);
    if (pal && pal[1] !== st.pal) { st.pal = pal[1]; st.pq = ""; st.pshown = 240; }
    Array.prototype.forEach.call(pk.querySelectorAll("[data-tab]"), function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === t)); });
    pk.querySelector(".ms-mil").hidden = t !== "mil"; pk.querySelector(".ms-shp").hidden = t !== "shp"; pk.querySelector(".ms-pal").hidden = !pal;
    if (t === "mil") paintMil(); else if (pal) paintPal(); else paintShp();
    paintNow();
  }
  function done(sym) {
    var cb = st.cb; close();
    if (sym) remember(sym);
    if (cb) cb(sym);
  }
  /* opens the picker; cb(sym) is called with the chosen icon ("" = default diamond) */
  function pick(cur, name, cb) {
    st.cb = cb; st.cur = valid(cur) ? cur : ""; st.q = ""; st.shown = 60; st.pq = ""; st.pshown = 240; st.col = "";
    var m = RE_MS.exec(st.cur || "");
    if (m) { var d = m[1]; st.id = d.charAt(3) === "0" ? "1" : d.charAt(3); st.set = d.substr(4, 2); st.plan = d.charAt(6) === "1"; st.hq = d.charAt(7); st.ech = d.substr(8, 2); st.ent = d.substr(10, 6); st.m1 = d.substr(16, 2); st.m2 = d.substr(18, 2); }
    pk.querySelector(".ms-pn").textContent = name || "Point";
    pk.hidden = false; paintRecent();
    var ic = RE_IC.exec(st.cur || "");
    if (ic) {
      /* the point already uses a palette icon: open that palette, with its colour picked if it is not the icon's own */
      var openIc = function () { var r = icIdx[ic[1]]; if (r) { st.pal = r[1]; st.col = ic[2] === r[4] ? "" : ic[2]; } tab("p:" + st.pal); };
      if (icReady()) openIc(); else { tab("p:" + st.pal); loadIcons().then(function () { if (!pk.hidden && st.cur === ic[0]) openIc(); }, function () {}); }
    } else tab(st.cur && !m ? "shp" : "mil");
    var f = pk.querySelector(".ms-back"); if (f) f.focus({ preventScroll: true });
  }
  function close() { pk.hidden = true; st.cb = null; }
  var qT = 0;
  var pqT = 0;
  pk.addEventListener("input", function (e) {
    if (e.target.classList.contains("ms-pq")) {
      clearTimeout(pqT); var v = e.target.value;
      pqT = setTimeout(function () { st.pq = v.trim().slice(0, 60); st.pshown = 240; paintGrid(); }, 150);
      return;
    }
    if (!e.target.classList.contains("ms-q")) return;
    clearTimeout(qT); qT = setTimeout(function () {
      st.q = e.target.value.trim().slice(0, 60); st.shown = 60; paintList();
    }, 150);
  });
  pk.addEventListener("change", function (e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-md"); if (!k) return;
    st[k] = e.target.value;
    paintNow();
  });
  pk.addEventListener("click", function (e) {
    var t = e.target, b;
    if ((b = t.closest("[data-sym]"))) { done(b.getAttribute("data-sym")); return; }
    if ((b = t.closest("[data-tab]"))) { tab(b.getAttribute("data-tab")); return; }
    if ((b = t.closest("[data-col]"))) {
      st.col = b.getAttribute("data-col");
      Array.prototype.forEach.call(pk.querySelectorAll("[data-col]"), function (x) { x.setAttribute("aria-checked", String(x === b)); });
      paintGrid(); return;
    }
    if ((b = t.closest("[data-aff]"))) {
      st.id = b.getAttribute("data-aff");
      Array.prototype.forEach.call(pk.querySelectorAll("[data-aff]"), function (x) { x.setAttribute("aria-checked", String(x === b)); });
      paintList(); paintNow(); return;
    }
    if ((b = t.closest("[data-fn]"))) {
      var p = b.getAttribute("data-fn").split(":");
      if (p[0] !== st.set || p[1] !== st.ent) { st.set = p[0]; st.ech = "00"; st.hq = "0"; st.m1 = "00"; st.m2 = "00"; }
      st.ent = p[1];
      Array.prototype.forEach.call(pk.querySelectorAll("[data-fn]"), function (x) { if (x === b) x.setAttribute("aria-pressed", "true"); else x.removeAttribute("aria-pressed"); });
      paintMods(); paintNow(); return;
    }
    if ((b = t.closest("[data-mk]"))) {
      var k = b.getAttribute("data-mk");
      if (k === "back") close();
      else if (k === "use") done("ms:" + sidc());
      else if (k === "more") { st.shown += 120; paintList(); }
      else if (k === "pmore") { st.pshown += 400; paintGrid(); }
    }
  });
  D.addEventListener("keydown", function (e) { if (e.key === "Escape" && !pk.hidden) { e.stopImmediatePropagation(); close(); } }, true);
  W.addEventListener("hashchange", function () { if (!pk.hidden) close(); });

  var css = D.createElement("style");
  css.textContent =
    "#ms-pick{position:absolute;top:0;right:0;bottom:30px;z-index:1006;width:min(400px,94%);display:flex;flex-direction:column;background:var(--surface,#fff);color:var(--ink,#222);box-shadow:-4px 0 18px rgba(0,0,0,.3);font-size:13px}" +
    "#ms-pick[hidden],#ms-pick [hidden]{display:none!important}" +
    "#ms-pick .ms-h{display:flex;align-items:center;gap:8px;padding:6px 10px 6px 4px;border-bottom:1px solid var(--line)}#ms-pick h2{font-size:15px;margin:0;white-space:nowrap}" +
    ".ms-back{border:0;background:none;color:#0b7285;font:600 14px system-ui,-apple-system,sans-serif;min-height:36px;padding:0 8px;cursor:pointer;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    "#ms-pick .ms-b{flex:1;overflow:auto;padding:8px 12px 12px}#ms-pick h3{font-size:12px;margin:10px 0 5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}" +
    "#ms-pick h4{font-size:12px;margin:10px 0 4px;color:var(--muted)}#ms-pick .obs{color:var(--muted);font-size:12px}" +
    ".ms-row{display:flex;flex-wrap:wrap;gap:4px}.ms-t{display:flex;align-items:center;justify-content:center;width:44px;height:44px;padding:2px;border:1px solid transparent;border-radius:6px;background:none;cursor:pointer}" +
    ".ms-t:hover,.ms-fn:hover{background:var(--surface2,#f1f3f5)}.ms-t[aria-pressed=true],.ms-fn[aria-pressed=true]{border-color:#1a73e8;box-shadow:inset 0 0 0 1px #1a73e8}.ms-t svg{max-width:40px;max-height:40px}" +
    ".ms-def{display:block;width:13px;height:13px;background:#15aabf;border:2px solid #fff;transform:rotate(45deg);box-shadow:0 1px 3px rgba(0,0,0,.5)}" +
    ".ms-tabs{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0;padding-bottom:6px;border-bottom:1px solid var(--line)}@media (max-width:700px){.ms-tabs{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}.ms-tabs::-webkit-scrollbar{display:none}.ms-tabs button{white-space:nowrap}}.ms-tabs button{flex:1 0 auto;border:1px solid var(--line);border-radius:16px;background:var(--surface,#fff);color:inherit;font:600 12.5px system-ui,-apple-system,sans-serif;min-height:34px;padding:0 10px;cursor:pointer}.ms-tabs [aria-selected=true]{background:#0b7285;border-color:#0b7285;color:#fff}" +
    ".ms-pblurb{margin:2px 0 6px}.ms-cols{display:flex;gap:3px;margin:0 0 6px}.ms-cols button{flex:1 1 0;display:flex;align-items:center;justify-content:center;min-width:0;min-height:34px;padding:0 4px;border:1px solid var(--line);border-radius:6px;background:var(--surface,#fff);color:inherit;font:600 12px system-ui,-apple-system,sans-serif;cursor:pointer}" +
    ".ms-cols i{width:16px;height:16px;border-radius:50%;border:1px solid #333}.ms-cols [aria-checked=true]{border-color:#0b7285;box-shadow:inset 0 0 0 2px #0b7285}" +
    ".ms-pq{width:100%;box-sizing:border-box;font:inherit;font-size:14px;padding:8px;border:1px solid var(--line);border-radius:6px;background:var(--surface,#fff);color:inherit;margin-bottom:4px}@media (pointer:coarse){.ms-pq{font-size:16px}}" +
    ".ms-seg{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:4px 0 6px}.ms-seg button{display:flex;align-items:center;justify-content:center;gap:5px;min-height:36px;border:1px solid var(--line);border-radius:6px;background:var(--surface,#fff);color:inherit;font:600 12.5px system-ui,-apple-system,sans-serif;cursor:pointer;padding:0 6px}" +
    ".ms-seg i{width:12px;height:12px;border:1px solid #333;border-radius:50%}.ms-seg [aria-checked=true]{background:#0b7285;border-color:#0b7285;color:#fff}" +
    ".ms-cgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:4px}.ms-c{display:flex;flex-direction:column;align-items:center;gap:3px;min-height:64px;padding:5px 2px;border:1px solid transparent;border-radius:6px;background:none;color:inherit;font:11px/1.2 system-ui,-apple-system,sans-serif;text-align:center;cursor:pointer}.ms-c:hover{background:var(--surface2,#f1f3f5)}.ms-c[aria-pressed=true]{border-color:#1a73e8;box-shadow:inset 0 0 0 1px #1a73e8}.ms-c svg{flex:0 0 auto;max-width:48px;max-height:34px}" +
    ".ms-q{width:100%;box-sizing:border-box;font:inherit;font-size:14px;padding:8px;border:1px solid var(--line);border-radius:6px;background:var(--surface,#fff);color:inherit}@media (pointer:coarse){.ms-q,#ms-pick select{font-size:16px}}" +
    ".ms-list{margin-top:4px}.ms-fn{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:3px 6px;border:1px solid transparent;border-radius:6px;background:none;color:inherit;text-align:left;cursor:pointer;font:13px system-ui,-apple-system,sans-serif}" +
    ".ms-fn svg{flex:0 0 auto;max-width:44px;max-height:36px}.ms-fn span{display:flex;flex-direction:column;min-width:0}.ms-fn b{font-weight:600}.ms-fn small{color:var(--muted);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    ".ms-more{width:100%;margin-top:6px}#ms-pick select{width:100%;font:inherit;font-size:14px;padding:6px;border:1px solid var(--line);border-radius:5px;background:var(--surface,#fff);color:inherit}" +
    "#ms-pick .ms-foot{display:flex;align-items:center;gap:8px;padding:8px 12px calc(8px + env(safe-area-inset-bottom));border-top:1px solid var(--line)}.ms-now{flex:1;display:flex;align-items:center;gap:8px;min-width:0}" +
    ".ms-big svg{display:block;max-width:64px;max-height:52px}.ms-desc{display:flex;flex-direction:column;font-size:12px;min-width:0;overflow:hidden}" +
    ".atk-pt.atk-sym i{display:none}.atk-pt.atk-sym svg{position:absolute;left:0;top:0;display:block}" +
    "@media (max-width:700px){#ms-pick{left:0;right:0;top:auto;width:auto;height:86%;border-radius:12px 12px 0 0;box-shadow:0 -4px 18px rgba(0,0,0,.3)}}";
  D.head.appendChild(css);
  mapEl.appendChild(pk);

  W.OSAP_MSYM = { draw: draw, label: label, isNato: isNato, pick: pick, close: close, valid: valid, load: load, loadIcons: loadIcons, recent: recent, picOf: picOf };
})();
