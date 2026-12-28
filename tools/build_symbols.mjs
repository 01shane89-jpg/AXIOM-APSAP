// Builds assets/osap-symbols.js: every map icon OSAP draws, as plain SVG strings, so the page loads no icon library.
// Each icon is a picture an ordinary reader knows (a plane, a dam, a police car) in the color of its family. These replaced the
// NATO APP-6 / MIL-STD-2525D symbols (owner 2026-12-28: "lets replace all nato symbols"). The keys are unchanged, so every
// layer, legend and saved item that names a key draws the new picture.
//
//   npm pack @phosphor-icons/core@2.1.1 @mapbox/maki@8.2.0 @rapideditor/temaki@5.13.0   (unpack each)
//   PHOSPHOR=dir MAKI=dir TEMAKI=dir node tools/build_symbols.mjs
//
// Pictures: Phosphor Icons, fill weight (MIT, (c) 2023 Phosphor Icons), Maki (Mapbox, CC0) and Temaki (CC0); a few are OSAP's own.
// Shape rule: a round icon is a place or a thing that is there; a rounded square is something that was reported to have happened.
// Color says what kind of thing it is, never whose side it is on. The one exception is the user's own choice: Country sides
// (assets/osap-sides.js), the link chart and the user's own map points let a user mark something friend, hostile and so on, on their
// device only; the edge of the icon then takes the color of the side the user picked (S.side in the runtime, keys "<key>_<side>").
// Hospitals are not drawn here: they keep the red cross.
import fs from "fs";
import path from "path";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const PH = process.env.PHOSPHOR, MK = process.env.MAKI, TK = process.env.TEMAKI;
if (!PH || !MK || !TK) { console.error("set PHOSPHOR, MAKI and TEMAKI to the unpacked package folders"); process.exit(2); }

// families: [icon color, picture color when it is not white]
const FAM = {
  air: ["#2563eb"], sea: ["#0e7490"], land: ["#57606f"], power: ["#fbbf24", "#1f2328"], fuel: ["#8a4b1d"], water: ["#0891d1"],
  tele: ["#7c3aed"], gov: ["#3b3f8f"], police: ["#1e40af"], fire: ["#dc2626"], prison: ["#4b5563"], school: ["#0f766e"], border: ["#a21caf"],
  mil: ["#4d5d2a"], violence: ["#b91c1c"], crime: ["#86198f"], unrest: ["#c2410c"], burn: ["#ea580c"], hazard: ["#a16207"],
  earth: ["#7c4a21"], weather: ["#0369a1"], health: ["#15803d"], talk: ["#475569"], presence: ["#9d174d"], plan: ["#1f2937"], medical: ["#dc2626"],
  fpA: ["#c62828"], fpE: ["#d9480f"], fpL: ["#a16207"], place: ["#6d4c41"]
};

// OSAP's own pictures, for what the three sets lack: drawn in a 24-unit box, "c" = the picture color
const OWN = {
  tank: '<path fill="c" d="M8 6h6v1.2h8v1.8h-8V11h3.5l2.5 2H3l2-2h2V7a1 1 0 0 1 1-1z"/><path fill="c" fill-rule="evenodd" d="M4.5 13.8h15a3.1 3.1 0 0 1 0 6.2h-15a3.1 3.1 0 0 1 0-6.2zM6 15.8a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z"/>',
  cannon: '<path fill="c" d="M7.2 11.6 19.6 3.4l2 3-10.4 7.4a5 5 0 1 1-4-2.2z"/><path fill="c" d="M12 15.5l9.5 3.2v2.2L11.4 18z"/>',
  submarine: '<path fill="c" d="M11 4h2.6v4H16v3.2h1.4a4.8 4.8 0 0 1 0 9.6H7.6L3 22.6V9.4l4.6 1.8H9.6V8H11z"/>',
  warship: '<path fill="c" d="M11 2h2v3h3v2h-3v2h4v3.2h5.5L19.6 19H4.6L1.5 12.2H7V9h4z"/><path fill="c" d="M2 20.6h20v1.8H2z"/>',
  carrier: '<path fill="c" d="M13.5 4h1.6v2.4H18V10h4.5v3l-3 6H5.5L1.5 13v-3h12z"/><path fill="c" d="M2 20.6h20v1.8H2z"/>',
  satellite: '<g transform="rotate(-45 12 12)"><path fill="c" d="M9 7.5h6v9H9zM.8 8.8h6.6v6.4H.8zM16.6 8.8h6.6v6.4h-6.6z"/><path fill="c" d="M11.2 16h1.6v2.2a3 3 0 0 1 2.4 2.6H8.8a3 3 0 0 1 2.4-2.6z"/></g>',
  radar: '<path fill="c" d="M4.2 3.5a11.5 11.5 0 0 0 14.3 14.3l-3.2-3.2 3-5.2a1.7 1.7 0 1 0-1.7-1.3l-3.8 4z"/><path fill="c" d="M8.4 17.6l3 .9 2 3.5H6.6z"/>',
  seamine: '<circle cx="12" cy="13" r="6.6" fill="c"/><path fill="c" d="M11 2.5h2v5h-2zM2 12h4v2H2zM18 12h4v2h-4zM4.2 6.6 5.6 5.2l3 3L7.2 9.6zM19.8 6.6l-1.4-1.4-3 3 1.4 1.4zM4.2 19.4l1.4 1.4 3-3-1.4-1.4zM19.8 19.4l-1.4 1.4-3-3 1.4-1.4z"/>',
  torpedo: '<path fill="c" d="M4 9h12.5a6 3.4 0 0 1 0 6.6H4l-2.6 2.6V6.4z"/>',
  missile: '<path fill="c" d="M12 1.2c2.2 2 3.2 4.3 3.2 7V15l3.6 3.6V22L15 20.4h-6L5.2 22v-3.4L8.8 15V8.2c0-2.7 1-5 3.2-7z"/>',
  quake: '<path d="M1.5 12h4l2-6 3.2 13L14 4l2.6 11 1.6-3h4.3" fill="none" stroke="c" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>',
  burst: '<path fill="c" d="M12 1.5l2.2 5.4 4.7-3.6-1.3 5.8 5.4.4-4.6 3.1 3.9 4.3-5.8-.6.2 5.7-4-4.1-3.2 4.9-.9-5.7-5.6 1.7 3.4-4.8L1 11.400l5.6-1.500L4.300 4.500l5.300 2.700z"/>',
  flood: '<path fill="c" d="M12 2 3 9.3h2.500V14c1.100 0 1.700-.4 2.300-.8.8-.5 1.700-1 3.200-1s2.400.5 3.200 1c.6.4 1.200.8 2.300.8h2V9.300H21z"/><path d="M2 17.500c1.700 0 2.500-1.300 5-1.300s3.300 1.300 5 1.300 2.500-1.300 5-1.300 3.300 1.300 5 1.300M2 21.700c1.700 0 2.500-1.300 5-1.300s3.300 1.300 5 1.300 2.500-1.300 5-1.300 3.300 1.300 5 1.300" fill="none" stroke="c" stroke-width="2" stroke-linecap="round"/>',
  tsunami: '<path fill="c" d="M2 18c0-9 5.500-15 12.500-15 4.500 0 7 2.600 7.500 5.500-2-1.400-5-1.300-6.300.7-1.500 2.400.3 5.600 4 5.800H22v3z"/><path d="M2 21.500h20" stroke="c" stroke-width="2.200" stroke-linecap="round"/>',
  landslide: '<path fill="c" d="M2 21V5l7 4 4 6 9 3v3z"/><circle cx="13.500" cy="6" r="2.300" fill="c"/><circle cx="18.500" cy="11" r="2.800" fill="c"/>',
  avalanche: '<path fill="c" d="M1.500 21 9 5l4 7 3-3 6.500 12z"/><circle cx="16" cy="4" r="1.800" fill="c"/><circle cx="20.500" cy="7" r="1.500" fill="c"/>',
  mine: '<circle cx="12" cy="14" r="6.500" fill="c"/><path d="M12 7.500V3M5.800 10 3 7M18.200 10 21 7M4 15.500H1.500M22.500 15.500H20" stroke="c" stroke-width="2.300" stroke-linecap="round"/>',
  cuffs: '<circle cx="6.800" cy="14.500" r="4.600" fill="none" stroke="c" stroke-width="2.600"/><circle cx="17.200" cy="14.500" r="4.600" fill="none" stroke="c" stroke-width="2.600"/><path d="M9 8.500 12 6l3 2.500" fill="none" stroke="c" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>',
  gun: '<path fill="c" d="M2 6h19.500v4.500H13l-1 3H8.500L7 20H2.500L4 10.500H2z"/>',
  ballot: '<path fill="c" d="M3 12h3.500v3h11v-3H21v9.500H3z"/><path fill="c" d="M8 2h8v11H8z"/>',
  bolt: '<path fill="c" d="M13.500 1.500 5 13.500h5.500L9 22.500 19 10h-6z"/>'
};

// key: [family, picture, plain-words label, legend group, "e" for something reported to have happened]
// pictures: ph: Phosphor fill, mk: Maki, tk: Temaki, own: above
const DEFS = {
  clash: ["violence", "own:gun", "Armed clash (shooting)", "Incidents", "e"],
  strike: ["violence", "own:burst", "Air or artillery strike (explosion)", "Incidents", "e"],
  landmine: ["violence", "own:mine", "Landmine explosion", "Incidents", "e"],
  standoff: ["violence", "tk:bunker", "Standoff or fortified position (outpost)", "Incidents", "e"],
  occupation: ["violence", "ph:flag-banner", "Territorial control (troops holding ground)", "Incidents", "e"],
  civilian: ["violence", "ph:users-three", "Civilian harm or displacement", "Incidents", "e"],
  maritime: ["sea", "ph:boat", "Maritime incident", "Incidents", "e"],
  diplomatic: ["talk", "ph:handshake", "Diplomatic meeting", "Incidents", "e"],
  milbase: ["mil", "ph:shield-star", "Military base or area", "Places"],
  school: ["school", "ph:graduation-cap", "School", "Places"],
  power: ["power", "own:bolt", "Power site", "Places"],
  govt: ["gov", "ph:bank", "Embassy or government site", "Places"],
  airport: ["air", "ph:airplane-tilt", "Airport or air base", "Places"],
  seaport: ["sea", "ph:anchor", "Seaport or naval base", "Places"],
  ms_air: ["mil", "ph:airplane-tilt", "Military airfield or air base", "Military sites"],
  ms_naval: ["mil", "ph:anchor", "Naval base", "Military sites"],
  ms_depot: ["mil", "ph:warehouse", "Depot, arsenal or ammunition store", "Military sites"],
  crossing: ["border", "tk:passport_checkpoint", "Border crossing (checkpoint)", "Map graphics"],
  keyterrain: ["earth", "ph:mountains", "Key terrain (hill, pass, river, reef); a number is the hill's name", "Map graphics"],
  fp_active: ["fpA", "ph:warning", "Flashpoint: armed incident in the last 90 days", "Map graphics"],
  fp_elevated: ["fpE", "ph:warning", "Flashpoint: incident in 18 months, or troops face to face", "Map graphics"],
  fp_latent: ["fpL", "ph:warning", "Flashpoint: dispute with little recent violence", "Map graphics"],
  pr_site: ["presence", "ph:flag", "Reported occupied or controlled feature", "Reported presence"],
  pr_commerce: ["presence", "ph:briefcase", "Reported foreign-linked business, loan or investment", "Reported presence"],
  pr_telecom: ["presence", "ph:cell-tower", "Reported foreign-linked telecoms site", "Reported presence"],
  pr_spy: ["presence", "ph:detective", "Reported espionage case", "Reported presence", "e"],
  pr_patrol: ["presence", "ph:boat", "Reported patrol vessel", "Reported presence"],
  pr_fishing: ["presence", "ph:fish", "Reported militia or fishing fleet", "Reported presence"],
  pr_research: ["presence", "ph:microscope", "Reported research ship", "Reported presence"],
  pr_drone: ["presence", "ph:drone", "Drone recovered at sea", "Reported presence"],
  pr_port: ["presence", "ph:anchor", "Reported Chinese-run or Chinese-funded port or terminal", "Reported presence"],
  pr_power: ["presence", "own:bolt", "Reported Chinese-funded power or energy project", "Reported presence"],
  pr_transport: ["presence", "ph:train-simple", "Reported Chinese-funded road, rail, bridge or airport project", "Reported presence"],
  pr_listed: ["presence", "ph:buildings", "Company on a U.S. restricted list with a Chinese address", "Reported presence"],
  air_uav: ["mil", "ph:drone", "Drone (unmanned aircraft), live ADS-B position", "Live aircraft"],
  air_fw: ["mil", "tk:fighter_jet", "Military aircraft (fixed wing), live ADS-B position", "Live aircraft"],
  air_rw: ["mil", "mk:heliport", "Military helicopter, live ADS-B position", "Live aircraft"],
  i_air: ["air", "ph:airplane-tilt", "Airport or airstrip", "Infrastructure"],
  i_heli: ["air", "mk:heliport", "Heliport (helicopter landing site)", "Infrastructure"],
  i_port: ["sea", "ph:anchor", "Seaport or harbor", "Infrastructure"],
  i_ferry: ["sea", "mk:ferry", "Ferry terminal", "Infrastructure"],
  i_dam: ["water", "mk:dam", "Dam", "Infrastructure"],
  i_rail: ["land", "ph:train-simple", "Railway station", "Infrastructure"],
  i_bridge: ["land", "ph:bridge", "Bridge", "Infrastructure"],
  i_tunnel: ["land", "mk:tunnel", "Tunnel", "Infrastructure"],
  i_watert: ["water", "ph:drop", "Water treatment works", "Infrastructure"],
  i_water: ["water", "ph:waves", "Desalination plant (water supply)", "Infrastructure"],
  i_sewage: ["earth", "ph:pipe", "Sewage works (wastewater treatment)", "Infrastructure"],
  i_telecom: ["tele", "ph:cell-tower", "Telecommunications site", "Infrastructure"],
  i_phone: ["tele", "ph:phone", "Telephone exchange (civilian telephone)", "Infrastructure"],
  i_data: ["tele", "ph:hard-drives", "Data center (telecoms, cyberspace)", "Infrastructure"],
  i_gov: ["gov", "ph:bank", "Government site", "Infrastructure"],
  i_govlead: ["gov", "ph:crown-simple", "Government leadership", "Infrastructure"],
  i_prison: ["prison", "mk:prison", "Prison", "Infrastructure"],
  i_customs: ["border", "tk:passport_checkpoint", "Border crossing (customs)", "Infrastructure"],
  i_police: ["police", "ph:police-car", "Police station", "Infrastructure"],
  i_fire: ["fire", "ph:fire-truck", "Fire station", "Infrastructure"],
  i_petrol: ["fuel", "ph:factory", "Oil refinery (petroleum facility)", "Infrastructure"],
  i_natgas: ["fuel", "ph:flame", "LNG or gas terminal (natural gas facility)", "Infrastructure"],
  i_pol: ["fuel", "ph:gas-pump", "Fuel depot or oil and gas site", "Infrastructure"],
  i_power: ["power", "own:bolt", "Electric power site (substation)", "Infrastructure"],
  i_gen: ["power", "ph:plug", "Power plant (generation station)", "Infrastructure"],
  i_coal: ["power", "tk:chimney", "Coal power plant", "Infrastructure"],
  i_geo: ["power", "tk:geyser_from_ground", "Geothermal power plant", "Infrastructure"],
  i_hydro: ["power", "ph:drop-half-bottom", "Hydroelectric power plant", "Infrastructure"],
  i_gas: ["power", "ph:flame", "Gas power plant", "Infrastructure"],
  i_oil: ["power", "ph:drop", "Oil power plant", "Infrastructure"],
  i_nuclear: ["power", "ph:radioactive", "Nuclear power plant (atomic energy reactor)", "Infrastructure"],
  i_solar: ["power", "ph:solar-panel", "Solar power plant", "Infrastructure"],
  i_wind: ["power", "tk:wind_turbine", "Wind farm", "Infrastructure"],
  i_bio: ["power", "ph:leaf", "Biomass or waste power plant", "Infrastructure"],
  i_battery: ["power", "ph:battery-charging", "Battery storage", "Infrastructure"],
  i_cable: ["tele", "ph:plugs", "Submarine cable landing point", "Infrastructure"],
  i_tower: ["tele", "mk:communications-tower", "Telecommunications tower (mast)", "Infrastructure"],
  a_incident: ["talk", "ph:warning-circle", "Incident (report)", "Reports and events", "e"],
  a_crime: ["crime", "ph:fingerprint-simple", "Crime", "Reports and events", "e"],
  a_arrest: ["police", "own:cuffs", "Arrest", "Reports and events", "e"],
  a_arson: ["burn", "ph:flame", "Arson", "Reports and events", "e"],
  a_killing: ["violence", "ph:skull", "Killing", "Reports and events", "e"],
  a_riot: ["unrest", "ph:hand-fist", "Riot", "Reports and events", "e"],
  a_robbery: ["crime", "ph:mask-sad", "Robbery or piracy", "Reports and events", "e"],
  a_theft: ["crime", "ph:hand-coins", "Theft", "Reports and events", "e"],
  a_smuggling: ["crime", "ph:package", "Smuggling", "Reports and events", "e"],
  a_drug: ["crime", "ph:pill", "Drug-related crime", "Reports and events", "e"],
  a_traffick: ["crime", "ph:users", "Trafficking", "Reports and events", "e"],
  a_sabotage: ["crime", "ph:wrench", "Sabotage", "Reports and events", "e"],
  a_suspicious: ["hazard", "ph:eye", "Suspicious activity", "Reports and events", "e"],
  a_bomb: ["violence", "ph:bomb", "Bombing", "Reports and events", "e"],
  a_bombthreat: ["hazard", "ph:bomb", "Bomb threat", "Reports and events", "e"],
  a_ied: ["violence", "ph:bomb", "IED explosion", "Reports and events", "e"],
  a_suicide: ["violence", "own:burst", "Suicide bombing", "Reports and events", "e"],
  a_shooting: ["violence", "own:gun", "Shooting or armed clash", "Reports and events", "e"],
  a_sniping: ["violence", "ph:crosshair-simple", "Sniping", "Reports and events", "e"],
  a_explosion: ["violence", "own:burst", "Explosion or strike", "Reports and events", "e"],
  a_grenade: ["violence", "ph:bomb", "Grenade attack", "Reports and events", "e"],
  a_mine: ["violence", "own:mine", "Mine explosion", "Reports and events", "e"],
  a_mortar: ["violence", "ph:meteor", "Mortar or shelling", "Reports and events", "e"],
  a_rocket: ["violence", "ph:rocket", "Rocket or missile", "Reports and events", "e"],
  a_disturb: ["unrest", "ph:users-four", "Civil disturbance or unrest", "Reports and events", "e"],
  a_demo: ["unrest", "ph:megaphone", "Protest or demonstration", "Reports and events", "e"],
  a_patrol: ["mil", "ph:footprints", "Patrol", "Reports and events", "e"],
  a_spy: ["crime", "ph:detective", "Espionage", "Reports and events", "e"],
  a_meeting: ["talk", "ph:handshake", "Meeting or talks", "Reports and events", "e"],
  a_election: ["talk", "own:ballot", "Election", "Reports and events", "e"],
  a_raid: ["police", "ph:door-open", "Raid", "Reports and events", "e"],
  a_emerg: ["fire", "ph:siren", "Emergency operation", "Reports and events", "e"],
  a_evac: ["burn", "ph:person-simple-run", "Evacuation", "Reports and events", "e"],
  a_shelter: ["health", "ph:tent", "Shelter or relief", "Reports and events", "e"],
  a_lawenf: ["police", "ph:shield-star", "Law enforcement operation", "Reports and events", "e"],
  a_operation: ["mil", "ph:strategy", "Military operation or exercise", "Reports and events", "e"],
  a_fire: ["burn", "ph:fire", "Fire", "Reports and events", "e"],
  a_wildfire: ["burn", "ph:tree-evergreen", "Wildfire", "Reports and events", "e"],
  a_hotspot: ["burn", "ph:thermometer-hot", "Fire hotspot (satellite)", "Reports and events", "e"],
  a_hazmat: ["hazard", "ph:biohazard", "Hazardous materials", "Reports and events", "e"],
  a_radio: ["hazard", "ph:radioactive", "Radioactive material", "Reports and events", "e"],
  a_uxo: ["hazard", "ph:bomb", "Unexploded ordnance", "Reports and events", "e"],
  a_toxic: ["hazard", "ph:face-mask", "Toxic gas or air quality", "Reports and events", "e"],
  a_air: ["air", "ph:airplane-tilt", "Air incident", "Reports and events", "e"],
  a_marine: ["sea", "ph:boat", "Maritime incident or warning", "Reports and events", "e"],
  a_rail: ["land", "ph:train-simple", "Rail incident", "Reports and events", "e"],
  a_vehicle: ["land", "ph:car-profile", "Road incident", "Reports and events", "e"],
  a_geo: ["earth", "ph:mountains", "Geological event", "Reports and events", "e"],
  a_quake: ["earth", "own:quake", "Earthquake", "Reports and events", "e"],
  a_landslide: ["earth", "own:landslide", "Landslide", "Reports and events", "e"],
  a_avalanche: ["weather", "own:avalanche", "Avalanche", "Reports and events", "e"],
  a_volcano: ["earth", "mk:volcano", "Volcanic eruption", "Reports and events", "e"],
  a_volcthreat: ["hazard", "mk:volcano", "Volcano (threat)", "Reports and events", "e"],
  a_hydromet: ["weather", "ph:cloud-lightning", "Storm or severe weather", "Reports and events", "e"],
  a_drought: ["hazard", "ph:sun", "Drought", "Reports and events", "e"],
  a_flood: ["weather", "own:flood", "Flood", "Reports and events", "e"],
  a_tsunami: ["weather", "own:tsunami", "Tsunami", "Reports and events", "e"],
  a_infest: ["health", "ph:bug-beetle", "Infestation", "Reports and events", "e"],
  a_bird: ["health", "ph:bird", "Bird flu", "Reports and events", "e"],
  a_microbe: ["health", "ph:virus", "Disease outbreak", "Reports and events", "e"],
  g_sensor: ["plan", "ph:security-camera", "Camera or sensor", "Map graphics"],
  g_poi: ["plan", "ph:map-pin-simple", "Point of interest (town or place)", "Map graphics"],
  ms_nuclear: ["mil", "ph:radioactive", "Nuclear site", "Military sites"],
  g_start: ["plan", "ph:play", "Start point (plan or route origin)", "Map graphics"],
  g_waypoint: ["plan", "ph:navigation-arrow", "Waypoint", "Map graphics"],
  g_release: ["plan", "ph:flag-checkered", "Release point (route end)", "Map graphics"],
  g_check: ["plan", "ph:check-fat", "Checkpoint", "Map graphics"],
  g_op: ["plan", "ph:binoculars", "Observation post (line-of-sight observer)", "Map graphics"],
  g_medevac: ["medical", "mk:heliport", "MEDEVAC pick-up point (landing zone)", "Map graphics"],
  g_ccp: ["medical", "ph:first-aid", "Casualty collection point", "Map graphics"],
  g_amb: ["medical", "ph:ambulance", "Ambulance point (station)", "Map graphics"],
  g_axp: ["medical", "ph:arrows-left-right", "Ambulance exchange point", "Map graphics"],
  g_fuel: ["plan", "ph:gas-pump", "Fuel point (class III supply)", "Map graphics"],
  g_supply: ["plan", "ph:package", "Supply point", "Map graphics"],
  g_comcheck: ["plan", "ph:radio", "Communications checkpoint", "Map graphics"],
  la_armed: ["mil", "ph:sword", "Armed group or armed unit (infantry)", "Link analysis"],
  la_amphib: ["mil", "ph:waves", "Marine or amphibious unit", "Link analysis"],
  la_c2: ["mil", "ph:star", "Command or headquarters (command and control)", "Link analysis"],
  la_security: ["mil", "ph:shield-chevron", "Security or defense volunteer force", "Link analysis"],
  la_police: ["police", "ph:police-car", "Police", "Link analysis"],
  la_border: ["border", "tk:passport_checkpoint", "Border patrol or border agency", "Link analysis"],
  la_customs: ["border", "ph:suitcase-rolling", "Customs service", "Link analysis"],
  la_group: ["talk", "ph:users-three", "Organization or group, role not settled", "Link analysis"],
  la_person: ["talk", "ph:user", "Individual (sanctioned or charged only)", "Link analysis"],
  la_gov: ["gov", "ph:bank", "Government body or civilian agency", "Link analysis"],
  la_org: ["school", "ph:buildings", "Civilian organization (monitor, researcher)", "Link analysis"],
  la_bomb: ["violence", "ph:bomb", "Incident: bombing or IED", "Link analysis", "e"],
  la_shoot: ["violence", "own:gun", "Incident: shooting or armed attack", "Link analysis", "e"],
  la_seize: ["police", "own:cuffs", "Incident: seizure, arrest or raid (law enforcement operation)", "Link analysis", "e"],
  la_place: ["place", "ph:map-pin", "District named in the same reports (point of interest)", "Link analysis"],
  // the user's own map points (assets/osap-milsym.js picks one of these, or a key above, for each saved point)
  u_unit: ["mil", "ph:users-three", "Unit", "Your map points"],
  u_hq: ["mil", "ph:star", "Headquarters or command post", "Your map points"],
  u_inf: ["mil", "ph:person-simple-hike", "Infantry (foot soldiers)", "Your map points"],
  u_tank: ["mil", "own:tank", "Tank or armored vehicle", "Your map points"],
  u_art: ["mil", "own:cannon", "Artillery, howitzer or mortar", "Your map points"],
  u_missile: ["mil", "own:missile", "Missile or rocket launcher", "Your map points"],
  u_ad: ["mil", "tk:rocket_firework", "Air defense", "Your map points"],
  u_recon: ["mil", "ph:binoculars", "Reconnaissance or observer", "Your map points"],
  u_sof: ["mil", "tk:dagger", "Special operations", "Your map points"],
  u_sniper: ["mil", "ph:crosshair-simple", "Sniper", "Your map points"],
  u_para: ["mil", "ph:parachute", "Airborne troops or parachute drop", "Your map points"],
  u_eng: ["mil", "ph:shovel", "Engineers", "Your map points"],
  u_sec: ["mil", "ph:shield-chevron", "Security force", "Your map points"],
  u_intel: ["mil", "ph:eye", "Intelligence", "Your map points"],
  u_info: ["mil", "ph:megaphone", "Information or broadcast unit", "Your map points"],
  u_log: ["mil", "ph:truck", "Truck, supply or transport", "Your map points"],
  u_maint: ["mil", "ph:wrench", "Repair and maintenance", "Your map points"],
  u_med: ["medical", "ph:stethoscope", "Medical unit", "Your map points"],
  u_weapon: ["mil", "own:gun", "Weapon", "Your map points"],
  u_jeep: ["mil", "ph:jeep", "Military vehicle", "Your map points"],
  u_base: ["mil", "tk:army_tent", "Camp or tents", "Your map points"],
  u_bunker: ["mil", "tk:bunker", "Bunker, shelter or fort", "Your map points"],
  u_heli: ["mil", "mk:heliport", "Helicopter", "Your map points"],
  u_plane: ["mil", "ph:airplane-tilt", "Aircraft", "Your map points"],
  u_jet: ["mil", "tk:fighter_jet", "Fighter or attack jet", "Your map points"],
  u_drone: ["mil", "ph:drone", "Drone", "Your map points"],
  u_balloon: ["mil", "tk:balloon", "Balloon or airship", "Your map points"],
  u_civair: ["air", "ph:airplane-tilt", "Civilian aircraft", "Your map points"],
  u_sat: ["tele", "own:satellite", "Satellite", "Your map points"],
  u_space: ["tele", "ph:planet", "Space object", "Your map points"],
  u_ship: ["sea", "own:warship", "Warship", "Your map points"],
  u_carrier: ["sea", "own:carrier", "Aircraft carrier or landing ship", "Your map points"],
  u_boat: ["sea", "ph:boat", "Boat or vessel", "Your map points"],
  u_merch: ["sea", "ph:shipping-container", "Cargo or merchant ship", "Your map points"],
  u_fish: ["sea", "ph:fish", "Fishing vessel", "Your map points"],
  u_sail: ["sea", "ph:sailboat", "Sailing boat", "Your map points"],
  u_sub: ["sea", "own:submarine", "Submarine or underwater vehicle", "Your map points"],
  u_torp: ["violence", "own:torpedo", "Torpedo", "Your map points"],
  u_diver: ["sea", "tk:diving", "Diver", "Your map points"],
  u_radar: ["tele", "own:radar", "Radar or sensor", "Your map points"],
  u_sig: ["tele", "tk:antenna", "Radio or signals", "Your map points"],
  u_ew: ["tele", "ph:waveform", "Electronic warfare or signal intercept", "Your map points"],
  u_jam: ["tele", "ph:wifi-slash", "Jamming or outage", "Your map points"],
  u_cyber: ["tele", "ph:desktop", "Computer or network", "Your map points"],
  u_malware: ["crime", "ph:bug-droid", "Malware or network attack", "Your map points"],
  u_mine: ["hazard", "own:seamine", "Mine or minefield", "Your map points"],
  u_bomb: ["hazard", "ph:bomb", "Bomb, ordnance or bomb disposal", "Your map points"],
  u_cbrn: ["hazard", "ph:biohazard", "Chemical, biological or nuclear hazard", "Your map points"],
  u_mp: ["police", "tk:police_officer", "Police or law enforcement", "Your map points"],
  u_people: ["talk", "ph:users", "Civilians or people", "Your map points"],
  u_dog: ["land", "ph:dog", "Dog team", "Your map points"],
  u_horse: ["land", "ph:horse", "Pack animals", "Your map points"],
  u_car: ["land", "ph:car-profile", "Car", "Your map points"],
  u_bus: ["land", "ph:bus", "Bus", "Your map points"],
  u_dozer: ["land", "tk:bulldozer", "Bulldozer or construction vehicle", "Your map points"],
  u_factory: ["land", "ph:factory", "Factory or industrial site", "Your map points"],
  u_ware: ["land", "ph:warehouse", "Warehouse or storage", "Your map points"],
  u_farm: ["land", "ph:barn", "Farm or food site", "Your map points"],
  u_shop: ["land", "ph:storefront", "Shop or public venue", "Your map points"],
  u_mail: ["land", "ph:envelope", "Post office", "Your map points"],
  u_money: ["gov", "ph:bank", "Bank or finance", "Your map points"],
  u_law: ["gov", "ph:scales", "Legal or court", "Your map points"],
  u_church: ["talk", "ph:church", "Religious site or leader", "Your map points"],
  u_grave: ["land", "ph:cross", "Mortuary or grave site", "Your map points"],
  u_wx: ["weather", "ph:cloud-sun", "Weather", "Your map points"],
  u_map: ["plan", "ph:map-trifold", "Mapping or survey", "Your map points"],
  u_point: ["plan", "ph:map-pin-area", "Point", "Your map points"],
  u_rally: ["plan", "ph:flag-pennant", "Rally or meeting point", "Your map points"],
  u_target: ["plan", "ph:target", "Target or aim point", "Your map points"],
  u_airpt: ["plan", "tk:windsock", "Air control point", "Your map points"],
  u_orbit: ["plan", "ph:arrows-clockwise", "Orbit, patrol or holding pattern", "Your map points"],
  u_route: ["plan", "ph:path", "Route", "Your map points"],
  u_barrier: ["plan", "ph:barricade", "Obstacle or barrier", "Your map points"],
  u_rescue: ["medical", "ph:lifebuoy", "Rescue or distress", "Your map points"],
  u_rig: ["fuel", "tk:oil_well", "Oil rig", "Your map points"]
};

// the picture as an SVG fragment in its own box: [markup, box size]
function glyph(id, col) {
  const [set, name] = id.split(":");
  if (set === "own") return [OWN[name].replace(/"c"/g, '"' + col + '"'), 24];
  const f = set === "ph" ? path.join(PH, "assets/fill", name + "-fill.svg") : path.join(set === "mk" ? MK : TK, "icons", name + ".svg");
  const s = fs.readFileSync(f, "utf8"), vb = /viewBox="0 0 ([\d.]+)/.exec(s);
  const d = [...s.matchAll(/<path\b[^>]*?\sd="([^"]+)"/g)].map((m) => m[1].replace(/\s+/g, " ").trim());
  const rest = s.replace(/<path\b[^>]*>(<\/path>)?/g, "").match(/<(circle|rect|polygon|ellipse|line|polyline)\b/);
  if (!d.length || rest) throw new Error("picture " + id + ": " + (rest ? "has a <" + rest[1] + ">" : "no path"));
  return ['<path fill="' + col + '" d="' + d.join(" ") + '"/>', vb ? +vb[1] : 15];
}
const BOX = 36, PIC = 21;
function draw(d) {
  const [bg, fg] = FAM[d[0]];
  const shape = d[4] === "e" ? '<rect x="2" y="2" width="32" height="32" rx="8.5" fill="#ffffff"/><rect x="4" y="4" width="28" height="28" rx="6.5" fill="' + bg + '"/>'
    : '<circle cx="18" cy="18" r="17" fill="#ffffff"/><circle cx="18" cy="18" r="15" fill="' + bg + '"/>';
  const [g, vb] = glyph(d[1], fg || "#ffffff"), o = (BOX - PIC) / 2;
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + BOX + " " + BOX + '">' + shape + '<g transform="translate(' + o + " " + o + ") scale(" + +(PIC / vb).toFixed(4) + ')">' + g + "</g></svg>";
}
const out = {}, meta = {};
for (const [k, d] of Object.entries(DEFS)) {
  // [svg, width, height, anchor x, anchor y, family color]
  out[k] = [draw(d), BOX, BOX, BOX / 2, BOX / 2, FAM[d[0]][0]];
  meta[k] = [d[2], "", d[3]];
}

const RUNTIME = `
  var S = window.OSAP_SYM;
  /* the sides a user can pick: letter -> [edge color, plain words]. S.side draws a symbol with that edge; nothing else in OSAP sets one. */
  var SIDES = { f: ["#1d6ff2", "friend"], a: ["#7cc4ff", "assumed friend"], n: ["#2fb344", "neutral"], s: ["#ff9d96", "suspect"], h: ["#ff1f1f", "hostile"] };
  S.sides = SIDES;
  S.side = function (k, c) {
    var s = (S.d[k] || S.d.pr_site)[0], e = SIDES[c]; if (!e) return s;
    return s.replace('r="17" fill="#ffffff"', 'r="17" fill="' + e[0] + '"').replace('r="15"', 'r="13"')
      .replace('rx="8.5" fill="#ffffff"', 'rx="8.5" fill="' + e[0] + '"').replace('x="4" y="4" width="28" height="28"', 'x="6" y="6" width="24" height="24"')
      .replace("<g transform", '<g transform="translate(2.57 2.57) scale(.857)"><g transform').replace("</svg>", "</g></svg>");
  };
  /* "<key>_<side>": military sites in a country the user marked, and the link chart's bodies the user marked */
  Object.keys(S.d).forEach(function (k) {
    var la = /^la_/.test(k) && k !== "la_place"; if (!la && !/^(ms_air|ms_naval|ms_depot|milbase)$/.test(k)) return;
    for (var c in SIDES) {
      S.d[k + "_" + c] = [S.side(k, c)].concat(S.d[k].slice(1));
      S.m[k + "_" + c] = [S.m[k][0] + (la ? ", marked " + SIDES[c][1] + " by you" : ", in a country you marked " + SIDES[c][1]), "", la ? "Link analysis (your designation)" : "Military sites (your country sides)"];
    }
  });
  /* map icon: a zero-size L.divIcon on the point; the symbol box inside is sized from the base size times --msk
     (set on the map by zoom), and offset so the symbol's own anchor sits on the point. opts.text adds a label (hill number),
     opts.scale draws it smaller or larger (1 = base size). */
  function px(v) { return "calc(" + v + "px * var(--msk, 1))"; }
  S.icon = function (k, opts) {
    var o = opts || {}, sc = o.scale || 1, d = (S.d[k] || S.d.pr_site).map(function (v, j) { return j ? v * sc : v; }), lab = o.text ? '<span class="msym-t">' + String(o.text).replace(/[<>&"]/g, "") + "</span>" : "";
    return L.divIcon({ className: "msym msk-" + k + (o.cls ? " " + o.cls : ""), iconSize: [0, 0], iconAnchor: [0, 0], osk: k, oss: sc,
      html: '<i class="msdot" style="background:' + dotc(k, o.badge) + '"></i><div class="msb" style="width:' + px(d[1]) + ";height:" + px(d[2]) + ";left:" + px(-d[3]) + ";top:" + px(-d[4]) + '">' + d[0] + lab + badge(o.badge) + "</div>" });
  };
  /* a labelled symbol for plan and tool points (route checkpoints, plan stops): S.tag(key, text, {cls, badge, scale}). The symbol is an
     image, so the marker's text is only its label (code and tests read it); cls keeps the module's own class for its clicks and checks. */
  var URI = {};
  S.uri = uri;
  function uri(k) { return URI[k] || (URI[k] = "data:image/svg+xml;charset=utf-8," + encodeURIComponent((S.d[k] || S.d.pr_site)[0])); }
  S.tag = function (k, text, opts) {
    var o = opts || {}, sc = o.scale || 1, d = (S.d[k] || S.d.pr_site).map(function (v, j) { return j ? v * sc : v; }), t = text == null ? "" : String(text);
    return L.divIcon({ className: (o.cls ? o.cls + " " : "") + "msym msym-tag msk-" + k, iconSize: [0, 0], iconAnchor: [0, 0],
      html: '<div class="msb" style="width:' + px(d[1]) + ";height:" + px(d[2]) + ";left:" + px(-d[3]) + ";top:" + px(-d[4]) + '"><img alt="" src="' + uri(k) + '">' + badge(o.badge) + "</div>" +
        (t ? '<b class="msym-l" style="left:' + px(d[1] - d[3] + 2) + ";top:" + px(d[2] / 2 - d[4]) + '">' + t.replace(/[<>&"]/g, "") + "</b>" : "") });
  };
  /* a labelled facility from its words: hospitals, clinics and medical posts keep the red cross (window.OSAP_REDCROSS),
     anything else its own picture, or opts.def (a point of interest when none is given) */
  S.ptag = function (words, text, opts) {
    var o = opts || {}, w = [].concat(words).filter(Boolean).join(" "), t = text == null ? "" : String(text);
    if (/hospital|clinic|medical|\bmtf\b|first.aid/i.test(w) && window.OSAP_REDCROSS)
      return L.divIcon({ className: (o.cls ? o.cls + " " : "") + "msym msym-tag", iconSize: [0, 0], iconAnchor: [0, 0],
        html: '<span style="position:absolute;left:-8px;top:-8px;width:16px;height:16px;display:block">' + window.OSAP_REDCROSS(16) + "</span>" +
          (t ? '<b class="msym-l" style="left:10px;top:0">' + t.replace(/[<>&"]/g, "") + "</b>" : "") });
    return S.tag(S.siteOf(w) || o.def || "g_poi", t, o);
  };
  /* opts.badge: a small colour dot at the symbol's lower right (a power plant's fuel, a substation's voltage), in the map legend too */
  function badge(c) {
    return c && /^#[0-9a-f]{3,8}$/i.test(c) ? '<i style="position:absolute;right:-3px;bottom:-3px;width:' + px(9) + ";height:" + px(9) + ";border-radius:50%;background:" + c + ';border:1.5px solid #fff;box-shadow:0 0 1px #000"></i>' : "";
  }
  /* legend swatch: the symbol, with its badge when it has one */
  S.sw = function (k, c) { return '<span class="msw" style="position:relative">' + S.svg(k) + (c ? badge(c).replace(/calc\(9px \* var\(--msk, 1\)\)/g, "9px") : "") + "</span>"; };
  /* the same symbol on a shared Leaflet canvas, for layers with thousands of sites (one DOM icon each would freeze a phone).
     S.mark(latlng, key, opts): opts.scale is the size against the DOM icons (1 = the same) and follows the same zoom steps as --msk;
     opts.badge as above; other opts are Leaflet path options (renderer, pane, lgk...). Taps hit a circle round the symbol. */
  var IMG = {}, WAIT = {};
  function img(k) {
    var im = IMG[k]; if (im) return im;
    var d = S.d[k]; im = IMG[k] = new Image();
    im.onload = function () { im.ok = 1; var w = WAIT[k] || []; WAIT[k] = []; w.forEach(function (l) { if (l._map) l.redraw(); }); };
    im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(d[0].replace("<svg ", '<svg width="' + Math.round(d[1] * 3) + '" height="' + Math.round(d[2] * 3) + '" '));
    return im;
  }
  /* the color of the small dot an icon becomes where there is no room for its picture */
  function dotc(k, b) { return b && /^#[0-9a-f]{3,8}$/i.test(b) ? b : (S.d[k] || S.d.pr_site)[5]; }
  function zk(z) { return z <= 6 ? 0.65 : z <= 8 ? 0.8 : z <= 10 ? 1 : z <= 12 ? 1.15 : 1.3; }
  var Mark = window.L && L.CircleMarker.extend({
    /* the drawn size against the 36-unit picture; a site's picture is never smaller than 21 px, or nobody could tell what it is */
    _sc: function () {
      var sc = this.options.scale || 1, w = (S.d[this.options.sym] || S.d.pr_site)[1], v = sc * zk(this._map ? this._map.getZoom() : 10);
      return sc >= 0.5 ? Math.max(v, 21 / w) : v;
    },
    _project: function () {
      var d = S.d[this.options.sym] || S.d.pr_site; this._radius = this._mini ? 7 : Math.max(d[1], d[2]) * this._sc() * 0.5;
      L.CircleMarker.prototype._project.call(this);
    },
    onAdd: function (m) { this._mini = false; L.CircleMarker.prototype.onAdd.call(this, m); },
    _updatePath: function () {
      var R = this._renderer; if (!R._drawing || this._empty()) return;
      var o = this.options, k = S.d[o.sym] ? o.sym : "pr_site", d = S.d[k], im = img(k), sc = this._sc(), p = this._point, c = R._ctx;
      /* opts.opacity fades it (time playback, outside a drawn area = 0); a stroke of weight 3 or more is the selection ring;
         opts.dashArray (a claim, not confirmed) adds a thin dashed ring */
      var a = o.opacity == null ? 1 : o.opacity; if (a <= 0) return;
      if (this._mini && !((o.weight || 0) >= 3)) {
        c.save(); c.globalAlpha = a; c.beginPath(); c.arc(p.x, p.y, 3.6, 0, Math.PI * 2); c.fillStyle = "#fff"; c.fill();
        c.beginPath(); c.arc(p.x, p.y, 2.7, 0, Math.PI * 2); c.fillStyle = dotc(k, o.badge); c.fill(); c.restore(); return;
      }
      if (!im.ok) { (WAIT[k] = WAIT[k] || []).push(this); return; }
      c.save(); c.globalAlpha = a;
      c.drawImage(im, p.x - d[3] * sc, p.y - d[4] * sc, d[1] * sc, d[2] * sc);
      var rr = Math.max(d[1], d[2]) * sc * 0.5 + 2;
      if ((o.weight || 0) >= 3 || o.dashArray) {
        c.beginPath(); c.arc(p.x, p.y, rr, 0, Math.PI * 2);
        c.setLineDash((o.weight || 0) >= 3 ? [] : [3, 3]); c.lineWidth = (o.weight || 0) >= 3 ? o.weight : 1.3;
        c.strokeStyle = (o.weight || 0) >= 3 ? o.color || "#111" : "#333"; c.stroke(); c.setLineDash([]);
      }
      if (o.badge) {
        var r = Math.max(3, 4.5 * sc), x = p.x + (d[1] - d[3]) * sc - r * 0.5, y = p.y + (d[2] - d[4]) * sc - r * 0.5;
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = o.badge; c.fill(); c.lineWidth = 1.5; c.strokeStyle = "#fff"; c.stroke();
      }
      c.restore();
    }
  });
  /* Crowds: icons never pile up. Where two would overlap, the one that matters more keeps its picture and the other becomes a small
     dot in its own color, still on its spot and still tappable; zooming in turns dots back into pictures. The order is: drawn larger
     (a major airport), then already a picture at this zoom (so nothing flickers while panning), then the rarer kind (one refinery
     among two hundred police stations). Plan and route points, labelled points and the selected item always keep their picture. */
  var PLAN = /^g_(?!poi|sensor)/;
  function place(map) {
    map._osT = 0; if (!map._loaded) return;
    var z = map.getZoom(), k0 = zk(z), L1 = [], n = {}, grid = {}, C = 48;
    map.eachLayer(function (l) {
      var o = l.options, dom = l._icon && o.icon && o.icon.options.osk, k = l instanceof Mark ? o.sym : dom;
      if (!k || o.opacity === 0) return;
      var sc = dom ? o.icon.options.oss : o.scale || 1, p = map.project(l.getLatLng(), z), d = S.d[k] || S.d.pr_site;
      n[k] = (n[k] || 0) + 1;
      L1.push({ l: l, k: k, dom: !!dom, x: p.x, y: p.y, sc: sc, r: (dom ? sc * k0 : l._sc()) * d[1] / 2, keep: PLAN.test(k) || (!dom && (o.weight || 0) >= 3), was: l._osz === z && !l._mini });
    });
    L1.forEach(function (e, i) { e.i = i; });
    L1.sort(function (a, b) { return b.keep - a.keep || Math.round(b.sc * 10) - Math.round(a.sc * 10) || b.was - a.was || n[a.k] - n[b.k] || a.i - b.i; });
    var redo = [];
    L1.forEach(function (e) {
      var gx = Math.floor(e.x / C), gy = Math.floor(e.y / C), hit = null, i, j, q, c, w = Math.ceil((e.r + 24) / C);
      if (!e.keep) for (i = gx - w; i <= gx + w && !hit; i++) for (j = gy - w; j <= gy + w && !hit; j++) if ((c = grid[i + ":" + j])) for (q = 0; q < c.length; q++) {
        var f = c[q], dx = f.x - e.x, dy = f.y - e.y, m = (f.r + e.r) * 0.96;
        if (dx * dx + dy * dy < m * m) { hit = f; break; }
      }
      if (!hit) (grid[gx + ":" + gy] = grid[gx + ":" + gy] || []).push(e);
      e.mini = !!hit;
    });
    L1.forEach(function (e) {
      var l = e.l; l._osz = z;
      if (e.dom) { l._mini = e.mini; if (l._icon) l._icon.classList.toggle("msym-mini", e.mini); return; }
      if (!!l._mini !== e.mini) { l._mini = e.mini; redo.push(l); }
    });
    redo.forEach(function (l) { if (l._mini) l.bringToBack(); l.redraw(); });
  }
  if (window.L) L.Map.addInitHook(function () {
    var m = this, f = function () { if (!m._osT) m._osT = setTimeout(function () { place(m); }, 0); };
    m.on("layeradd layerremove", function (e) { var l = e.layer; if (l instanceof Mark || (l.options && l.options.icon && l.options.icon.options.osk)) f(); });
    m.on("zoomend moveend", f);
  });
  /* the canvas for a pane, made once: a symbol needs a canvas renderer, whatever the map's default */
  var CANV = {};
  function canv(p) { p = p || "overlayPane"; return CANV[p] || (CANV[p] = L.canvas({ pane: p, padding: 0.3 })); }
  S.mark = function (ll, k, o) {
    o = L.extend({ sym: k, stroke: false, fill: true, weight: 0 }, o || {});
    if (!o.renderer || !o.renderer._ctx && !(o.renderer instanceof L.Canvas)) o.renderer = canv(o.pane);
    return new Mark(ll, o);
  };
  /* a record's symbol from its words (kind, category, title): the most specific event that fits, else "incident" */
  var RX = [
    [/tsunami/i, "a_tsunami"], [/aftershock|earthquake|quake|tremor|seismic/i, "a_quake"], [/volcan|eruption|lava|ash ?fall/i, "a_volcano"],
    [/landslide|mudslide|rockfall|sinkhole/i, "a_landslide"], [/avalanche/i, "a_avalanche"], [/flood|inundat|river level|water level|dam burst|flash flood/i, "a_flood"],
    [/drought|water shortage/i, "a_drought"], [/typhoon|cyclone|hurricane|tropical (storm|depression)|storm|monsoon|heavy rain|rainfall|thunder|tornado|heatwave|heat wave|weather/i, "a_hydromet"],
    [/bird flu|avian/i, "a_bird"], [/outbreak|epidemic|pandemic|cholera|dengue|mpox|measles|ebola|marburg|anthrax|disease|virus|infect|malaria/i, "a_microbe"],
    [/locust|insect/i, "a_infest"], [/radioactiv|radiation|nuclear (leak|accident)/i, "a_radio"], [/unexploded|\\buxo\\b|ordnance found/i, "a_uxo"],
    [/air quality|\\bpm ?2\\.?5|\\bhaze|smog|toxic gas|gas leak/i, "a_toxic"], [/chemical|spill|hazardous material|hazmat/i, "a_hazmat"],
    [/hot ?spot|firms|thermal anomal/i, "a_hotspot"], [/wildfire|bushfire|forest fire|grass fire/i, "a_wildfire"],
    [/suicide (bomb|attack)/i, "a_suicide"], [/\\bied\\b|improvised explosive|roadside bomb|car bomb|vbied/i, "a_ied"], [/bomb threat|hoax/i, "a_bombthreat"],
    [/grenade/i, "a_grenade"], [/landmine|\\bmine (blast|explosion)|stepped on a mine/i, "a_mine"], [/mortar|shell(ing|ed)|artillery/i, "a_mortar"],
    [/rocket|missile/i, "a_rocket"], [/bomb|bombing/i, "a_bomb"], [/air ?strikes?|drone strikes?|missile strikes?|strikes? (on|against|hit)|explosion|blast|explod/i, "a_explosion"],
    [/sniper|sniping/i, "a_sniping"], [/shoot|shot|gunfire|gunmen|gunman|armed clash|clash|firefight|ambush|attack|insurgen|militant/i, "a_shooting"],
    [/murder|killed|killing|homicide|beheaded|massacre|dead body|body found/i, "a_killing"], [/arson|set (on )?fire|torched/i, "a_arson"],
    [/\\bfires?\\b|blaze|\\bburn/i, "a_fire"], [/riot|looting|\\bmobs?\\b/i, "a_riot"], [/protest|demonstrat|rally|rallies|strike action|general strike|labou?r strike|walkout|sit-in/i, "a_demo"],
    [/unrest|curfew|coup|martial law|tear gas|civil disturbance/i, "a_disturb"], [/election|ballot|polling|referendum|vote/i, "a_election"],
    [/sabotage/i, "a_sabotage"], [/spy|espionage/i, "a_spy"], [/\\braids?\\b|\\braided\\b/i, "a_raid"], [/arrest|detain|apprehend|custody|captured/i, "a_arrest"],
    [/traffick/i, "a_traffick"], [/drug|narcotic|\\bmeth\\b|heroin|cocaine|ya ba|kratom/i, "a_drug"], [/smuggl|contraband|illegal (fishing|logging|mining)/i, "a_smuggling"],
    [/pirac|pirate|robbery|robbed|armed robber/i, "a_robbery"], [/theft|stolen|burglar/i, "a_theft"], [/kidnap|abduct|hostage|extort|scam|fraud|crime|criminal|\\bgangs?\\b/i, "a_crime"],
    [/suspicious|sighting|drone (seen|sighted)/i, "a_suspicious"], [/plane|aircraft|airliner|helicopter|air crash|aviation/i, "a_air"],
    [/ship|vessel|boat|ferry|maritime|navigation warning|navarea|coast guard|fishing|\\bseas?\\b/i, "a_marine"], [/train|railway|rail /i, "a_rail"],
    [/road|traffic|crash|collision|accident|\\bbus(es)?\\b|truck|vehicle|highway|motorway|closure|closed/i, "a_vehicle"],
    [/evacuat/i, "a_evac"], [/shelter|relief|aid distribution|displaced|refugee/i, "a_shelter"], [/rescue|emergency/i, "a_emerg"],
    [/exercise|drill|deploy|troops|military|navy|army|patrol/i, "a_operation"], [/police|law enforcement|crackdown/i, "a_lawenf"],
    [/meeting|talks|summit|visit|diplomat|agreement|ceasefire/i, "a_meeting"]];
  /* a facility's symbol from its words (asset type, name): the kind of place that fits, else null (callers keep their own) */
  var SX = [[/airport|airfield|air ?base|airstrip/i, "i_air"], [/heli(port|pad)/i, "i_heli"], [/ferry/i, "i_ferry"], [/sea ?port|harbou?r|\\bport\\b|naval base|jetty|pier/i, "i_port"],
    [/\\bdams?\\b|reservoir|weir/i, "i_dam"], [/rail|station/i, "i_rail"], [/bridge/i, "i_bridge"], [/tunnel/i, "i_tunnel"], [/desal/i, "i_water"],
    [/sewage|wastewater/i, "i_sewage"], [/water/i, "i_watert"], [/data ?cent/i, "i_data"], [/exchange|telephone/i, "i_phone"], [/mast|tower|antenna/i, "i_tower"],
    [/telecom|cable|internet|radio|broadcast/i, "i_telecom"], [/refiner/i, "i_petrol"], [/\\blng\\b|gas terminal|gas plant/i, "i_natgas"], [/fuel|oil|petrol|depot|pipeline/i, "i_pol"],
    [/nuclear/i, "i_nuclear"], [/coal/i, "i_coal"], [/hydro/i, "i_hydro"], [/substation|grid|transmission/i, "i_power"], [/power|plant|generat|solar|wind/i, "i_gen"],
    [/prison|jail|detention/i, "i_prison"], [/border|checkpoint|customs/i, "i_customs"], [/police/i, "i_police"], [/fire station/i, "i_fire"],
    [/parliament|ministry|government|palace|court|city hall|provincial hall/i, "i_gov"], [/school|university|college/i, "school"], [/military|army|camp|barracks/i, "milbase"]];
  S.siteOf = function () {
    var t = Array.prototype.slice.call(arguments).filter(Boolean).join(" ");
    for (var i = 0; i < SX.length; i++) if (SX[i][0].test(t)) return SX[i][1];
    return null;
  };
  S.classify = function () {
    var t = Array.prototype.slice.call(arguments).filter(Boolean).join(" ");
    for (var i = 0; i < RX.length; i++) if (RX[i][0].test(t)) return RX[i][1];
    return "a_incident";
  };
  S.svg = function (k) { return (S.d[k] || S.d.pr_site)[0]; };
  /* legend rows for the given keys, in plain words, grouped */
  S.legend = function (keys) {
    var g = {}, order = [];
    keys.forEach(function (k) { var m = S.m[k]; if (!m) return; if (!g[m[2]]) { g[m[2]] = []; order.push(m[2]); } g[m[2]].push(k); });
    return order.map(function (n) {
      return '<div class="lgh">' + n + "</div>" + g[n].map(function (k) {
        return '<div class="lg msyml"><span class="msw">' + S.d[k][0] + "</span><div>" + S.m[k][0] + "</div></div>"; }).join("");
    }).join("");
  };
  /* how to read the icons, for the legend and the link chart */
  S.frames = '<p class="msyfr"><b>Round icon</b>: a place or thing that is there. <b>Square icon</b>: something that was reported. The color is the kind of thing, not a side: ' +
    'OSAP shows what sources report and never marks anyone as hostile or friendly. Where icons would overlap, some shrink to a <b>small dot</b> in the same color; zoom in to open them. ' +
    'A blue, green or red edge appears only where you marked a side yourself, on this device.</p>';
`;

const body = "/* generated by tools/build_symbols.mjs from Phosphor Icons 2.1.1 (MIT, (c) 2023 Phosphor Icons), Maki 8.2.0 and Temaki 5.13.0 (CC0); do not edit by hand */\n" +
  "window.OSAP_SYM = { d: " + JSON.stringify(out) + ",\n m: " + JSON.stringify(meta) + " };\n(function () {" + RUNTIME + "})();\n";
const dest = process.env.OUT || path.join(HERE, "..", "assets", "osap-symbols.js");
fs.writeFileSync(dest, body);
console.log("wrote", dest, body.length, "bytes,", Object.keys(out).length, "icons");
