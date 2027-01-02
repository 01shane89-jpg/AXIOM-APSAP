/* AXIOM OSAP: "Today", a simple home screen for one country.
   Self-contained block loaded after the main page script. It only reads what the page already holds (window.TSAP records,
   the forecast, warning, advisory, event and open-data snapshots) and never changes a record. One extra request is made:
   current conditions and a 6-day forecast from Open-Meteo for the chosen place (free, no key), kept 30 minutes on this device.
   - Weather: now (live when online) and the next days, with the source and the time it was read.
   - Warnings and alerts: the U.S. State Department level, official warnings and live hazards from the last 3 days,
     grouped by kind so a flood of gauge readings reads as one line.
   - Top stories: grouped events (more than one outlet) first, then the latest headlines, each with its outlet, time and status.
   - Economy: the currency against the U.S. dollar, staple food and fuel prices, inflation and any watch flags
     (assets/osap-econ.js, data/live/econ/<cc>.json, read once per page load), with the full detail in the Country brief.
   - New since your last visit: the same count as "What's new" (assets/osap-work.js), with the newest few.
   - Key dates: the next three holidays, elections, religious dates and anniversaries (assets/osap-keydates.js), "Show all"
     opens the full list in the country brief.
   - My countries: pinned-country chips, a Pin button, "N new since" with New tags, and a My countries card
     (assets/osap-mycountries.js).
   - Shortcuts into the full map tabs. Everything here is a summary: every line opens the full report or its source.
   Status words follow the page: an event is a report that is not verified, a claim is an official statement, an observation
   is an instrument reading. Nothing here is an assessment.
   Every fresh open of the app lands here (assets/osap-start.js), and so does coming back after 30 minutes away, unless
   "start on: Map" is chosen (localStorage "osap-home"). Alert links (?wopen=) still open their report. */
(function () {
  "use strict";
  /* the hidden scan frames (watches, cross-border) never show it */
  if (/[?&](watchscan|wopen)=/.test(location.search)) return;
  var HOME_KEY = "osap-home", OPEN_KEY = "osap-today", WX_TTL = 30 * 60e3, RECENT = 3 * 864e5, AWAY = 30 * 60e3, NEWS_RECENT = 3 * 864e5;
  /* capital (or seat of government) for the areas without a researched forecast point; used only to ask for the weather */
  var CAPS = {
  af:["Kabul",34.53,69.17], al:["Tirana",41.33,19.82], dz:["Algiers",36.75,3.06], ad:["Andorra la Vella",42.51,1.52], ao:["Luanda",-8.84,13.23],
    ag:["St John's",17.12,-61.85], ar:["Buenos Aires",-34.6,-58.38], am:["Yerevan",40.18,44.51], at:["Vienna",48.21,16.37], az:["Baku",40.41,49.87],
    bs:["Nassau",25.05,-77.35], bh:["Manama",26.23,50.59], bb:["Bridgetown",13.1,-59.62], by:["Minsk",53.9,27.57], be:["Brussels",50.85,4.35],
    bz:["Belmopan",17.25,-88.77], bj:["Porto-Novo",6.5,2.6], bo:["La Paz",-16.5,-68.15], ba:["Sarajevo",43.86,18.41], bw:["Gaborone",-24.65,25.91],
    br:["Brasilia",-15.79,-47.88], bg:["Sofia",42.7,23.32], bf:["Ouagadougou",12.37,-1.52], bi:["Gitega",-3.43,29.93], cv:["Praia",14.93,-23.51],
    cm:["Yaounde",3.87,11.52], ca:["Ottawa",45.42,-75.7], cf:["Bangui",4.39,18.56], td:["N'Djamena",12.13,15.06], cl:["Santiago",-33.45,-70.67],
    co:["Bogota",4.71,-74.07], km:["Moroni",-11.7,43.26], cr:["San Jose",9.93,-84.08], hr:["Zagreb",45.81,15.98], cu:["Havana",23.11,-82.37],
    cy:["Nicosia",35.19,33.38], cz:["Prague",50.08,14.44], ci:["Yamoussoukro",6.83,-5.29], cd:["Kinshasa",-4.32,15.31], dk:["Copenhagen",55.68,12.57],
    dj:["Djibouti",11.59,43.15], dm:["Roseau",15.3,-61.39], do:["Santo Domingo",18.49,-69.93], ec:["Quito",-0.18,-78.47], eg:["Cairo",30.04,31.24],
    sv:["San Salvador",13.69,-89.22], gq:["Malabo",3.75,8.78], er:["Asmara",15.32,38.93], ee:["Tallinn",59.44,24.75], sz:["Mbabane",-26.31,31.14],
    et:["Addis Ababa",9.03,38.74], fj:["Suva",-18.14,178.44], fi:["Helsinki",60.17,24.94], fr:["Paris",48.86,2.35], ga:["Libreville",0.42,9.47],
    gm:["Banjul",13.45,-16.58], ge:["Tbilisi",41.72,44.79], de:["Berlin",52.52,13.4], gh:["Accra",5.6,-0.19], gu:["Hagatna",13.48,144.75], gr:["Athens",37.98,23.73],
    gd:["St George's",12.05,-61.75], gt:["Guatemala City",14.63,-90.51], gn:["Conakry",9.64,-13.58], gw:["Bissau",11.86,-15.6],
    gy:["Georgetown",6.8,-58.16], ht:["Port-au-Prince",18.54,-72.34], hn:["Tegucigalpa",14.07,-87.19], hu:["Budapest",47.5,19.04],
    is:["Reykjavik",64.15,-21.94], ir:["Tehran",35.69,51.39], iq:["Baghdad",33.31,44.36], ie:["Dublin",53.35,-6.26], il:["Jerusalem",31.77,35.21],
    it:["Rome",41.9,12.5], jm:["Kingston",17.97,-76.79], jo:["Amman",31.95,35.93], kz:["Astana",51.17,71.45], ke:["Nairobi",-1.29,36.82],
    ki:["Tarawa",1.45,173], xk:["Pristina",42.66,21.17], kw:["Kuwait City",29.38,47.99], kg:["Bishkek",42.87,74.59], lv:["Riga",56.95,24.11],
    lb:["Beirut",33.89,35.5], ls:["Maseru",-29.31,27.48], lr:["Monrovia",6.3,-10.8], ly:["Tripoli",32.89,13.19], li:["Vaduz",47.14,9.52],
    lt:["Vilnius",54.69,25.28], lu:["Luxembourg",49.61,6.13], mg:["Antananarivo",-18.88,47.51], mw:["Lilongwe",-13.96,33.79], ml:["Bamako",12.64,-8],
    mt:["Valletta",35.9,14.51], mh:["Majuro",7.09,171.38], mr:["Nouakchott",18.08,-15.98], mu:["Port Louis",-20.16,57.5],
    mx:["Mexico City",19.43,-99.13], fm:["Palikir",6.92,158.16], md:["Chisinau",47.01,28.86], mc:["Monaco",43.73,7.42], me:["Podgorica",42.44,19.26],
    ma:["Rabat",34.02,-6.83], mz:["Maputo",-25.97,32.57], na:["Windhoek",-22.56,17.08], nr:["Yaren",-0.55,166.92], nl:["Amsterdam",52.37,4.9],
    ni:["Managua",12.11,-86.24], ne:["Niamey",13.51,2.11], ng:["Abuja",9.08,7.4], mk:["Skopje",42,21.43], no:["Oslo",59.91,10.75],
    om:["Muscat",23.59,58.41], pw:["Ngerulmud",7.5,134.62], ps:["Ramallah",31.9,35.2], pa:["Panama City",8.98,-79.52], py:["Asuncion",-25.26,-57.58],
    pe:["Lima",-12.05,-77.04], pl:["Warsaw",52.23,21.01], pt:["Lisbon",38.72,-9.14], qa:["Doha",25.29,51.53], cg:["Brazzaville",-4.26,15.24],
    ro:["Bucharest",44.43,26.1], ru:["Moscow",55.76,37.62], rw:["Kigali",-1.94,30.06], kn:["Basseterre",17.3,-62.72], lc:["Castries",14.01,-60.99],
    vc:["Kingstown",13.16,-61.22], ws:["Apia",-13.83,-171.76], sm:["San Marino",43.94,12.45], sa:["Riyadh",24.71,46.68], sn:["Dakar",14.72,-17.47],
    rs:["Belgrade",44.79,20.45], sc:["Victoria",-4.62,55.45], sl:["Freetown",8.48,-13.23], sk:["Bratislava",48.15,17.11], si:["Ljubljana",46.06,14.51],
    sb:["Honiara",-9.43,159.95], so:["Mogadishu",2.05,45.32], za:["Pretoria",-25.75,28.19], ss:["Juba",4.85,31.58], es:["Madrid",40.42,-3.7],
    sd:["Khartoum",15.5,32.56], sr:["Paramaribo",5.85,-55.2], se:["Stockholm",59.33,18.07], ch:["Bern",46.95,7.45], sy:["Damascus",33.51,36.29],
    st:["Sao Tome",0.34,6.73], tj:["Dushanbe",38.56,68.79], tz:["Dodoma",-6.16,35.75], tg:["Lome",6.13,1.22], to:["Nuku'alofa",-21.14,-175.2],
    tt:["Port of Spain",10.66,-61.51], tn:["Tunis",36.81,10.18], tm:["Ashgabat",37.96,58.33], tv:["Funafuti",-8.52,179.2], tr:["Ankara",39.93,32.86],
    ug:["Kampala",0.35,32.58], ua:["Kyiv",50.45,30.52], ae:["Abu Dhabi",24.45,54.38], gb:["London",51.51,-0.13], us:["Washington DC",38.9,-77.04],
    uy:["Montevideo",-34.9,-56.16], uz:["Tashkent",41.3,69.24], vu:["Port Vila",-17.73,168.32], ve:["Caracas",10.49,-66.88],
    eh:["Laayoune",27.15,-13.2], ye:["Sanaa",15.37,44.19], zm:["Lusaka",-15.39,28.32], zw:["Harare",-17.83,31.05]
  };
  var WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
    56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow",
    75: "Heavy snow", 77: "Snow grains", 80: "Light showers", 81: "Showers", 82: "Violent showers", 85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorms",
    96: "Thunderstorms with hail", 99: "Thunderstorms with heavy hail" };
  function wxIcon(c) {
    return c == null ? "" : c === 0 ? "☀" : c <= 2 ? "⛅" : c === 3 ? "☁" : c <= 48 ? "🌫" : c <= 67 || (c >= 80 && c <= 82) ? "🌧" : c <= 77 || c === 85 || c === 86 ? "❄" : c >= 95 ? "⛈" : "☁";
  }
  var STATUS = { observation: ["Instrument reading", "obs"], claim: ["Official statement", "claim"], event: ["Unverified report", "unv"], report: ["Source report", "claim"] };
  /* headlines that are sport, entertainment or advertising are left off the home screen (they stay in Local news) */
  var ROUTINE = /\b(football|soccer|cricket|tennis|golf|basketball|baseball|badminton|boxing|olympic\w*|world cup|league|premier league|fifa|nba|f1|formula (one|1)|motogp|grand prix|race ban|striker|coach|athletes?|celebrit\w*|actors?|actress|singers?|k-?pop|concerts?|album|movies?|films?|cinemas?|drama|fashion|beauty|recipes?|restaurants?|horoscope|lifestyle|sponsored|advertis\w*|promotion|giveaway|lottery|app you need|asian games|ufc|man city|manchester|fixtures?|transfer window|cycling|cyclists?|road race|rugby|marathon|tour de france|title fight|heavyweight)\b/i;
  /* a headline leads when it is about something that affects people here. The same kind of fixed rule as the page's
     Top stories (no AI, no hidden weights): +3 for a safety, disaster, crime, health, infrastructure or public-order topic,
     +2 when it names this area, +1 when under 12 hours old. Ties go to the newest. */
  var TOPIC = /\b(military|army|navy|troops?|missiles?|drones?|coast ?guard|border|insurgen\w*|militants?|terror\w*|bomb\w*|attack\w*|clash\w*|shoot\w*|explosions?|typhoons?|cyclones?|storms?|flood\w*|landslides?|earthquakes?|quakes?|tsunamis?|volcan\w*|eruptions?|wildfires?|fires?|droughts?|heat ?waves?|evacuat\w*|rescu\w*|disasters?|monsoon|heavy rain|warnings?|arrest\w*|police|murder\w*|killed|dead|deaths?|injur\w*|drugs?|traffick\w*|smuggl\w*|scam\w*|fraud\w*|power (cut|outage)s?|blackouts?|outages?|trains?|airports?|flights?|bridges?|roads?|closures?|water supply|collaps\w*|crash\w*|accidents?|outbreaks?|virus\w*|dengue|cholera|covid|influenza|bird flu|measles|malaria|diseases?|hospitals?|protest\w*|riots?|strikes?|unrest|curfew|state of emergency|elections?|prices?|fuel|inflation|tariffs?|sanctions?)\b/i;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  /* Map chosen as the start screen (stored as JSON by the footer; a bare map counts too, as in assets/osap-start.js) */
  function homeMap() { var v = null; try { v = localStorage.getItem(HOME_KEY); } catch (e) {} return v === "map" || v === '"map"'; }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function T() { return window.OSAP_TIME || null; }
  /* a time string or ms as "0340Z / 10:40 ICT"; a date alone stays a date */
  function when(v) {
    var t = T();
    if (typeof v === "number") return t ? t.dualT(v, { date: true }) : new Date(v).toISOString().slice(0, 16).replace("T", " ") + "Z";
    return t && t.asofT ? t.asofT(String(v || "")) : String(v || "").replace("T", " ");
  }
  function msOf(s) {
    if (typeof s === "number") return s;
    s = String(s || "").trim(); if (!s) return NaN;
    var t = T(), ms = t ? t.parseT(s) : NaN;
    if (isFinite(ms)) return ms;
    if (/^\d{4}-\d\d-\d\d$/.test(s)) return Date.parse(s + "T12:00:00Z");
    return Date.parse(s);
  }
  /* a record's time read the way the page reads it (fmtTs): tsLabel first; a bare "YYYY-MM-DD HH:MM" with no label is a
     ThaiWater gauge time, which is Thai time */
  function recMs(r) {
    var t = T(), s = String(r.ts || ""), ms = r.tsLabel && t ? t.parseT(r.tsLabel) : NaN;
    if (isFinite(ms)) return ms;
    if (t && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(s)) return t.parseT(s);
    if (t && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(s)) return t.parseT(s, "Asia/Bangkok");
    return msOf(r.issued || s.slice(0, 10));
  }
  function ago(ms) {
    if (!isFinite(ms)) return "";
    var m = Math.round((Date.now() - ms) / 6e4);
    if (m < 0) return "";
    return m < 2 ? "just now" : m < 60 ? m + " min ago" : m < 48 * 60 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago";
  }

  /* My countries and "new since you last looked" (assets/osap-mycountries.js) */
  function MY() { return window.OSAP_MYCC || null; }
  var CC = "", recs = function () { return (window.TSAP && window.TSAP.records) || []; };
  function countries() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll("#country-seg button[data-cc]"), function (b) {
      var c = b.cloneNode(true), n = c.querySelector(".n"); if (n) n.remove();
      out.push({ id: b.getAttribute("data-cc"), name: c.textContent.trim() || b.getAttribute("data-cc").toUpperCase() });
    });
    /* World first, then the countries by name */
    out.sort(function (a, b) { return (b.id === "ww") - (a.id === "ww") || a.name.localeCompare(b.name); });
    return out;
  }
  /* any country's name, for a World story filed under it */
  function cName(id) { var w = (window.ASAP_WORLD || []).filter(function (x) { return x.id === id; })[0]; return w ? w.name : String(id || "").toUpperCase(); }
  /* an open US state (?st=NM, see SUB-AREAS in index.html) adds its own outlets' news to the United States' page. The drop-down
     named only the United States then, and picking it did nothing (QA note 2027-01-01: "stuck on New Mexico news") */
  function usState() { var s = window.OSAP_SUB; return s && s.cc === CC ? s : null; }
  function openCountry(cc) {
    if (!cc || /^st:/.test(cc) || (cc === CC && !usState())) return;
    ssSet(OPEN_KEY, "1");
    var q = new URLSearchParams(location.search); q.delete("st");
    var s = String(q) ? "?" + q : "", hash = "#" + (cc === "th" ? "" : cc + "/") + "timeline";
    /* a new query loads a new page by itself; a new hash alone needs the reload */
    if (s !== location.search) { location.href = location.pathname + s + hash; return; }
    location.hash = hash; location.reload();
  }
  function countryName() {
    var b = document.querySelector('#country-seg button[data-cc="' + CC + '"]'), w = (window.ASAP_WORLD || []).filter(function (x) { return x.id === CC; })[0];
    if (b) { var c = b.cloneNode(true), n = c.querySelector(".n"); if (n) n.remove(); if (c.textContent.trim()) return c.textContent.trim(); }
    return w ? w.name : CC.toUpperCase();
  }

  /* ---------- weather: the page's forecast snapshot, topped up with a live read ---------- */
  function wxPlaces() {
    var f = window.ASAP_WXF, pts = f && f.points ? (f.points[CC] || []) : [];
    var c = CAPS[CC], out = pts.length ? pts.map(function (p) { return { name: p.name, lat: p.lat, lon: p.lon, days: p.days || [], snap: f.asof }; }) : c ? [{ name: c[0], lat: c[1], lon: c[2], days: [], snap: "" }] : [];
    /* the province or spot chosen here or in the Weather tab comes first */
    var X = window.OSAP_WX, pl = X && X.placePoint ? X.placePoint(CC) : null;
    /* then, with "Use my location" on (assets/osap-locate.js), the app's own forecast point nearest the person: the position
       itself is never sent to the weather service */
    var me = window.OSAP_LOC && window.OSAP_LOC.here();
    if (me && me.cc === CC && out.length > 1) {
      var k = 0, bd = Infinity, cl = Math.cos(me.lat * Math.PI / 180);
      out.forEach(function (p, i) { var d = Math.pow((p.lon - me.lon) * cl, 2) + Math.pow(p.lat - me.lat, 2); if (d < bd) { bd = d; k = i; } });
      if (k > 0) out.unshift(out.splice(k, 1)[0]);
    }
    if (pl && !out.some(function (p) { return p.name === pl.name; })) out.unshift({ name: pl.name, lat: pl.lat, lon: pl.lon, days: [], snap: "" });
    return out;
  }
  var wxLive = {}, wxBusy = {}, wxErr = {};
  function wxKey(p) { return "osap-today-wx-" + p.lat.toFixed(2) + "," + p.lon.toFixed(2); }
  function wxFetch(p, cb) {
    var k = wxKey(p), c = lsGet(k);
    /* cb runs only when a network read finishes, never straight away: render() calls this, so an immediate cb would redraw
       the screen in a loop and swallow every tap */
    if (c && c.at && Date.now() - c.at < WX_TTL) { wxLive[k] = c; return; }
    if (c) wxLive[k] = c; /* an older copy shows while the new one loads, marked with its time */
    if (wxBusy[k] || !navigator.onLine && c) return;
    wxBusy[k] = 1;
    var u = "https://api.open-meteo.com/v1/forecast?latitude=" + (+p.lat).toFixed(3) + "&longitude=" + (+p.lon).toFixed(3) + /* about 100 m, as the Weather tab asks: a chosen spot is never sent exactly */
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_gusts_10m,precipitation" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max" +
      "&timezone=auto&forecast_days=6";
    var ctl = window.AbortController ? new AbortController() : null, to = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(u, ctl ? { signal: ctl.signal } : {}).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (j) {
      clearTimeout(to); wxBusy[k] = 0; delete wxErr[k];
      var cur = j.current || {}, d = j.daily || {}, days = (d.time || []).map(function (t, i) {
        return { d: t, code: (d.weather_code || [])[i], tmax: (d.temperature_2m_max || [])[i], tmin: (d.temperature_2m_min || [])[i], p: (d.precipitation_sum || [])[i],
          pp: (d.precipitation_probability_max || [])[i], w: (d.wind_speed_10m_max || [])[i], g: (d.wind_gusts_10m_max || [])[i] };
      });
      var v = { at: Date.now(), cur: { t: cur.temperature_2m, feel: cur.apparent_temperature, rh: cur.relative_humidity_2m, code: cur.weather_code, w: cur.wind_speed_10m, g: cur.wind_gusts_10m, p: cur.precipitation,
        time: cur.time ? String(cur.time) : "", off: j.utc_offset_seconds }, days: days };
      wxLive[k] = v; lsSet(k, v); cb();
    }).catch(function (e) { clearTimeout(to); wxBusy[k] = 0; wxErr[k] = navigator.onLine ? "could not be read just now" : "offline"; cb(); });
  }
  var wxSel = 0;
  function num(v, d) { return v == null || !isFinite(v) ? "–" : (+v).toFixed(d || 0); }
  function fah(c) { return c == null || !isFinite(c) ? "–" : Math.round(c * 9 / 5 + 32) + ""; }
  function weatherHtml() {
    var P = wxPlaces();
    var X = window.OSAP_WX, RL = X && X.regions ? X.regions(CC, function () { if (open) render(); }) : null;
    var rsel = RL && RL.length ? '<select class="tdreg" data-tdreg aria-label="Choose a region"><option value="">Other region…</option>' +
      RL.map(function (n, i) { return '<option value="' + i + '">' + esc(n) + "</option>"; }).join("") + "</select>" : "";
    /* World has no single forecast: no card at all (owner 2026-12-19, news first), rather than a card that says so */
    if (!P.length && CC === "ww" && !rsel) return "";
    if (!P.length) return '<section class="tdcard"><div class="tdh"><h2>Weather</h2>' + rsel + '</div><p class="tdobs">' + (CC === "ww" ? "The world has no single forecast: pick a country for its weather. Cyclones and severe warnings worldwide are under Warnings and alerts." : "No forecast point is set up for this area yet.") + '</p></section>';
    if (wxSel >= P.length) wxSel = 0;
    var p = P[wxSel], L = wxLive[wxKey(p)], cur = L && L.cur, days = (L && L.days && L.days.length ? L.days : p.days).slice(0, 6);
    var h = '<section class="tdcard tdwx"><div class="tdh"><h2>Weather</h2>' +
      (P.length > 1 ? '<span class="tdplaces" role="group" aria-label="Place">' + P.map(function (x, i) {
        return '<button type="button" data-wx="' + i + '" aria-pressed="' + (i === wxSel) + '">' + esc(x.name) + "</button>"; }).join("") + "</span>" : '<span class="tdplace">' + esc(p.name) + "</span>") + rsel + "</div>";
    if (cur && cur.t != null) {
      var ct = cur.time ? Date.parse(cur.time + "Z") - (cur.off || 0) * 1000 : L.at;
      h += '<div class="tdnow"><span class="tdbig" aria-hidden="true">' + wxIcon(cur.code) + '</span><span class="tdtemp">' + num(cur.t) + '°C<span class="tdf"> / ' + fah(cur.t) + '°F</span></span><span class="tdnowd"><b>' +
        esc(WMO[cur.code] || "") + "</b><br>Feels like " + num(cur.feel) + "°C / " + fah(cur.feel) + "°F · humidity " + num(cur.rh) + "%<br>Wind " + num(cur.w) + " km/h, gusts " + num(cur.g) + " km/h</span></div>" +
        '<p class="tdsrc">Now at ' + esc(p.name) + ": model reading for " + esc(when(ct)) + (Date.now() - L.at > WX_TTL ? " (older copy, " + esc(wxErr[wxKey(p)] || "updating") + ")" : "") + "</p>";
    } else if (wxErr[wxKey(p)]) h += '<p class="tdobs">Current conditions ' + esc(wxErr[wxKey(p)]) + (days.length ? "; the forecast below is the last snapshot." : ".") + "</p>";
    else if (!days.length) h += '<p class="tdobs">Loading the weather…</p>';
    if (days.length) {
      var rain = days.filter(function (d) { return (d.pp || 0) >= 70 || (d.p || 0) >= 20; }).length, hot = days.filter(function (d) { return (d.tmax || 0) >= 38; }).length,
        wind = days.filter(function (d) { return (d.g || 0) >= 60; }).length;
      h += '<div class="tddays">' + days.map(function (d, i) {
        var dt = new Date(d.d + "T00:00:00Z"), nm = i === 0 ? "Today" : dt.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
        return '<div class="tdday' + ((d.g || 0) >= 60 || (d.p || 0) >= 50 ? " tdwarn" : "") + '" title="' + esc(WMO[d.code] || "") + (d.p != null ? ", " + num(d.p, 1) + " mm" : "") + (d.g != null ? ", gusts " + num(d.g) + " km/h" : "") + '">' +
          '<span class="tddn">' + esc(nm) + '</span><span class="tddi" aria-hidden="true">' + wxIcon(d.code) + '</span><span class="tddt"><b>' + num(d.tmax) + "°</b> " + num(d.tmin) + '°C</span><span class="tddf">' + fah(d.tmax) + "° " + fah(d.tmin) + "°F</span>" +
          '<span class="tddr">' + (d.pp != null ? num(d.pp) + "%" : "") + (d.p ? " · " + num(d.p, d.p < 10 ? 1 : 0) + " mm" : "") + "</span></div>";
      }).join("") + "</div>" +
        (rain || hot || wind ? '<p class="tdwxnote">' + [rain ? rain + " wet day" + (rain > 1 ? "s" : "") + " ahead" : "", hot ? hot + " very hot day" + (hot > 1 ? "s" : "") : "", wind ? "strong gusts on " + wind + " day" + (wind > 1 ? "s" : "") : ""].filter(Boolean).join(" · ") + "</p>" : "");
    }
    h += '<p class="tdsrc">Source: <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (national weather models blended, CC BY 4.0). ' +
      "Model output, not an official forecast: check official warnings below." + (L && L.days && L.days.length ? " Forecast read " + esc(when(L.at)) + "." : p.snap ? " Forecast snapshot " + esc(when(p.snap)) + (window.OSAP_EMPTY ? window.OSAP_EMPTY.ageNote(p.snap, 720) : "") + "." : "") + "</p>" +
      '<div class="tdlinks"><button type="button" class="tdlink" data-go="weather">Weather tab and warnings</button></div></section>';
    return h;
  }

  /* ---------- warnings and alerts ---------- */
  function xFeeds() { return (window.OSAP_XF || {}).feeds || {}; }
  function xItems() { var X = (window.OSAP_XC || {})[CC]; return X && X.items ? X.items : []; }
  function alertGroups() {
    var now = Date.now(), G = {}, out = [];
    /* one agency often sends the same warning once per zone (NWS: one coastal-waters storm warning for each forecast zone), with the
       same words each time; the card shows and counts it once */
    function alSeen(g, t) { var w = String(t || "").toLowerCase().replace(/\s+/g, " ").trim(); if (!w) return false; if (g.seen[w]) return true; g.seen[w] = 1; return false; }
    recs().forEach(function (r) {
      if (!r.live || r.news || r.social || (r.sev || 0) < 2) return;
      var ms = recMs(r);
      if (isFinite(ms) && now - ms > RECENT) return;
      var k = "r|" + (r.cat || r.layer) + "|" + (r.src && r.src.name);
      var g = G[k] || (G[k] = { kind: r.cat || r.layer, src: r.src ? r.src.name : "", status: r.type, sev: 0, n: 0, last: 0, items: [], seen: {} });
      if (alSeen(g, r.title)) return;
      g.n++; g.sev = Math.max(g.sev, r.sev || 0); if (isFinite(ms) && ms > g.last) g.last = ms;
      g.items.push({ id: r.id, title: r.title, ms: ms, sev: r.sev || 0, url: r.url });
    });
    var F = xFeeds();
    xItems().forEach(function (i) {
      var f = F[i.f] || {}, cat = f.cat || "";
      if (!/^(Hazards|Advisories|Health)$/.test(cat) || (i.s || 0) < 2) return;
      var ms = msOf(i.d);
      if (isFinite(ms) && now - ms > RECENT) return;
      var k = "x|" + (i.k || cat) + "|" + i.f;
      var g = G[k] || (G[k] = { kind: i.k || cat, src: f.name || f.org || i.f, status: "claim", sev: 0, n: 0, last: 0, items: [], seen: {} });
      if (alSeen(g, i.t)) return;
      g.n++; g.sev = Math.max(g.sev, i.s || 0); if (isFinite(ms) && ms > g.last) g.last = ms;
      g.items.push({ title: i.t, ms: ms, sev: i.s || 0, url: safeUrl(i.u) });
    });
    for (var k in G) { G[k].items.sort(function (a, b) { return b.sev - a.sev || (b.ms || 0) - (a.ms || 0); }); out.push(G[k]); }
    out.sort(function (a, b) { return b.sev - a.sev || b.last - a.last || b.n - a.n; });
    return out;
  }
  var ADVC = { 1: "tdl1", 2: "tdl2", 3: "tdl3", 4: "tdl4" };
  /* no alert listed: what was read, up to when, and what was not (assets/osap-empty.js), so a feed that is down is never read as calm */
  function alertsNone(other) {
    var w = window.ASAP_WARN, g = window.ASAP_GDACS, s = window.ASAP_STORMS, q = window.ASAP_QUAKES, C0 = window.OSAP_EMPTY;
    if (!C0) return "";
    var fs = w && w.feeds ? w.feeds.filter(function (f) { return CC === "ww" || f.cc === CC; }) : [];
    return C0.why({ what: (other ? "other " : "") + "official warning or live hazard for this area in the last 3 days", topic: "Warnings and alerts",
      cant: window.OSAP_XF || recs().length ? "" : "The feeds have not loaded yet.", note: "Check the national weather agency's own site as well.",
      src: (fs.length ? fs.map(function (f) { return { name: f.agency, ok: f.ok, asof: w.asof }; }) : [{ name: w ? "national weather warnings (no feed OSAP can read is set up here)" : "national weather warnings", ok: false }])
        .concat([["GDACS", g], ["tropical cyclones", s], ["USGS earthquakes", q]].map(function (x) { return { name: x[0], ok: !!x[1] && !(x[1].status || []).some(function (y) { return !y.ok; }), asof: x[1] && x[1].asof }; })) });
  }
  function alertsHtml() {
    var a = window.ASAP_ADV && window.ASAP_ADV.items ? window.ASAP_ADV.items[CC] : null, G = alertGroups();
    var h = '<section class="tdcard"><div class="tdh"><h2>Warnings and alerts</h2><span class="tdcount">' + (G.length ? G.reduce(function (s, g) { return s + g.n; }, 0) + " in the last 3 days" : "") + "</span></div>";
    if (a && a.level) {
      var link = safeUrl(a.link) || "https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html";
      h += '<a class="tdadv ' + (ADVC[a.level] || "") + '" href="' + esc(link) + '" target="_blank" rel="noopener noreferrer"><span class="tdlvl">Level ' + esc(a.level) + "</span><span><b>" + esc(a.level_text || "") + "</b>" +
        (a.place && a.title && !/^Level/.test(a.title) ? " · " + esc(a.title.replace(/\s*-\s*Level.*$/, "")) : "") + '<br><span class="tdsub">U.S. State Department travel advisory, a government statement' + (a.date ? ", issued " + esc(a.date) : "") + "</span></span></a>";
    }
    if (!G.length) h += alertsNone(!!a);
    /* a warning feed whose snapshot is old is named with its age, so "nothing reported" is not read as current */
    var EM = window.OSAP_EMPTY, late = EM ? [["ASAP_WARN", "Official warnings"], ["ASAP_GDACS", "Disaster alerts"], ["ASAP_ADV", "Travel advisories"]].filter(function (x) {
      return window[x[0]] && EM.ageNote(window[x[0]].asof, 180); }) : [];
    if (late.length) h += '<p class="tdobs">' + late.map(function (x) { return esc(x[1]) + " last read " + esc(when(window[x[0]].asof)) + EM.ageNote(window[x[0]].asof, 180); }).join("; ") + ".</p>";
    G.slice(0, 6).forEach(function (g) {
      var st = STATUS[g.status] || ["Source report", "claim"], top = g.items.slice(0, 2);
      h += '<div class="tdal tds' + g.sev + '"><div class="tdalh"><b>' + esc(g.kind) + "</b>" + (g.n > 1 ? ' <span class="tdn">' + g.n + "</span>" : "") +
        '<span class="tdtag ' + st[1] + '">' + st[0] + "</span></div>" + '<span class="tdsub tdalsrc">' + esc(g.src) + "</span>" +
        top.map(function (i) {
          var t = esc(i.title) + (isFinite(i.ms) ? ' <span class="tdt">' + esc(when(i.ms)) + "</span>" : "") + (MY() ? MY().newTag(CC, i.ms, 0) : "");
          return i.id ? '<button type="button" class="tdrow" data-rec="' + esc(i.id) + '" data-recu="' + esc(i.url || "") + '">' + t + "</button>"
            : i.url ? '<a class="tdrow" href="' + esc(i.url) + '" target="_blank" rel="noopener noreferrer">' + t + " ↗</a>" : '<span class="tdrow">' + t + "</span>";
        }).join("") + (g.n > 2 ? '<span class="tdmore">and ' + (g.n - 2) + " more</span>" : "") + "</div>";
    });
    if (G.length > 6) h += '<p class="tdobs">' + (G.length - 6) + " more kinds of alert are in the Alerts and Earthquakes and hazards tabs.</p>";
    h += '<div class="tdlinks"><button type="button" class="tdlink" data-go="alerts">All alerts</button><button type="button" class="tdlink" data-go="hazards">Live hazards map</button></div></section>';
    return h;
  }

  /* ---------- top stories ---------- */
  function events() {
    try { var E = window.OSAP_EVENTS; return E && E.lines ? E.lines() : E && E.list ? E.list() : []; } catch (e) { return []; }
  }
  /* the first record with each link, indexed once for the record list as it stands (it only grows or is replaced) */
  var BYU = { R: null, n: -1, m: null };
  function recByUrl(u) {
    if (!u) return null; var R = recs();
    if (BYU.R !== R || BYU.n !== R.length) { var m = new Map(); for (var i = 0; i < R.length; i++) if (R[i].url && !m.has(R[i].url)) m.set(R[i].url, R[i]); BYU = { R: R, n: R.length, m: m }; }
    var r = BYU.m.get(u); return r && r.url === u ? r : null;
  }
  /* A record gets a new id when a late file replaces the records it came with, and Today is not drawn again under a finger, so a
     pressed story can hold an old id: its report page then opened empty (29 Dec 2026). The same report is found by its link. */
  function liveId(id, u) {
    if (recs().some(function (r) { return r.id === id; })) return id;
    var r = recByUrl(u); return r ? r.id : id;
  }
  /* Top stories keep to the selected country. National outlets also carry world news (Bangkok Post's /world/ section, for
     example), so a headline is left out when it comes from a world section or names another country, unless the headline or
     its summary also names this country, its capital or its people. */
  var DEMS = { th: "Thai|Thais", us: "Americans?|US|U\\.S\\.|Trump|White House|Pentagon|Washington", gb: "British|Britain|Britons?|UK|U\\.K\\.|Labour party|Downing Street",
    cn: "Chinese|Xi Jinping", ru: "Russians?|Kremlin|Putin", ua: "Ukrainians?|Zelensky\\w*", il: "Israelis?|Netanyahu|Gaza", ps: "Palestinians?|Gaza|West Bank",
    ir: "Iranians?|Tehran", mx: "Mexicans?", ch: "Swiss", fr: "French", de: "Germans?", it: "Italians?", es: "Spanish|Spaniards?", gr: "Greeks?",
    tr: "Turkish|Turks", jp: "Japanese", kr: "South Koreans?|Korean", kp: "North Koreans?|Pyongyang", in: "Indians?|Modi", pk: "Pakistanis?",
    au: "Australians?", ca: "Canadians?", br: "Brazilians?", ar: "Argentines?|Argentinians?", ng: "Nigerians?", eg: "Egyptians?",
    sa: "Saudis?", sy: "Syrians?", iq: "Iraqis?", af: "Afghans?|Taliban", tw: "Taiwanese", ph: "Filipinos?|Philippine", id: "Indonesians?",
    my: "Malaysians?", vn: "Vietnamese", kh: "Cambodians?|Khmer", mm: "Burmese|Myanmar", la: "Lao|Laotians?", sg: "Singaporeans?",
    ve: "Venezuelans?", cu: "Cubans?", co: "Colombians?", bd: "Bangladeshis?", lk: "Sri Lankans?", np: "Nepalis?|Nepalese", nz: "New Zealanders?",
    pl: "Poles|Polish", nl: "Dutch", se: "Swedish|Swedes", no: "Norwegians?", ie: "Irish", pt: "Portuguese", za: "South Africans?",
    gu: "Guam|Guamanians?|CHamorus?|Chamorros?|Saipan|Tinian|CNMI|Northern Marianas?" };
  /* country and capital names that are also everyday words or common names */
  var AMBIG = /^(chad|jordan|georgia|turkey|niger|guinea|dominica|victoria|kingston|male|hamilton|nice|mali|oman|india|china)$/i;
  /* the original 28 areas are not in the world list or the capitals table, so their names and capitals are here (regex parts) */
  var A28 = { th: ["Thailand", "Bangkok"], vn: ["Vietnam|Viet Nam", "Hanoi|Ho Chi Minh City"], kh: ["Cambodia", "Phnom Penh"], la: ["Laos", "Vientiane"],
    mm: ["Myanmar", "Naypyidaw|Yangon"], ph: ["Philippines", "Manila"], my: ["Malaysia", "Kuala Lumpur"], sg: ["Singapore", "Singapore"],
    bn: ["Brunei", "Bandar Seri Begawan"], tl: ["Timor-Leste|East Timor", "Dili"], cn: ["China", "Beijing"], tw: ["Taiwan", "Taipei"],
    kp: ["North Korea", "Pyongyang"], kr: ["South Korea", "Seoul"], jp: ["Japan", "Tokyo"], oki: ["Okinawa", "Naha"], nz: ["New Zealand", "Wellington"],
    pg: ["Papua New Guinea", "Port Moresby"], pk: ["Pakistan", "Islamabad|Karachi|Lahore"], np: ["Nepal", "Kathmandu"], bt: ["Bhutan", "Thimphu"],
    bd: ["Bangladesh", "Dhaka"], lk: ["Sri Lanka", "Colombo"], mv: ["Maldives", "Mal[eé]"], id: ["Indonesia", "Jakarta"], au: ["Australia", "Canberra|Sydney|Melbourne"],
    mn: ["Mongolia", "Ulaanbaatar"] };
  /* Japan and Okinawa count as the same place for each other */
  function same(k) { return k === CC || (CC === "oki" && k === "jp") || (CC === "jp" && k === "oki"); }
  var placeRe = null, placeCc = null;
  function placeFilters() {
    if (placeCc === CC && placeRe) return placeRe;
    function q(x) { return String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
    var own = [q(countryName())], other = [];
    if (CAPS[CC]) own.push(q(CAPS[CC][0]));
    Object.keys(A28).forEach(function (k) { if (same(k)) own.push(A28[k][0], A28[k][1]); else other.push(A28[k][0], A28[k][1]); });
    (window.ASAP_WORLD || []).forEach(function (w) { if (w && w.name && !same(w.id) && !AMBIG.test(w.name)) other.push(q(w.name)); });
    Object.keys(CAPS).forEach(function (k) { var c = CAPS[k][0]; if (!same(k) && c && c.length > 3 && !AMBIG.test(c)) other.push(q(c)); });
    Object.keys(DEMS).forEach(function (k) { if (same(k)) own.push(DEMS[k]); else other.push(DEMS[k]); });
    var mine = own.join("|");
    try { placeRe = { here: new RegExp("\\b(" + mine + ")\\b", "i"), away: new RegExp("\\b(" + other.join("|") + ")\\b") }; } catch (e) { placeRe = { here: /$^/, away: /$^/ }; }
    placeCc = CC; return placeRe;
  }
  var WORLD_PATH = /\/(world|world-?news|international|global|foreign|abroad|overseas)(\/|$)/i;
  /* the answer for a record is kept while its words and link stay the same (the country never changes on a page) */
  var HERE = new WeakMap();
  function aboutHere(r) {
    var sig = (r.title || "") + "\u0001" + (r.detail || "") + "\u0001" + (r.place || "") + "\u0001" + (r.url || ""), c = HERE.get(r);
    if (c && c.s === sig) return c.v;
    var v = aboutHere0(r); HERE.set(r, { s: sig, v: v }); return v;
  }
  function aboutHere0(r) {
    /* World: every country's story is about here */
    if (CC === "ww") return true;
    /* New Mexico is a US state: "Mexico" inside it is not the country */
    function nm(x) { return String(x || "").replace(/\bNew Mexico\b/gi, "United States"); }
    var P = placeFilters(), t = nm(r.title), all = t + " " + nm(r.detail) + " " + nm(r.place);
    if (P.here.test(t)) return true;
    if (P.here.test(all)) return true;
    var path = ""; try { path = new URL(r.url).pathname; } catch (e) {}
    if (WORLD_PATH.test(path)) return false;
    return !P.away.test(t);
  }
  var EV_FRESH = 48 * 36e5;
  function outlet(n) { return String(n || "").replace(/\s*\(via [^)]*\)\s*$/i, "").replace(/\s+on MSN$/i, "").trim(); }
  /* the count of sources, or the outlets by name while the count is withheld (assets/osap-srcs.js) */
  function said(a, text, more) { var S = typeof window !== "undefined" && window.OSAP_SRCS; return S ? S.say(a, text, more) : text; }
  function named() { var S = typeof window !== "undefined" && window.OSAP_SRCS; return !!(S && S.list()); }
  function stories() {
    var now = Date.now(), out = [], used = {};
    events().forEach(function (ev) {
      /* a grouped story leads only while it is current: its latest report within EV_FRESH (a 4-day-old incident with 15
         outlets had headed Thailand's list on 14 Nov 2026, above that morning's news) */
      if (ev.all && isFinite(ev.to) && now - ev.to <= EV_FRESH) ev.all.forEach(function (u) { used[u] = 1; });
      if (!ev.reports || ev.reports.length < 2 || !isFinite(ev.to) || now - ev.to > EV_FRESH) return;
      /* a story none of whose reports is in English yet has only "de report from ZDF heute, not translated yet" as its line: it leads
         under Story coverage's headline for it, and without one it waits for its translation */
      /* the report whose headline leads comes first, so the line's link, picture, place and coverage bar are of that headline */
      if (ev.url) ev.reports.sort(function (a, b) { return (b.url === ev.url ? 1 : 0) - (a.url === ev.url ? 1 : 0); });
      var links = ev.reports.map(function (x) { return x.url; }), cv = ev.untr ? covOf({ links: links }) : null, title = ev.untr ? cv && cv.t : ev.title;
      if (!title) return;
      var r0 = null; for (var i = 0; i < ev.reports.length && !r0; i++) r0 = recByUrl(ev.reports[i].url);
      /* the story's picture: the first of its reports whose outlet gave one */
      var pic = "";
      for (var j = 0; j < ev.reports.length && !pic; j++) { var rj = recByUrl(ev.reports[j].url); if (rj && rj.img) pic = rj.img; }
      /* where the story is, for its locator map when no picture loads: the first of its reports placed on the map */
      var at = null;
      for (var k = 0; k < ev.reports.length && !at; k++) { var rk = recByUrl(ev.reports[k].url); if (rk && rk.lat !== null && isFinite(+rk.lat) && isFinite(+rk.lon) && (+rk.lat || +rk.lon)) at = rk; }
      if (!aboutHere(r0 && !ev.untr ? r0 : { title: title, url: ev.reports[0].url })) return;
      /* one outlet counts once, however it reached OSAP ("Amarin TV", "AmarinTV on MSN (via Bing News search)") */
      var srcs = {}; ev.reports.forEach(function (r) { srcs[outlet(r.source)] = 1; used[r.url] = 1; });
      /* the time "new since you last looked" goes by: its newest report that the count counts (a headline, or an official
         warning of some weight), so a story is never tagged New for an official post the header does not count */
      var nms = NaN, M = MY(); ev.reports.forEach(function (x) { var rx = recByUrl(x.url), m = rx && M && M.counted && M.counted(rx) ? recMs(rx) : NaN; if (m > nms || (isFinite(m) && !isFinite(nms))) nms = m; });
      out.push({ ev: true, pic: pic, at: at, links: links, title: title, n: Object.keys(srcs).length, ms: ev.to, nms: nms, rec: r0, url: ev.reports[0].url, src: Object.keys(srcs).slice(0, 3).join(", "), xb: ev.crossBorder,
        status: ev.reports.every(function (r) { return r.status === "Observed"; }) ? "observation" : "event", sev: ev.sev || 1 });
    });
    /* the three kept are picked by the count covSort ranks by: by this page's own count, a 34-outlet earthquake was dropped for 5-source
       stories once the neighbours' headlines had loaded (Indonesia, 1 Jan 2027) */
    out.forEach(function (s) { var c = covOf(s); s.pick = c ? c.n : s.n; });
    out.sort(function (a, b) { return b.pick - a.pick || b.n - a.n || b.ms - a.ms; });
    var one = new Set();
    out = out.filter(function (s) { var c = covOf(s); if (!c) return true; if (one.has(c)) return false; one.add(c); return true; }).slice(0, 3);
    out = withMost(out, used, now);
    var here = null; try { here = new RegExp("\\b(" + countryName().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (CAPS[CC] ? "|" + CAPS[CC][0] : "") + ")\\b", "i"); } catch (e) {}
    var news = recs().filter(function (r) { return r.news && !used[r.url] && !ROUTINE.test(r.title || "") && aboutHere(r); })
      .map(function (r) { var ms = recMs(r), t = r.title || "";
        return { r: r, ms: ms, sc: (TOPIC.test(t) ? 3 : 0) + (here && here.test(t) ? 2 : 0) + (now - ms < 12 * 36e5 ? 1 : 0) }; })
      .filter(function (x) { return isFinite(x.ms); });
    news.sort(function (a, b) { return b.sc - a.sc || b.ms - a.ms; });
    var recent = news.filter(function (x) { return now - x.ms <= NEWS_RECENT; });
    (recent.length >= 3 ? recent : news).slice(0, 9 - out.length).forEach(function (x) {
      var r = x.r;
      out.push({ pic: r.img, title: r.title, ms: x.ms, nms: x.ms, rec: r, url: r.url, src: r.src ? r.src.name : "", state: r.src && /State media/.test(r.src.kind || ""), mt: !!r.orig, status: r.type });
    });
    if (out.length < 4) {
      var F = xFeeds();
      xItems().filter(function (i) { return (F[i.f] || {}).cat === "Events"; }).map(function (i) { return { i: i, ms: msOf(i.d) }; })
        .sort(function (a, b) { return (b.ms || 0) - (a.ms || 0); }).slice(0, 6 - out.length).forEach(function (x) {
          out.push({ title: x.i.t, ms: x.ms, url: safeUrl(x.i.u), src: (F[x.i.f] || {}).name || x.i.f, status: "event" });
        });
    }
    return covSort(withBreaking(out, now));
  }
  /* ---------- the most reported stories (owner 2027-01-01) ----------
     The lines above and below are chosen from the headlines on this page, by this page's own grouping, topic words and time, so a story
     many outlets carried could be missing. The country's news file names its most reported stories of the last 24 hours ("most",
     tools/world_lib.mjs mostReported, any subject, every plan): the first MOST_SHOW about this country are always listed. */
  var MOST_SHOW = 3;
  function withMost(out, used, now) {
    var w = window.ASAP_NEWS, L = w && Array.isArray(w.most) ? w.most : [], t = w && w.asof ? Date.parse(String(w.asof).replace(" ", "T")) : NaN, k = 0;
    if (!L.length || !(now - t <= 864e5)) return out;
    L.forEach(function (m) {
      if (k >= MOST_SHOW || !m || !m.t || !safeUrl(m.u) || !aboutHere({ title: m.t, url: m.u })) return;
      var U = [m.u].concat(m.l || []), in_ = {}, rec = recByUrl(m.u), at = rec, pic = rec && rec.img || ""; U.forEach(function (u) { in_[u] = 1; });
      k++;
      /* already listed: a line whose headline is one of its reports, or half of whose links are, keeps its place by the larger count */
      var have = out.filter(function (s) { var l = s.links || [s.url], n = l.filter(function (u) { return in_[u]; }).length; return in_[s.url] || (n && n * 2 >= l.length); })[0];
      U.forEach(function (u) { used[u] = 1; });
      if (have) { have.most = Math.max(have.most || 0, m.n); return; }
      for (var i = 0; i < U.length && !(rec && at && pic); i++) { var r = recByUrl(U[i]); if (r) { rec = rec || r; pic = pic || r.img || ""; if (!(at && at.lat != null) && r.lat != null) at = r; } }
      out.push({ ev: true, most: m.n, pic: pic, at: at || rec, links: U, title: m.t, n: m.n, ms: Date.parse(String(m.d).slice(0, 16) + "Z"), nms: rec ? recMs(rec) : NaN, rec: rec, url: m.u,
        src: (m.o || [m.s]).join(", "), state: !!m.st, mt: !!m.mt, status: "event" });
    });
    return out;
  }
  /* ---------- breaking stories (owner 2026-12-28, the US strike on Havana: "How do we get big stories like that at the top of our feed
     right away??") ----------
     data/live/breaking.js (rules breaking-v2, tools/breaking_lib.mjs) names the stories many outlets have only just started to
     report, for World and each country, on every plan. They lead Top stories, above older stories more outlets have carried over
     three days. The mark says how fast a story is spreading, never that it is true, and goes when the file is over 3 hours old. */
  var BRK = { asked: false }, BRK_LIVE = 3 * 36e5;
  function brkLoad() {
    if (BRK.asked) return; BRK.asked = true;
    var u = "data/live/breaking.js?t=" + Math.floor(Date.now() / 12e4); if (window.OSAP_DATA && !window.OSAP_DATA.ok(u)) return;
    var s = document.createElement("script"); s.src = u; s.async = true;
    s.onload = s.onerror = function () { s.remove(); if (open && window.OSAP_BREAKING) renderSoon(); };
    document.head.appendChild(s);
  }
  function brkNow(now) {
    var B = window.OSAP_BREAKING, t = B ? Date.parse(String(B.asof || "").replace(" ", "T")) : NaN;
    return isFinite(t) && now - t <= BRK_LIVE && B.areas && Array.isArray(B.areas[CC]) ? B.areas[CC] : [];
  }
  function withBreaking(out, now) {
    brkNow(now).forEach(function (b, at) {
      if (!b || !b.t || !safeUrl(b.u)) return;
      var L = [b.u].concat(b.l || []), in_ = {}, rec = recByUrl(b.u), pic = rec && rec.img || ""; L.forEach(function (u) { in_[u] = 1; });
      for (var i = 0; i < L.length && !(rec && pic); i++) { var r = recByUrl(L[i]); if (r) { rec = rec || r; pic = pic || r.img || ""; } }
      /* the same story's other lines give way to the one that leads: a line whose headline is one of its reports, or half of whose links are */
      out = out.filter(function (s) { var l = s.links || [s.url], n = l.filter(function (u) { return in_[u]; }).length; return !in_[s.url] && (n * 2 < l.length || !n); });
      out.push({ brk: b, brkAt: at, pic: pic, at: rec, links: L, title: b.t, n: b.n, ms: Date.parse(b.d0 + "Z"), nms: rec ? recMs(rec) : NaN, rec: rec, url: b.u, src: b.s, state: !!b.st, mt: !!b.mt, status: "event" });
    });
    return out;
  }
  /* ---------- the coverage bar on every story (owner 2026-12-21, Today step two) ----------
     Story coverage's file for the open country (data/live/stories/<cc>.js, tools/news_stories.mjs; loaded by
     assets/osap-coverage.js when Today shows) groups every outlet OSAP reads that carried a story in the last 72 hours. A Top
     story whose link is one of those outlets' links gets that story's bar: how many outlets carried it, at most how many
     separate voices that is (tools/voices_lib.mjs: wire copy, "citing Reuters" and outlets of one owner fold together; an
     upper bound, never a rating), the state / public / private split, and the earliest report OSAP holds. Counts are a floor:
     a story told in other words is missed. */
  var COV = { S: null, m: null };
  function covMap() {
    var S = window.OSAP_STORIES;
    if (!S || S.cc !== CC || !Array.isArray(S.stories)) return null;
    if (COV.S === S) return COV.m;
    var m = new Map();
    S.stories.forEach(function (st) {
      if (!st || !(st.n >= 2)) return;
      [st.u].concat((st.src || []).map(function (r) { return r && r[5]; })).forEach(function (u) { if (u && !m.has(u)) m.set(u, st); });
    });
    COV.S = S; COV.m = m; return m;
  }
  function covOf(s) {
    var m = covMap(); if (!m) return null;
    var L = s.links || [s.url], best = null, own = !s.brk && s.url && m.get(s.url);
    /* the story its headline belongs to, before any other story one of its reports is in */
    if (own) return own;
    for (var i = 0; i < L.length; i++) { var st = L[i] && m.get(L[i]); if (st && (!best || st.n > best.n)) best = st; }
    return best;
  }
  /* the most-carried story leads (owner 2026-12-21: a 2-outlet story led over 10- and 7-outlet ones because only stories with a
     report in the last day were ranked): every story goes by how many outlets carried it, Story coverage's count where it
     holds the story (its 72-hour window, not Today's own grouping, which sees only the headlines on this page), else Today's
     own source count; ties go to more separate voices, then the newest first order. A story breaking now comes before all of them */
  function covSort(out) {
    out.forEach(function (s, i) { s.i = i; s.cov = covOf(s); s.covN = s.cov ? s.cov.n : Math.max(s.n || 1, s.most || 0); s.covV = s.cov && s.cov.v > 0 ? s.cov.v : s.covN; });
    out.sort(function (a, b) { return (a.brk ? a.brkAt : 99) - (b.brk ? b.brkAt : 99) || b.covN - a.covN || b.covV - a.covV || a.i - b.i; });
    /* two lines Story coverage counts as one story are listed once */
    var seen = new Set(); return out.filter(function (s) { if (!s.cov) return true; if (seen.has(s.cov)) return false; seen.add(s.cov); return true; });
  }
  function covHtml(c) {
    var k = c.k || {}, n = c.n, parts = [], h = '<span class="tdcov"><span class="tdcovb" aria-hidden="true">';
    ["state", "public", "other"].forEach(function (x) { if (k[x]) h += '<i class="tdcv-' + x + '" style="width:' + (100 * k[x] / n).toFixed(1) + '%"></i>'; });
    h += "</span>";
    var nk = function (x) { return named() ? "" : x + " "; };
    if (k.state) parts.push(nk(k.state) + "state media");
    if (k.public) parts.push(nk(k.public) + "public");
    if (k.other) parts.push(nk(k.other) + "private or independent");
    /* a feed that gives only a date reads as 00:00: that is a day, not a time */
    var d0s = String(c.d0 || ""), d0 = Date.parse(d0s.slice(0, 16) + ":00Z"), dayOnly = /T00:00/.test(d0s);
    h += '<span class="tdcovt"><b>' + esc(said((c.src || []).map(function (r) { return r[0]; }), n + " outlets", (c.src || []).length < n)) + "</b>" + (c.v > 0 && !named() ? (fullLocked() ? ' · <button type="button" class="tdvlock" data-tdplans>How many separate voices <span class="tdmid">Full</span></button>' : " · at most <b>" + c.v + " separate " + (c.v === 1 ? "voice" : "voices") + "</b>") : "") +
      " · " + esc(parts.join(", ")) + (isFinite(d0) ? " · earliest report OSAP holds " + esc(dayOnly ? new Date(d0).toUTCString().slice(5, 16).replace(/^0/, "") + " (date only)" : when(d0)) : "") + "</span>";
    if (c.b === "state-only") h += '<span class="tdtag claim">Only state media carried it</span>';
    return h + "</span>";
  }
  /* Grouping every report into stories (OSAP_EVENTS.list, the same grouping the timeline uses) takes about 0.8 s on a phone.
     The first time Today opens, the screen is drawn first with this card saying so, and the stories fill in once the loading
     cover has faded (0.25 s, assets/osap-start.js), so the fade is not held up; the grouping is kept, so the timeline behind Today reuses it (tests/speed_budget.mjs). */
  var storiesOk = false, storiesAsked = false;
  function storiesLater() {
    if (storiesOk) return false;
    if (!storiesAsked) { storiesAsked = true; requestAnimationFrame(function () { setTimeout(function () { storiesOk = true; if (open) render(); }, 300); }); }
    return true;
  }
  /* Sort menu on Top stories (owner 2026-12-21): most reported (the default: covSort), newest first or oldest first by each
     story's latest report. The choice is kept on this device (localStorage "osap-today-sort"); the first story leads either way. */
  var SORT_KEY = "osap-today-sort", SORTS = [["most", "Most reported"], ["new", "Newest first"], ["old", "Oldest first"]];
  function sortWay() { var v = lsGet(SORT_KEY); return v === "new" || v === "old" ? v : "most"; }
  function sortStories(S) {
    var w = sortWay(); if (w === "most") return S;
    var t = function (s) { return isFinite(s.ms) ? s.ms : -Infinity; };
    return S.slice().sort(function (a, b) { return (w === "new" ? t(b) - t(a) : t(a) - t(b)) || (a.i || 0) - (b.i || 0); });
  }
  function sortHtml() {
    var w = sortWay();
    return '<label class="tdsort"><span class="tdvh">Sort stories</span><select data-tdsort aria-label="Sort stories">' +
      SORTS.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === w ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label>";
  }
  var toolsAsked = {};
  function storiesHtml() {
    brkLoad();
    if (storiesLater()) return '<section class="tdcard tdnews" aria-busy="true"><div class="tdh"><h2>Top stories</h2><span class="tdcount"></span></div><p class="tdmore">Gathering top stories…</p></section>';
    var S = sortStories(stories()), w = window.ASAP_NEWS, E = window.OSAP_EMPTY, now = Date.now();
    TOOLS.S = S; S.forEach(function (x, i) { x.ti = i; });
    /* The open country's grouped stories, so each story's button opens its whole trail (World loads per story, on a press) */
    /* asked once per country: load() answers at once when the file is already in (or failed), and a redraw from that answer
       came straight back here, so Today redrew itself every 60 ms for as long as it was open on a country, which left a phone
       no time to answer a tap (owner 2026-12-21: "No buttons work at all"; tests/today_render_loop_smoke.mjs) */
    if (CC !== "ww" && window.OSAP_THREADSQ && !toolsAsked["t" + CC]) { toolsAsked["t" + CC] = 1; window.OSAP_THREADSQ.load(CC, function () { if (open) renderSoon(); }); }
    var h = '<section class="tdcard tdnews"><div class="tdh"><h2>Top stories</h2><span class="tdcount">' + (w && w.asof && S.some(function (x) { return x.rec && x.rec.news; }) ? "news read " + esc(when(w.asof)) + (E ? E.ageNote(w.asof, 120) : "") : "") + "</span>" + (S.length > 1 ? sortHtml() : "") + (window.OSAP_REFRESH ? '<button type="button" class="tdlink tdrefresh" data-tdrefresh title="Get the newest news, alerts and weather">' + (window.OSAP_UPDATE && window.OSAP_UPDATE.label() || "Refresh") + "</button>" : "") + "</div>";
    /* no headline for this country in the last 24 hours: say so, and offer its older items and nearby countries' news
       (assets/osap-empty.js) instead of a blank card or an old list presented as today's */
    var newest = -Infinity;
    recs().forEach(function (r) { if (r.news && !r.xcc) { var ms = recMs(r); if (isFinite(ms) && ms > newest) newest = ms; } });
    if (E && (w || newest > 0) && !(now - newest <= E.DAY)) {
      var inDay = function (s) { return isFinite(s.ms) && now - s.ms <= E.DAY; }, older = S.filter(function (s) { return !inDay(s); });
      h += E.newsHtml({ cc: CC, name: countryName(), newest: newest > 0 ? newest : NaN, olderHtml: older.map(storyHtml).join(""), olderN: older.length });
      S = S.filter(inDay);
    } else if (!S.length) h += E ? E.why({ topic: "Headlines", file: "data/live/news/" + CC + ".js", cant: "No headlines have loaded for this area. The Open data tab has the global feeds." }) : "";
    /* the first story leads, larger, as on a news front page */
    h += S.map(function (s, i) { return storyHtml(s, i === 0); }).join("");
    h += '<div class="tdlinks"><button type="button" class="tdlink" data-go="news">All local news</button><button type="button" class="tdlink" data-go="timeline">Timeline</button></div></section>';
    return h;
  }
  /* Every story carries a picture (owner 2026-12-19): where the outlet gave none, or its picture fails to load, a locator map
     shows where the story is, drawn from the app's own world outline (assets/world-watermark.svg, already cached, no outside
     host asked). Miller projection, as tools/world_watermark.py draws it. */
  function miller(lat) { var r = Math.max(-89, Math.min(89, lat)) * Math.PI / 180; return 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * r)); }
  var WM = { W: 2000, H: 980, YN: miller(83), K: 2000 / (2 * Math.PI) };
  function locHtml(s, lead) {
    var r = s.at || s.rec || {}, lat = +r.lat, lon = +r.lon, place = r.place || "";
    if (s.cov && s.cov.pl && !(r.lat != null && isFinite(lat))) { lat = s.cov.pl.la; lon = s.cov.pl.lo; place = s.cov.pl.n; r = { lat: lat }; }
    if (r.lat === null || !(isFinite(lat) && isFinite(lon) && (lat || lon))) {
      /* else the capital of the story's country: the open country's, or on World the country Story coverage files it under */
      var cc = CC === "ww" && s.cov && s.cov.cc ? s.cov.cc : CC, c = CAPS[cc];
      lat = c ? c[1] : NaN; lon = c ? c[2] : NaN; if (c && !place) place = cc === CC ? countryName() : cName(cc);
    }
    var vb = "0 0 " + WM.W + " " + WM.H, dot = "";
    if (isFinite(lat) && isFinite(lon)) {
      var x = (lon + 180) / 360 * WM.W, y = (WM.YN - miller(lat)) * WM.K, w = lead ? 640 : 220, hh = lead ? 360 : 165; /* the lead's wide picture shows a wider region */
      vb = Math.round(Math.max(0, Math.min(WM.W - w, x - w / 2))) + " " + Math.round(Math.max(0, Math.min(WM.H - hh, y - hh / 2))) + " " + w + " " + hh;
      dot = '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="9" class="tdlocr"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.5" class="tdlocd"/>';
    }
    return '<svg class="tdlocm" viewBox="' + vb + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><image href="assets/world-watermark.svg" width="' + WM.W + '" height="' + WM.H + '"/>' + dot + "</svg>" +
      '<span class="tdlocn">' + (place ? esc(place) : isFinite(lat) ? "" : "Place not stated") + "</span>";
  }
  /* Story tools on every Top story (owner 2026-12-21: "I want every story to have the options that OSAP claims to have- and i
     dont want to have to look for the feature"): Follow the trail, right under the story instead of only inside Story coverage,
     holds them all. A story is found in its country's grouped stories by any of its outlets' links (OSAP_THREADSQ.ofLinks); on
     World each story's own country file loads when the button is pressed. The trail is on every plan (owner 2026-12-30). */
  var TOOLS = { S: [] };
  function fullLocked() { var T = window.OSAP_TIER; return !!(T && T.on && T.on() && T.allows && !T.allows("full")); }
  /* on World, a story's own country: from Story coverage where the plan has it, else from the headline's own record in World news
     (tools/news_stories.mjs writes cc there), which every plan has */
  var WCC = { N: null, m: {}, none: [] };
  function newsCc(s) {
    var N = window.ASAP_NEWS, L = N && N.items && N.items.ww; if (!Array.isArray(L)) L = WCC.none;
    if (WCC.N !== L) { WCC = { N: L, m: {}, none: WCC.none }; L.forEach(function (x) { if (x && x.link && /^[a-z]{2,3}$/.test(x.cc || "") && x.cc !== "ww") WCC.m[x.link] = x.cc; }); }
    var U = storyLinks(s); for (var i = 0; i < U.length; i++) if (WCC.m[U[i]]) return WCC.m[U[i]];
    return s.brk && /^[a-z]{2,3}$/.test(s.brk.cc || "") && s.brk.cc !== "ww" ? s.brk.cc : ""; // a story breaking now names its country itself
  }
  function storyCc(s) { return CC === "ww" ? (s.cov && s.cov.cc) || newsCc(s) : CC; }
  function storyLinks(s) {
    var L = (s.links || [s.url]).slice();
    if (s.cov) { L.push(s.cov.u); (s.cov.src || []).forEach(function (r) { if (r) L.push(r[5]); }); }
    return L.filter(Boolean);
  }
  function threadOf(s) { var Q = window.OSAP_THREADSQ, cc = storyCc(s); return Q && cc ? Q.ofLinks(cc, storyLinks(s)) : null; }
  /* Follow the trail (assets/osap-followtrail.js), on every story with or without a grouped one: its original, who else carried it and
     the document behind it. The full page report carries the same section in the report itself, so the button is left out there. */
  function followHtml(s) {
    return window.OSAP_FOLLOW ? window.OSAP_FOLLOW.btn({ u: s.url, t: s.title, s: s.src, d: isFinite(s.ms) ? new Date(s.ms).toISOString() : "", c: storyCc(s) || CC, l: storyLinks(s) }, "tdtool") : "";
  }
  /* One button a story (31 Dec 2026, the trail's five buttons became one): a story OSAP groups opens its whole trail
     (assets/osap-threads.js), with the map, sharing, the claim ledger and the source inside; any other story opens the report's own
     trail, which says why there is no chain of outlets yet. The full page report carries that section itself. */
  function toolsHtml(s, i, page) {
    var Q = window.OSAP_THREADSQ; if (!Q) return page ? "" : followHtml(s);
    var cc = storyCc(s), b = threadOf(s) || (CC === "ww" && cc && !Q.get(cc))
      ? '<button type="button" class="tdtool" data-tdtool="deep" data-tdi="' + i + '" title="The story in layers, who reported it and who repeated it, the timeline, published checks, the map, sharing and the document behind it">Follow the trail</button>'
      : page ? "" : followHtml(s);
    return b && '<span class="tdacts">' + b + "</span>";
  }
  function toolGo(btn) {
    var s = TOOLS.S[+btn.getAttribute("data-tdi")], Q = window.OSAP_THREADSQ;
    if (!s || !Q) return;
    var cc = storyCc(s);
    Q.load(cc, function () {
      var th = threadOf(s), p = btn.parentNode;
      if (th) { Q.open(cc, th.id); return; }
      // World, once the country's file is in: no grouped story after all, so the report's own trail opens instead
      if (p && window.OSAP_FOLLOW) { p.innerHTML = followHtml(s); var f = p.querySelector("[data-follow]"); if (f) f.click(); }
    });
  }
  /* A report opened from Today shows as a full page (owner 2026-12-21: "when i click on a report from the today page, I want it to
     take me to a full page report with all the options available on that page. currently it brings me to the map"): the same
     report the map's side panel draws (index.html select(), into #td-rp: picture and where it ran, Where, When, sources, the
     original language, Related reports, See on map, Share), with the story's coverage bar and Follow the trail above it. Back returns to Today where it was; See on map leaves for the map. Read-only. */
  var page = null, pageBack = null;
  function pageClose(keepToday) {
    if (!page || page.hidden) return;
    page.hidden = true; document.documentElement.classList.remove("td-page");
    var rp = page.querySelector("#td-rp"); if (rp) rp.innerHTML = "";
    if (!keepToday && pageBack && pageBack.isConnected) try { pageBack.focus(); } catch (e) {}
  }
  /* Who carried it: the outlets behind the coverage count, each with its headline and link (Story coverage's own list,
     assets/osap-coverage.js). The page said "40 outlets" and then "Related reports (0)" on World, whose records hold one
     headline a story, so the count had nothing behind it (QA note 2026-12-21). Folded, so the report stays near the top. */
  /* the story's own link is on a subscription site: say so, and name another outlet that carried it (assets/osap-readable.js),
     from Story coverage's list for the story and from the reports Today grouped into it */
  function subHtml(s) {
    var Q = window.OSAP_COVERAGEQ, G = window.OSAP_READABLE, u = safeUrl(s.url); if (!Q || !Q.subLine || !G || !G.gated(u)) return "";
    var rows = (s.links || []).map(function (l) { var r = recByUrl(l); return r && [r.src ? outlet(r.src.name) : "", r.src && /State media/.test(r.src.kind || "") ? "state" : "other", "", "", "", l, r.title, r.orig ? 1 : 0]; });
    return Q.subLine(((s.cov && s.cov.src) || []).concat(rows.filter(function (r) { return r && r[0]; })), u, s.title);
  }
  function carriedHtml(c) {
    var Q = window.OSAP_COVERAGEQ, n = c && c.src ? c.src.length : 0; if (!Q || !Q.rows || !n) return "";
    return '<details class="cvsrc tdpgsrc"><summary>Who carried it' + (named() ? "" : ": " + (c.n > n ? n + " of " + c.n : n) + " outlets") + "</summary><ul>" + Q.rows(c) + "</ul></details>";
  }
  function pageOpen(id, s, u) {
    var T = window.TSAP; if (!T || !T.select) return;
    id = liveId(id, u);
    if (!page) {
      page = document.createElement("div"); page.id = "td-page"; page.setAttribute("role", "dialog"); page.setAttribute("aria-modal", "true"); page.setAttribute("aria-label", "Report");
      page.innerHTML = '<div class="tdpg"><div class="tdpgbar"><button type="button" class="tdpgback" data-pgback>‹ Back to Today</button></div><div class="tdpgtop"></div><div class="sec" id="td-rp" data-page></div></div>';
      page.addEventListener("click", function (e) {
        var t = e.target, b;
        if (!t || !t.closest) return;
        if (t.closest("[data-pgback]")) { pageClose(); return; }
        b = t.closest("[data-tdtool]"); if (b) { toolGo(b); return; }
        b = t.closest("[data-tdplans]"); if (b) { if (window.OSAP_TIER && window.OSAP_TIER.open) window.OSAP_TIER.open(); return; }
        /* the report's own close button, and See on map (which then shows the story on the map), leave the page */
        if (t.closest("#td-rp .pkghead .x")) { pageClose(); return; }
        /* See on map: the report moves to the map's own panel (so the info box's Full details and Related open there) and that
           panel's See on map shows it, exactly as from the map */
        if (t.closest("#td-rp [data-seemap]")) {
          e.preventDefault(); e.stopPropagation();
          var rid = liveId(page.getAttribute("data-rec"), page.getAttribute("data-recu")), T2 = window.TSAP;
          pageClose(true); hide();
          if (T2 && rid) { T2.setView("timeline"); T2.select(rid, undefined); var sb = document.querySelector("#tl-pkg .pkghead [data-seemap]"); if (sb) sb.click(); }
        }
      }, true);
      document.body.appendChild(page);
    }
    pageBack = document.activeElement; page.setAttribute("data-rec", id); page.setAttribute("data-recu", u || "");
    var top = page.querySelector(".tdpgtop");
    /* a grouped story's headline is the story's; the report below is its first outlet's, under that outlet's own words */
    var rec = (T.records || []).filter(function (r) { return r.id === id; })[0], own = s && rec && String(rec.title || "").trim() !== String(s.title || "").trim();
    top.innerHTML = s ? (own ? '<h1 class="tdpgh">' + esc(s.title) + "</h1>" : "") + (s.cov ? covHtml(s.cov) : "") + subHtml(s) + (isFinite(s.ti) ? toolsHtml(s, s.ti, true) : "") + carriedHtml(s.cov) +
      (own ? '<p class="tdpgfrom">One outlet\'s report on this story:</p>' : "") : "";
    top.hidden = !top.innerHTML;
    var rp = page.querySelector("#td-rp"); rp.hidden = false;
    page.hidden = false; page.scrollTop = 0; document.documentElement.classList.add("td-page");
    T.select(id, undefined, "td-rp");
    rp.hidden = false;
    var h = page.querySelector(".tdpgback"); if (h) h.focus();
  }
  /* where the story is, beside its outlet and time (onboarding note 29 Dec 2026: "just about all of them didn't have a where"): the
     same answer the report's Where row gives (index.html whereOf). A story that names no place shows none here */
  function whereTxt(s) {
    var W = window.TSAP && window.TSAP.whereOf, r = s.at || s.rec; if (!W || !r) return "";
    var w = W(r); return w.none ? "" : w.main;
  }
  function storyHtml(s, lead) {
      lead = lead === true;
      /* the outlet's own picture, loaded through OSAP's server (assets/osap-pic.js) so the outlet never sees the reader, small and lazy: a fixed 96 x 72 box, so the list does not
         move as pictures arrive, and a picture that fails leaves the empty box. Stories without one keep the full width. */
      var h = "", pic = window.OSAP_PIC ? window.OSAP_PIC(s.pic || (s.rec && s.rec.thumb) || "") : "", st = STATUS[s.status] || STATUS.event, url = safeUrl(s.url);
      h += '<article class="tdst' + (pic ? " haspic" : " nopic") + (lead ? " tdlead" : "") + '"' + (isFinite(s.nms) ? ' data-new="' + s.nms + '"' : "") + (isFinite(s.ms) ? ' data-ms="' + s.ms + '"' : "") + '>' +
        '<span class="tdpic">' + locHtml(s, lead) + (pic ? '<img src="' + esc(pic) + '" alt="" width="' + (lead ? 640 : 96) + '" height="' + (lead ? 360 : 72) + '" loading="' + (lead ? "eager" : "lazy") + '" decoding="async" fetchpriority="' + (lead ? "high" : "low") + '" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'">' : "") + "</span>" +
        '<div class="tdstb">' + (s.rec ? '<button type="button" class="tdsth" data-rec="' + esc(s.rec.id) + '" data-recu="' + esc(s.rec.url || "") + '"' + (isFinite(s.ti) ? ' data-tdi="' + s.ti + '"' : "") + '>' + esc(s.title) + "</button>"
          : url ? '<a class="tdsth" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + "</a>" : '<span class="tdsth">' + esc(s.title) + "</span>") +
        (s.cov ? covHtml(s.cov) : "") +
        '<span class="tdsub">' + (s.ev && !s.cov && !named() ? "<b>" + s.n + " sources</b>: " : "") + esc(s.src) + (isFinite(s.ms) ? " · " + esc(ago(s.ms) || when(s.ms)) : "") + (whereTxt(s) ? '<span class="tdwhere">Where: ' + esc(whereTxt(s)) + "</span>" : "") + "</span>" +
        '<span class="tdtags">' + (MY() ? MY().newTag(CC, s.nms) : "") + (s.brk ? '<span class="tdtag brk" title="Many outlets have only just started to report this. It says how fast the story is spreading, not that it is confirmed.">Breaking' + (named() ? "" : " · " + s.brk.n + " outlets in 3 hours") + "</span>" : "") + '<span class="tdtag ' + st[1] + '">' + st[0] + "</span>" + (s.state ? '<span class="tdtag claim">State media</span>' : "") +
        (s.mt ? '<span class="tdtag mt">Machine translated</span>' : "") + (s.xb ? '<span class="tdtag xb">Across the border</span>' : "") +
        (url && s.rec ? '<a class="tdsrcl" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Source ↗</a>' : "") + "</span>" + subHtml(s) +
        (isFinite(s.ti) ? toolsHtml(s, s.ti) : "") + "</div></article>";
      return h;
  }

  /* ---------- new since the last visit (the same baseline as "What's new") ---------- */
  function newHtml() {
    var W = window.OSAP_WORK, s = lsGet("osap-seen-" + CC);
    var h = '<section class="tdcard"><div class="tdh"><h2>New since your last visit</h2>';
    if (!W || !W.keyOf) return h + '</div><p class="tdobs">Loading…</p></section>';
    if (!s || !Array.isArray(s.base)) return h + '</div><p class="tdobs">This is your first visit to ' + esc(countryName()) + " on this device. Next time, reports added since then show here.</p></section>";
    var base = {}; s.base.forEach(function (k) { base[k] = 1; });
    /* one row per story, the same list and count as "What's new" (a headline is also filed under its topic layer) */
    var N = (W.fresh ? W.fresh(recs(), base) : recs().filter(function (r) { return !base[W.keyOf(r)]; })).map(function (r) { return { r: r, ms: recMs(r) }; });
    N.sort(function (a, b) { return (b.ms || 0) - (a.ms || 0); });
    h += '<span class="tdcount">' + N.length + " new since " + esc(s.baseAt ? when(s.baseAt) : "your last visit") + "</span></div>";
    if (!N.length) h += '<p class="tdobs">Nothing new since you last looked.</p>';
    N.slice(0, 4).forEach(function (x) {
      /* the same headline run by other outlets is one row that names them (assets/osap-work.js alsoOf) */
      var A = W.alsoOf ? W.alsoOf(x.r) : [], also = A.length ? " · also " + A.slice(0, 2).join(", ") + (A.length > 2 ? " +" + (A.length - 2) : "") : "";
      h += '<button type="button" class="tdrow" data-rec="' + esc(x.r.id) + '" data-recu="' + esc(x.r.url || "") + '">' + esc(x.r.title) + ' <span class="tdt">' + esc(x.r.src ? x.r.src.name : "") + esc(also) + (isFinite(x.ms) ? " · " + esc(ago(x.ms) || when(x.ms)) : "") + "</span></button>";
    });
    h += '<div class="tdlinks">' + (N.length ? '<button type="button" class="tdlink" data-go="@new">See all ' + N.length + "</button>" : "") + '<button type="button" class="tdlink" data-go="@mine">My work</button></div></section>';
    return h;
  }

  /* ---------- our newsletter on Substack (owner 2026-12-31: "put more effort into making our substack visible") ----------
     A plain link the person taps: nothing is loaded from Substack. utm_source=osap only says the visit came from OSAP. Last in the
     rail, so on a phone it never comes before the warnings. The same link is in Settings (assets/osap-tidy.js). */
  function newsletterHtml() {
    return '<section class="tdcard tdnl"><div class="tdh"><h2>Claim Trail, our newsletter</h2><span class="tdcount">Free</span></div>' +
      '<p class="tdnlp">We follow claims in the news back to their original sources, with links so you can check them yourself.</p>' +
      '<div class="tdlinks"><a class="tdlink tdnla" href="https://claimtrail.substack.com/?utm_source=osap" target="_blank" rel="noopener noreferrer">Read it on Substack<span class="tdvh"> (opens in a new tab)</span></a></div></section>';
  }

  /* ---------- key dates: holidays, elections, religious dates and anniversaries (assets/osap-keydates.js) ---------- */
  function keyDatesHtml() {
    var K = window.OSAP_KEYDATES;
    if (!K || !K.cardHtml) return "";
    try { return K.cardHtml(CC, function () { if (open) renderSoon(); }); } catch (e) { return ""; }
  }

  /* ---------- the screen ---------- */
  /* who is signed in and the plan, at the top of Today; a tap opens Plan and sign-in, where the upgrade is (owner 2026-12-06:
     "a user name displayed at the top that says the user name and the tier they are using. they click on this and they can
     recieve the option to upgrade"). Only on the Netlify site, where there are plans (assets/osap-tier.js). */
  function acctHtml() {
    var T = window.OSAP_TIER, a = T && T.account ? T.account() : null;
    if (!a || !a.signedIn) return "";
    return '<button type="button" class="tdacct" data-acct title="' + esc("Signed in as " + a.email + ". " + a.tierName + " plan. " + (a.top ? "Tap for your plan and account" : "Tap to see the plans and upgrade")) + '">' +
      '<span class="tdau">' + esc(a.user) + '</span><span class="tdat">' + esc(a.tierName) + "</span>" + (a.top ? "" : '<span class="tdup">Upgrade</span>') + "</button>";
  }
  /* Settings on Today too (owner 2026-12-06: "settings button needs to be in the today page also"): the same panel as the map's
     gear (assets/osap-tidy.js), opened under this button */
  var GEAR = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  function setHtml() {
    if (!window.OSAP_TIDY) return "";
    return '<button type="button" class="tdset" data-tdset aria-haspopup="menu" aria-expanded="false" title="Settings: your countries, map colors, units, location, offline maps, your plan, the user guide and more">' + GEAR + '<span>Settings</span></button>';
  }
  /* Go to map (owner 2026-12-19: "have Axiom open to the today page- but make sure the go to map button is very visible"): the
     first button after the title, larger than the rest, with a map mark and its own bright blue (white on #0b57d0 is 6.6:1)
     so it never reads as one more dark-blue action like Search. The header row is sticky, so it stays on screen while Today
     scrolls. On a phone it takes a full row of its own under the title. It keeps the old "Open map" class, tdmap, so scripts
     that leave Today with document.querySelector(".tdmap") still find it first (the news Search button is also .tdmap). */
  var GOMAP = '<button type="button" class="tdmap tdgomap" data-go="map" title="Go to the map for this country">' +
    '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">' +
    '<path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/></svg><span>Go to map</span><span class="tdgoar" aria-hidden="true">&rarr;</span></button>';
  /* My alerts (owner 2026-12-27: "There is no obvious place for me to check alerts" ... "And be able to set new ones"):
     beside Go to map, with the number not read yet; opens the alerts window (index.html wOpen) over Today */
  function alertsBtn() {
    var A = window.OSAP_WATCH; if (!A || !A.unread) return "";
    var n = A.unread();
    return '<button type="button" class="tdmine" data-tdalerts title="Alerts that arrived, your saved alerts, and set a new one"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg><span>My alerts</span>' +
      (n ? '<span class="tdminen">' + (n > 99 ? "99+" : n) + '<span class="tdvh"> new</span></span>' : "") + "</button>";
  }
  var box = null, open = false, tick = 0, gofloat = null, floatRaf = 0;
  function floatSync() {
    floatRaf = 0; if (!gofloat) return;
    var g = open && box ? box.querySelector('#td-head [data-go="map"]') : null, r = g && g.getBoundingClientRect();
    gofloat.hidden = !(open && (!r || r.bottom < 4));
  }
  function floatSoon() { if (!floatRaf) floatRaf = requestAnimationFrame(floatSync); }
  var wxAsked = {}; /* one weather read per place each time Today opens */
  function render(asked) {
    if (!box) return;
    if (asked !== true && touching() && box.querySelector("#td-body .tdsth")) { clearTimeout(rs); rs = setTimeout(render, 250); return; }
    var P = wxPlaces(), wp = P[wxSel];
    if (wp && !wxAsked[wxKey(wp)]) { wxAsked[wxKey(wp)] = 1; wxFetch(wp, function () { if (open) renderSoon(); }); }
    var y = box.scrollTop, C = countries(), home = homeMap() ? "map" : "today";
    /* the news search keeps its own box: re-drawing the rest (every few seconds as records arrive) never wipes what is typed */
    if (!box.querySelector("#td-body")) {
      /* News first, the way news front pages are laid out (owner 2026-12-19, option A of the Today layout study): the search,
         then Top stories with Warnings beside them (#td-body), then the daily summary, then OSAP's own finds, and the tools last (two a row on a wide screen) */
      box.innerHTML = '<div class="tdwrap"><div id="td-head"></div><section id="td-trial" class="tdtrial" aria-label="Free trial" hidden></section><section id="td-news" class="tdcard tdq" aria-label="Search the news"></section>' +
        '<div id="td-body"></div>' +
        '<section id="td-daily" class="tdcard" aria-label="Daily summary" hidden></section>' +
        '<h2 class="tdband">OSAP finds</h2><div class="tdfinds"><section id="td-quiet" class="tdcard" aria-label="Nobody\'s reporting this" hidden></section><section id="td-spike" class="tdcard" aria-label="Reporting level" hidden></section><section id="td-cover" class="tdcard" aria-label="Story coverage" hidden></section></div>' +
        '<h2 class="tdband">Tools</h2><div class="tdtools"><section id="td-seen" class="tdcard" aria-label="Photo and video check" hidden></section><section id="td-ask" class="tdcard" aria-label="Ask about this country" hidden></section><section id="td-sky" class="tdcard" aria-label="Your sky" hidden></section></div>' +
        '<div id="td-foot"></div></div>';
      if (window.OSAP_NEWSQ) window.OSAP_NEWSQ.mount(box.querySelector("#td-news"), CC, countryName()); else box.querySelector("#td-news").hidden = true;
      /* Seen it before? (assets/osap-seenit.js): check a photo from your feed against every news picture OSAP has read */
      if (window.OSAP_SEENITQ) window.OSAP_SEENITQ.mount(box.querySelector("#td-seen"));
      /* the daily summary (assets/osap-daily.js) keeps its own box too, so a picked day survives the redraws */
      if (window.OSAP_DAILYQ) window.OSAP_DAILYQ.mount(box.querySelector("#td-daily"), CC, countryName());
      /* Ask about this country (assets/osap-ask.js): a cited AI draft from the summary's own sources, hidden until switched on */
      if (window.OSAP_ASKQ) window.OSAP_ASKQ.mount(box.querySelector("#td-ask"), CC, countryName());
      /* Reporting level (assets/osap-spikes.js): this country's headlines against its normal level, and spikes elsewhere */
      if (window.OSAP_SPIKESQ) window.OSAP_SPIKESQ.mount(box.querySelector("#td-spike"), CC, countryName());
      /* Story coverage (assets/osap-coverage.js): which outlets carried each story, and the blindspots; its own box, like the summary */
      if (window.OSAP_COVERAGEQ) window.OSAP_COVERAGEQ.mount(box.querySelector("#td-cover"), CC, countryName());
      /* Your sky (assets/osap-yoursky.js): the newest Sentinel-2 picture around you and the next passes; asks nothing until tapped */
      if (window.OSAP_SKYQ) window.OSAP_SKYQ.mount(box.querySelector("#td-sky"), CC, countryName());
      /* Nobody's reporting this (assets/osap-quiet.js): places two different instruments flagged while no headline names them */
      if (window.OSAP_QUIETQ) window.OSAP_QUIETQ.mount(box.querySelector("#td-quiet"), CC, countryName());
    }
    var ST = usState(), head = box.querySelector("#td-head"), hh = '<div class="tdtop"><img class="tdmark" src="assets/logo-cover.webp" alt="AXIOM OSAP" width="44" height="44"><div class="tdbrand"><b>Today</b><span class="tdsub">AXIOM OSAP · <span data-tzc="date">' + esc(when(Date.now())) + "</span></span></div>" + GOMAP + alertsBtn() +
      (C.length ? '<label class="tdcc"><span class="tdvh">Country</span><select id="td-cc" aria-label="Country">' + C.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === CC && !ST ? " selected" : "") + ">" + esc(c.name) + "</option>" +
          (c.id === CC && ST ? '<option value="st:' + esc(ST.code) + '" selected>' + esc(ST.name) + "</option>" : ""); }).join("") + "</select></label>" +
        (ST ? '<button type="button" class="tdloc" data-allus title="You are on ' + esc(ST.name) + '. Go back to the whole United States">All U.S. news</button>' : "") + (MY() ? MY().pinHtml(CC) : "") : "") +
      (window.OSAP_LOC ? '<button type="button" class="tdloc" data-loc aria-pressed="' + window.OSAP_LOC.on() + '" title="' +
        (window.OSAP_LOC.on() ? "Using your location. Your position stays on this device." : "Start on your own country and see where you are on the map. Your position stays on this device.") + '">' +
        (window.OSAP_LOC.on() ? "My location" : "Use my location") + "</button>" : "") +
      (window.OSAP_ARCHIVE ? '<button type="button" class="tdloc" data-go="@archive" title="Search every report since April 2013">Archive</button>' : "") + '<span class="tdme">' + acctHtml() + setHtml() + "</span></div>" + (MY() ? MY().headHtml(CC) : "");
    /* drawn again only when it changed: the gear's Settings panel stays tied to its button, and an open country list stays open */
    /* not while the country search is open over Today (assets/osap-cpick.js): a new drop-down would close it. Today now opens
       while the app is still loading, so the plan chip and the like can arrive a moment after someone taps the country */
    var cpOpen = document.getElementById("tdcpk-pan"); cpOpen = !!(cpOpen && !cpOpen.hidden);
    /* nor between a press on the header and its release: the button pressed would be gone, and the tap lost with it */
    var pressing = Date.now() - headPress < 2000;
    if (head.getAttribute("data-h") !== hh) { if (cpOpen || pressing) setTimeout(renderSoon, cpOpen ? 1000 : 300); else { head.innerHTML = hh; head.setAttribute("data-h", hh); } }
    trialRow();
    /* type to find a country, like the map's header (assets/osap-cpick.js; owner 2026-12-18): the drop-down stays the source of
       truth and its "change" below still opens the pick */
    if (window.OSAP_CPICK && window.OSAP_CPICK.today) window.OSAP_CPICK.today();
    /* front page: the stories in the wide column, warnings and the country's quick facts in the rail beside them */
    var body = '<div class="tdcols"><div class="tdcol tdc3">' + (MY() ? MY().cardHtml(CC) : "") + storiesHtml() + newHtml() + "</div><div class=\"tdcol tdc2\">" + alertsHtml() + weatherHtml() + keyDatesHtml() + (window.OSAP_ECON ? window.OSAP_ECON.cardHtml(CC) : "") + (window.OSAP_RISK ? window.OSAP_RISK.cardHtml(CC) : "") + newsletterHtml() + "</div></div>";
    /* a re-draw while the sort menu has focus gives the focus back to the new menu (keyboard and screen-reader users stay put) */
    var bodyEl = box.querySelector("#td-body"); if (bodyEl.getAttribute("data-h") !== body) {
      var sf = document.activeElement && document.activeElement.hasAttribute && document.activeElement.hasAttribute("data-tdsort");
      bodyEl.innerHTML = body; bodyEl.setAttribute("data-h", body);
      if (sf) { var sq = bodyEl.querySelector("[data-tdsort]"); if (sq) sq.focus(); }
    }
    box.querySelector("#td-foot").innerHTML = '<footer class="tdfoot"><div class="tdhome" role="group" aria-label="Open the app on"><span>Each time the app opens, start on</span><button type="button" data-home="today" aria-pressed="' + (home === "today") + '">Today</button>' +
      '<button type="button" data-home="map" aria-pressed="' + (home === "map") + '">Map</button></div>' +
      "<p>A summary of public sources held in the app. Reports are the sources' claims and are not verified unless marked; tap any line for the full report with its source link and SHA-256 record fingerprint. " +
      "Times are Zulu, then local.</p>" +
      '<p class="tdlegal"><a href="https://axiom-intelligence-systems.com/#pricing" target="_blank" rel="noopener noreferrer">Pricing</a> · <a href="terms.html" target="_blank" rel="noopener noreferrer">Terms</a> · ' +
      '<a href="privacy.html" target="_blank" rel="noopener noreferrer">Privacy</a> · <a href="refunds.html" target="_blank" rel="noopener noreferrer">Refunds</a> · ' +
      '<a href="mailto:support@axiom-intelligence-systems.com">support@axiom-intelligence-systems.com</a></p></footer>';
    box.scrollTop = y;
  }
  /* the 14-day free trial (assets/osap-tier.js trialNote): one line under the header, the offer or that it ends soon. Closed, it stays
     closed; nothing shows for anyone else. Drawn only when its words change, so a tap on it is never lost to a redraw. */
  function trialRow() {
    var el = box.querySelector("#td-trial"), T = window.OSAP_TIER, n = T && T.trialNote ? T.trialNote() : null;
    var h = n ? "<p><b>" + esc(n.title) + "</b> <span>" + esc(n.text) + '</span></p><button type="button" class="tdtrgo" data-acct>' + esc(n.button) + '</button><button type="button" class="tdtrx" data-tdtrx aria-label="Close this note">&times;</button>' : "";
    if (el.getAttribute("data-h") !== h) { el.innerHTML = h; el.setAttribute("data-h", h); }
    el.hidden = !n;
  }
  var rs = 0;
  /* when a press on Today's header began, 0 once it is released (a release never seen counts for two seconds at most) */
  var headPress = 0;
  function headPressEnd() { if (headPress) setTimeout(function () { headPress = 0; }, 0); }
  document.addEventListener("pointerdown", function (e) { headPress = e.target.closest && e.target.closest("#td-head") ? Date.now() : 0; }, true);
  document.addEventListener("pointercancel", headPressEnd, true);
  document.addEventListener("click", headPressEnd, true);
  /* Nothing on Today is drawn again under a finger (owner's phone test, 2026-12-28): older reports finish loading some seconds after
     Today opens and can put another report of the same event in a story's place, so a tap at that moment was lost. A redraw waits
     while something on Today is pressed (10 s at most, if the release is never seen) and until it has not been scrolled for 1.2 s.
     What the person changes here themselves (the sort, a place) is drawn at once: render(true). */
  var bodyPress = 0, moved = 0;
  function touching() { var n = Date.now(); return n - bodyPress < 10000 || n - moved < 1200; }
  function onToday(e) { return !!(e.target && e.target.closest && e.target.closest("#today")); }
  document.addEventListener("pointerdown", function (e) { bodyPress = onToday(e) ? Date.now() : 0; }, true);
  ["pointerup", "pointercancel"].forEach(function (k) { document.addEventListener(k, function () { if (bodyPress) { bodyPress = 0; moved = Date.now(); } }, true); });
  ["scroll", "wheel", "touchmove"].forEach(function (k) { document.addEventListener(k, function (e) { if (onToday(e)) moved = Date.now(); }, { capture: true, passive: true }); });
  document.addEventListener("click", function () { setTimeout(function () { bodyPress = moved = 0; }, 0); }, true);   /* the tap has landed */
  function renderSoon() { clearTimeout(rs); rs = setTimeout(render, 60); }
  function go(v) {
    hide();
    if (v === "@new" || v === "@mine") { if (window.OSAP_WORK) window.OSAP_WORK.open(v === "@new" ? "new" : "mine"); return; }
    if (v === "@archive") { if (window.OSAP_ARCHIVE) window.OSAP_ARCHIVE.show(); return; }
    if (v === "@brief") { var b = document.getElementById("brief-btn"); if (b) b.click(); return; }
    if (v !== "map" && window.TSAP && window.TSAP.setView) window.TSAP.setView(v);
  }
  function show() {
    if (!box) return;
    wxAsked = {};
    open = true; box.hidden = false; document.documentElement.classList.add("td-on"); ssSet(OPEN_KEY, "1");
    render(true); box.scrollTop = 0; floatSoon();
    if (window.OSAP_UNBOOT) requestAnimationFrame(function () { setTimeout(window.OSAP_UNBOOT, 1500); });
    if (ctl) ctl.hidden = true;
    if (window.OSAP_BOOT && window.OSAP_BOOT.done) window.OSAP_BOOT.done();
    clearInterval(tick);
    /* the page keeps adding records after load (feed history, open data, live refresh); the screen follows them */
    var lastN = -1, lastX = null, lastS = null;
    tick = setInterval(function () {
      /* and Story coverage's file, when it arrives, for the coverage bar on every story */
      var n = recs().length, x = (window.OSAP_XC || {})[CC] || null, st = window.OSAP_STORIES || null;
      if (n !== lastN || x !== lastX || st !== lastS) { lastN = n; lastX = x; lastS = st; if (lastN >= 0) render(); }
    }, 2000);
    try { box.focus({ preventScroll: true }); } catch (e) {}
  }
  function hide() {
    /* the list behind Today is drawn after Today opens (index.html, OSAP_LISTUP); leaving Today early draws it now */
    if (window.OSAP_LISTUP) window.OSAP_LISTUP();
    /* the page behind Today is drawn again before it is shown (assets/osap-start.js, step 5) */
    if (window.OSAP_UNBOOT) window.OSAP_UNBOOT();
    open = false; if (box) box.hidden = true; if (gofloat) gofloat.hidden = true; document.documentElement.classList.remove("td-on"); ssSet(OPEN_KEY, "0"); clearInterval(tick);
    if (ctl) ctl.hidden = false;
    if (window.__asapMap && window.__asapMap.invalidateSize) setTimeout(function () { window.__asapMap.invalidateSize(); }, 50);
  }

  var CSS = "#today{position:fixed;inset:0;z-index:5000;overflow:auto;background:var(--bg,var(--surface));color:var(--ink);-webkit-overflow-scrolling:touch;outline:none}" +
    "html.td-on body{overflow:hidden}" +
    "#today::before{content:'';position:fixed;left:50%;top:55%;width:min(80vw,560px);height:min(80vw,560px);transform:translate(-50%,-50%);background:url(assets/logo-cover.webp) center/contain no-repeat;border-radius:50%;opacity:.1;pointer-events:none;z-index:0}" +
    ".tdwrap{position:relative;z-index:1}.tdwrap>.tdcard{margin-bottom:12px}.tdmark{width:44px;height:44px;border-radius:50%;flex:none}" +
    ".tdwrap{max-width:2200px;margin:0 auto;padding:max(8px,env(safe-area-inset-top)) clamp(10px,1.6vw,24px) calc(20px + env(safe-area-inset-bottom));font-size:14px;line-height:1.45}" +
    ".tdtop{display:flex;align-items:center;gap:10px;flex-wrap:wrap;position:sticky;top:0;z-index:2;background:var(--bg,var(--surface));padding:8px 0;border-bottom:1px solid var(--line);margin-bottom:12px}" +
    ".tdbrand{display:flex;flex-direction:column;flex:1;min-width:150px}.tdbrand b{font-size:22px;line-height:1.1}" +
    ".tdcc select{font:inherit;font-size:15px;min-height:40px;max-width:60vw;padding:4px 8px;border:1px solid var(--line);border-radius:6px;background:var(--surface);color:var(--ink)}" +
    "#td-page{position:fixed;inset:0;z-index:5600;overflow:auto;background:var(--bg,var(--surface));color:var(--ink);-webkit-overflow-scrolling:touch}" +
    "#td-page .tdpg{max-width:860px;margin:0 auto;padding:0 16px 40px}#td-page .tdpgbar{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;padding:10px 0;background:var(--bg,var(--surface));border-bottom:1px solid var(--line)}" +
    "#td-page .tdpgback{min-height:40px;padding:6px 14px;font:inherit;font-size:14px;font-weight:600;border:1px solid var(--accent,#1f5f99);border-radius:20px;background:var(--surface,#fff);color:var(--accent,#1f5f99);cursor:pointer}" +
    "#td-page .tdpgh{font-size:26px;line-height:1.2;margin:4px 0 8px}#td-page .tdpgfrom{margin:14px 0 0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}@media (max-width:560px){#td-page .tdpgh{font-size:21px}}" +
    "#td-page .tdpgsrc{margin:12px 0 0}#td-page .tdpgsrc>summary{font-size:14px;font-weight:600;min-height:40px;padding-top:9px}#td-page .tdpgsrc>ul>li{padding:5px 0;font-size:13.5px;overflow-wrap:anywhere}" +
    "#td-page .tdpgtop{margin:12px 0 0}#td-page .tdpgtop .tdcov{display:block}#td-page #td-rp{margin-top:12px;border:0;padding:0;background:none}#td-page #td-rp .pkgt{font-size:24px;line-height:1.25}#td-page #td-rp .pkgpic img{max-height:420px;object-fit:cover}" +
    "@media (max-width:560px){#td-page .tdpg{padding:0 12px 32px}#td-page #td-rp .pkgt{font-size:20px}}" +
    ".tdacts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.tdtool{min-height:32px;padding:4px 10px;font:inherit;font-size:12.5px;font-weight:600;border:1px solid var(--accent,#1f5f99);border-radius:16px;background:var(--surface,#fff);color:var(--accent,#1f5f99);cursor:pointer}" +
    ".tdvlock{font:inherit;font-size:inherit;color:var(--accent,#1f5f99);background:none;border:0;padding:0;cursor:pointer;text-decoration:underline}" +
    ".tdtool:hover{background:var(--accent-soft,#e8f0f8)}.tdmid{display:inline-block;margin-left:4px;padding:0 5px;border-radius:8px;background:#c2410c;color:#fff;font-size:10.5px;font-weight:700;vertical-align:1px}" +
    "@media (pointer:coarse){.tdtool{min-height:40px;font-size:13.5px}}" +
    ".tdsort select{min-height:32px;font-size:12px;padding:3px 6px;max-width:100%}@media (pointer:coarse){.tdsort select{min-height:40px;font-size:14px}}" +
    ".tdvh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}" +
    ".tdloc[aria-pressed=true]{border-color:#1a73e8;color:#1a73e8}:root[data-map=grey] .tdloc[aria-pressed=true],:root[data-map=dark] .tdloc[aria-pressed=true]{border-color:#8ab4f8;color:#8ab4f8}.tdmap,.tdloc,.tdlink,.tdhome button,.tdplaces button{font:inherit;cursor:pointer;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:6px;min-height:40px;padding:6px 12px}" +
    /* the account chip and the Settings gear, at the end of the header row; when the row runs out they move down together */
    ".tdme{display:inline-flex;align-items:center;gap:inherit;max-width:100%}@media (max-width:700px){.tdme{display:contents}}" +
    /* a laptop-size window: a tighter row, so all of it fits beside My alerts */
    "@media (min-width:701px) and (max-width:1430px){.tdtop{gap:6px}.tdbrand{min-width:196px}.tdtop .tdgomap{padding:8px 14px}.tdtop .tdmine{padding:6px 10px}.tdtop .tdloc,.tdtop .tdacct,.tdtop .tdset{padding-left:8px;padding-right:8px}}" +
    ".tdacct,.tdset{font:inherit;cursor:pointer;border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:6px;min-height:40px;padding:4px 10px;display:inline-flex;align-items:center;gap:6px;max-width:100%;box-sizing:border-box}" +
    ".tdau{font-weight:600;max-width:14ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tdat{font-size:12px;color:var(--muted);border:1px solid var(--line);border-radius:9px;padding:0 7px;line-height:18px}" +
    /* white on #c2410c is 5.2:1 (the lock orange #e8590c is 3.6:1, too faint for small text) */
    ".tdup{font-size:12px;font-weight:700;border-radius:9px;padding:0 8px;line-height:20px;background:#c2410c;color:#fff}" +
    ".tdset svg{flex:none}.tdset[aria-expanded=true]{border-color:var(--accent)}.tdacct:hover,.tdset:hover{border-color:var(--accent)}" +
    ".tdmap{background:var(--accent);border-color:var(--accent);color:var(--on-accent,var(--surface));font-weight:600}" +
    ".tdgomap{font:inherit;font-size:17px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:8px 20px;border:2px solid #0b57d0;border-radius:24px;background:#0b57d0;color:#fff;box-shadow:0 2px 10px rgba(11,87,208,.35);white-space:nowrap}" +
    ".tdmine{font:inherit;font-size:15px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;padding:6px 14px;border:2px solid #0b57d0;border-radius:24px;background:var(--surface,#fff);color:var(--ink);white-space:nowrap}.tdmine svg{flex:none}" +
    ".tdminen{min-width:22px;box-sizing:border-box;padding:0 6px;border-radius:11px;background:#b3141a;color:#fff;font-size:12.5px;line-height:22px;text-align:center}" +
    ".tdtrial{display:flex;align-items:center;gap:8px 12px;margin:0 0 12px;padding:6px 6px 6px 14px;border:1px solid var(--line);border-left:4px solid #2b8a3e;border-radius:6px;background:var(--surface);color:var(--ink);font-size:14.5px}.tdtrial[hidden]{display:none}.tdtrial p{margin:0;flex:1;min-width:0;line-height:1.4}" +
    ".tdtrgo{font:inherit;font-weight:700;cursor:pointer;min-height:44px;padding:6px 16px;border-radius:6px;border:1px solid #2b8a3e;background:#2b8a3e;color:#fff;flex:none}.tdtrx{font:inherit;font-size:24px;line-height:1;cursor:pointer;min-width:44px;min-height:44px;border:0;background:none;color:var(--ink);flex:none}" +
    "@media (max-width:600px){.tdtrial{flex-wrap:wrap;position:relative;padding:10px 12px}.tdtrial p{flex:1 1 100%;padding-right:36px}.tdtrial p b{display:block}.tdtrgo{flex:1}.tdtrx{position:absolute;right:0;top:0}}" +
    ".tdwrap{padding-bottom:calc(84px + env(safe-area-inset-bottom))}" +
    "#td-gofloat{position:fixed;z-index:5001;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom));box-shadow:0 4px 18px rgba(0,0,0,.35)}#td-gofloat[hidden]{display:none}" +
    ".tdgomap:hover{background:#0842a0;border-color:#0842a0}.tdgomap:focus-visible{outline:3px solid #0b57d0;outline-offset:3px}.tdgomap svg{flex:none}.tdgoar{font-size:19px;line-height:1}" +
    /* phones: the header took ~195 px before the news search (about 30% of a 664 px screen; nightly review 22 Nov 2026), with the
       country and buttons in ragged rows. The data badge moves up beside "Today", the time goes under it, and the country and
       buttons fill their rows evenly: the search starts ~40 px higher. Header buttons only (the news Search button is also .tdmap).
       Since 2026-12-19 Go to map takes its own row under the title, so the country, Pin and location share the next row and the
       name chip sits beside Archive and the gear on the last (the gear fills that row when signed out). Archive was hidden here until
       2027-01-01, which left phones with no button to it (owner: "Is the archive on phone?"). Beside an Upgrade chip the
       gear drops its word (still read aloud), so all three stay on one row. */
    "@media (max-width:560px){.tdtop{gap:8px;padding:6px 0;margin-bottom:10px}.tdmark{width:36px;height:36px}" +
    ".tdbrand{flex:1 1 calc(100% - 44px);flex-direction:row;flex-wrap:wrap;align-items:center;column-gap:8px}.tdbrand b{font-size:20px}.tdbrand .tdsub{order:2;flex-basis:100%}" +
    ".tdbrand .ohw{margin-top:0!important;margin-left:auto;align-self:center!important}" +
    ".tdcc{flex:1 1 140px;min-width:0}.tdcc select{width:100%;max-width:none}.tdtop .tdloc,.tdtop .tdmap{flex:1 1 120px}.tdtop .tdgomap{flex:1 1 52%;padding:8px 12px}.tdtop .tdmine{flex:1 1 36%;padding:6px 10px}" +
    ".tdtop [data-go='@archive']{order:1;flex:0 0 auto}.tdtop .tdset{order:2}.tdtop .tdacct{flex:1 1 auto;min-width:0;justify-content:flex-start}.tdtop .tdacct .tdau{max-width:none;flex:0 1 auto;min-width:0}.tdtop .tdacct{flex-basis:96px}.tdtop:has(.tdup) .tdset span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.tdtop:has(.tdup) .tdset{position:relative}.tdtop .tdup{margin-left:auto}.tdtop .tdset{flex:0 0 auto}.tdtop:not(:has(.tdacct)) .tdset{flex:1 1 auto;justify-content:center}}" +
    /* the screen fills the window, news first: stories in the wide column with warnings, weather and quick facts in the rail
       beside them; one column on a phone, stories on top */
    ".tdcols{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);grid-template-areas:'c b';gap:12px;align-items:start}" +
    ".tdc2{grid-area:b}.tdc3{grid-area:c}.tdcol{display:flex;flex-direction:column;gap:12px;min-width:0}" +
    "@media (max-width:760px){.tdcols{grid-template-columns:minmax(0,1fr);grid-template-areas:'c' 'b'}}" +
    /* OSAP finds and Tools: their own bands under the news; a band shows while one of its cards does */
    ".tdwrap>.tdband{display:none;font-size:13px;font-weight:600;color:var(--muted);margin:22px 2px 8px}" +
    ".tdwrap>.tdband:has(+ div>section:not([hidden])){display:block}" +
    ".tdfinds,.tdtools{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-items:start;margin-bottom:12px}" +
    "@media (min-width:768px){.tdtools{grid-template-columns:repeat(2,minmax(0,1fr))}}" +
    ".tdcard{background:color-mix(in srgb,var(--surface) 80%,transparent);border:1px solid var(--line);border-radius:10px;padding:12px 14px;min-width:0}" +
    ".tdcard h2{font-size:16px;margin:0}.tdh{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:8px}.tdh h2{flex:1}" +
    ".tdcount,.tdsub,.tdt,.tdsrc,.tdobs,.tdplace{font-size:12px;color:var(--muted)}.tdsub,.tdwhere{display:block}.tdsrc{margin:8px 0 0}.tdobs{margin:4px 0}" +
    ".tdreg{min-height:32px;max-width:100%;font-size:12px;padding:3px 6px}.tdplaces{display:flex;gap:4px;flex-wrap:wrap}.tdplaces button{min-height:32px;padding:3px 9px;font-size:12px}.tdplaces button[aria-pressed=true],.tdhome button[aria-pressed=true]{background:var(--ink);color:var(--surface);border-color:var(--ink)}" +
    ".tdnow{display:flex;align-items:center;gap:12px}.tdbig{font-size:44px;line-height:1}.tdtemp{font-size:40px;font-weight:600;line-height:1;font-variant-numeric:tabular-nums}.tdtemp .tdf{font-size:.5em;font-weight:500;color:var(--muted,#667)}.tddf{font-size:11px;color:var(--muted,#667)}.tdnowd{font-size:13px}" +
    ".tddays{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;margin-top:10px}@media (max-width:420px){.tddays{grid-template-columns:repeat(3,minmax(0,1fr))}}" +
    ".tdday{display:flex;flex-direction:column;align-items:center;text-align:center;border:1px solid var(--line);border-radius:8px;padding:6px 2px;font-size:12px;font-variant-numeric:tabular-nums}" +
    ".tdday.tdwarn{border-color:var(--near,#c80);box-shadow:inset 0 -3px 0 var(--near,#c80)}.tddn{font-weight:600}.tddi{font-size:20px}.tddr{color:var(--muted);font-size:11px}" +
    ".tdwxnote{margin:8px 0 0;font-weight:600;font-size:13px}" +
    ".tdh .tdrefresh{min-height:32px;padding:3px 10px;font-size:12px}@media (pointer:coarse){.tdh .tdrefresh{min-height:40px;font-size:14px}}" +
    ".tdlinks{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.tdlink{min-height:36px;padding:4px 10px;font-size:13px}" +
    ".tdnlp{margin:0}a.tdnla{display:inline-flex;align-items:center;box-sizing:border-box;text-decoration:none}@media (pointer:coarse){a.tdnla{min-height:40px}}" +
    ".tdadv{display:flex;gap:10px;align-items:center;text-decoration:none;color:inherit;border-radius:8px;padding:8px 10px;margin-bottom:8px;border:1px solid var(--line)}" +
    ".tdlvl{font-weight:700;border-radius:6px;padding:4px 8px;white-space:nowrap;color:#fff;background:#4a6b8a}" +
    ".tdl2 .tdlvl{background:#b8860b}.tdl3 .tdlvl{background:#d2691e}.tdl4 .tdlvl{background:#b22222}" +
    ".tdal{border-left:4px solid var(--line);padding:6px 0 6px 10px;margin:6px 0}.tdal.tds2{border-left-color:var(--near,#c80)}.tdal.tds3{border-left-color:var(--over,#c00)}" +
    ".tdalh{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.tdalsrc{margin:1px 0 2px}" +
    ".tdn{display:inline-block;min-width:20px;padding:0 6px;border-radius:10px;background:var(--ink);color:var(--surface);font-size:11px;line-height:18px;text-align:center;font-weight:700}" +
    ".tdrow{display:block;width:100%;text-align:left;background:none;border:0;border-top:1px solid var(--line-soft,var(--line));padding:6px 0;color:var(--ink);font:inherit;font-size:13px;cursor:pointer;text-decoration:none;overflow-wrap:anywhere}" +
    ".tdal .tdrow:first-of-type{border-top:0}.tdrow:hover,.tdsth:hover{text-decoration:underline}.tdmore{font-size:12px;color:var(--muted)}" +
    ".tdtag{display:inline-block;font-size:10.5px;font-weight:600;letter-spacing:.02em;border:1px solid currentColor;border-radius:9px;padding:0 7px;line-height:17px;margin-right:4px;color:var(--muted)}" +
    ".tdtag.unv{color:var(--muted);border-color:transparent;background:var(--accent-soft,#D6E3EE);font-weight:500}.tdtag.claim{color:var(--accent)}.tdtag.obs{color:var(--ink)}.tdtag.mt{color:var(--muted)}.tdtag.brk{color:#fff;background:#b3261e;border-color:#b3261e}.tdtag.xb{color:var(--near,#a60)}" +
    ".tdst{display:flex;gap:12px;padding:10px 0;border-top:1px solid var(--line-soft,var(--line))}.tdst:first-of-type{border-top:0}" +
    ".tdpic{position:relative;width:96px;height:72px;flex:none;border-radius:6px;overflow:hidden;background:var(--surface2,var(--line))}" +
    ".tdpic img{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}" +
    ".tdlocm{position:absolute;inset:0;width:100%;height:100%;display:block;background:color-mix(in srgb,var(--accent) 14%,var(--surface2,var(--surface)))}" +
    ".tdlocr{fill:none;stroke:#c2410c;stroke-width:3}.tdlocd{fill:#c2410c}" +
    ".tdlocn{position:absolute;left:4px;bottom:4px;max-width:calc(100% - 8px);font-size:10.5px;line-height:1.2;padding:1px 5px;border-radius:4px;background:rgba(20,27,35,.72);color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".haspic .tdlocn,.tdlocn:empty{display:none}" +
    ".tdstb{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}@media (max-width:380px){.tdpic{width:80px;height:60px}}" +
    /* phones and narrow windows (owner 2026-12-27: "lots of empty space on the left"): only the headline sits beside the picture; the
       sources, tags and tool buttons run the full width under both, instead of stacking in a narrow column beside an empty one */
    "@media (max-width:1000px){.tdst:not(.tdlead){display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;align-items:start}.tdst:not(.tdlead) .tdstb{display:contents}" +
    ".tdst:not(.tdlead) .tdstb>*{grid-column:1/-1;min-width:0}.tdst:not(.tdlead) .tdstb>.tdsth{grid-column:2}}" +
    /* the lead story: picture across the card, a larger title under it */
    ".tdst.tdlead{flex-direction:column;gap:10px;padding-bottom:14px}.tdlead .tdpic{width:100%;height:auto;aspect-ratio:16/9;max-height:300px;border-radius:8px}" +
    ".tdlead .tdlocn{font-size:12px;left:8px;bottom:8px}" +
    ".tdlead .tdsth{font-family:\"IBM Plex Sans Condensed\",\"IBM Plex Sans\",sans-serif;font-size:24px;line-height:1.15;font-weight:700}@media (max-width:560px){.tdlead .tdsth{font-size:21px}}" +
    /* the coverage bar in Story coverage's colors: orange-red state media, blue public broadcasters, grey private or independent */
    ".tdcov{display:flex;flex-direction:column;gap:3px;margin:1px 0}.tdcovb{display:flex;height:6px;border-radius:3px;overflow:hidden;background:var(--line-soft,var(--line));max-width:420px}" +
    ".tdcovb i{display:block;height:100%}.tdcv-state{background:#c2410c}.tdcv-public{background:#2f6db5}.tdcv-other{background:#7a8594}" +
    ".tdcovt{font-size:12.5px;color:var(--muted);line-height:1.35}.tdcovt b{color:var(--ink);font-weight:600}.tdcov .tdtag{align-self:flex-start}" +
    ".tdsth{background:none;border:0;padding:0;text-align:left;font:inherit;font-weight:700;font-size:16.5px;line-height:1.25;color:var(--ink);cursor:pointer;text-decoration:none;overflow-wrap:anywhere}" +
    ".tdtags{display:flex;flex-wrap:wrap;gap:4px;align-items:center}.tdsrcl{font-size:12px}" +
    ".tdfoot{margin-top:14px;font-size:12px;color:var(--muted)}.tdhome{display:flex;gap:6px;align-items:center;flex-wrap:wrap;color:var(--ink);font-size:13px}.tdhome button{min-height:34px;padding:3px 12px}" +
    ".tdctl button{background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:4px;padding:5px 9px;min-height:32px;font:600 13px/1.2 inherit;font-family:inherit;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.25)}";

  var ctl = null;
  function start() {
    CC = (window.TSAP && window.TSAP.country) || "th";
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    box = document.createElement("div"); box.id = "today"; box.hidden = true; box.tabIndex = -1;
    box.setAttribute("role", "region"); box.setAttribute("aria-label", "Today");
    document.body.appendChild(box);
    /* Go to map while reading: once the header's Go to map scrolls out of sight, the same button floats at the foot of the
       screen (the header row is not sticky: it sits in a short block, and a sticky header would take a quarter of a phone) */
    gofloat = document.createElement("button"); gofloat.type = "button"; gofloat.id = "td-gofloat"; gofloat.className = "tdgomap"; gofloat.hidden = true;
    gofloat.innerHTML = GOMAP.replace(/^<button[^>]*>/, "").replace(/<\/button>$/, "");
    gofloat.addEventListener("click", function () { go("map"); });
    document.body.appendChild(gofloat);
    box.addEventListener("scroll", floatSoon, { passive: true });
    window.addEventListener("resize", floatSoon, { passive: true });
    box.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target : null; if (!t) return;
      var b = t.closest("[data-rec]");
      if (b) { pageOpen(b.getAttribute("data-rec"), b.hasAttribute("data-tdi") ? TOOLS.S[+b.getAttribute("data-tdi")] : null, b.getAttribute("data-recu")); return; }
      b = t.closest("[data-kdall]"); if (b) { if (window.OSAP_KEYDATES) window.OSAP_KEYDATES.openAll(); return; }
      b = t.closest("[data-loc]"); if (b) { if (window.OSAP_LOC) window.OSAP_LOC.use(); return; }
      b = t.closest("[data-acct]"); if (b) { if (window.OSAP_TIER) window.OSAP_TIER.open(); return; }
      b = t.closest("[data-tdtrx]"); if (b) { window.OSAP_TIER.trialNoteClose(); trialRow(); return; }
      b = t.closest("[data-tdalerts]"); if (b) { if (window.OSAP_WATCH && (!window.OSAP_TIER || !window.OSAP_TIER.tool || window.OSAP_TIER.tool("watch"))) window.OSAP_WATCH.open(); return; }
      b = t.closest("[data-tdset]"); if (b) { e.stopPropagation(); if (window.OSAP_TIDY) window.OSAP_TIDY.settings(b); return; }
      b = t.closest("[data-tdrefresh]"); if (b) { b.disabled = true; b.textContent = "Refreshing…"; window.OSAP_REFRESH(); return; }
      b = t.closest("[data-tdtool]"); if (b) { toolGo(b); return; }
      b = t.closest("[data-tdplans]"); if (b) { if (window.OSAP_TIER && window.OSAP_TIER.open) window.OSAP_TIER.open(); return; }
      b = t.closest("[data-go]"); if (b) { go(b.getAttribute("data-go")); return; }
      b = t.closest("[data-wx]"); if (b) { wxSel = +b.getAttribute("data-wx") || 0; render(true); return; }
      if (t.closest("[data-allus]")) { openCountry(CC); return; }
      b = t.closest("[data-home]"); if (b) { lsSet(HOME_KEY, b.getAttribute("data-home")); render(true); }
    });
    box.addEventListener("change", function (e) {
      if (e.target.hasAttribute("data-tdsort")) { lsSet(SORT_KEY, e.target.value); render(true); var q = box.querySelector("[data-tdsort]"); if (q) q.focus(); return; }
      if (e.target.hasAttribute("data-tdreg")) { var X = window.OSAP_WX; if (e.target.value !== "" && X && X.chooseRegion && X.chooseRegion(CC, +e.target.value)) { wxSel = 0; render(true); } return; }
      if (e.target.id !== "td-cc") return;
      openCountry(e.target.value);
    });
    /* Escape leaves Today, unless it is closing something open over Today (the Settings panel, Plan and sign-in) */
    document.addEventListener("keydown", function (e) { if (page && !page.hidden && e.key === "Escape" && !e.defaultPrevented && !document.querySelector("#thv,#ldv,#tierdlg:not([hidden])")) { e.preventDefault(); pageClose(); return; } if (open && e.key === "Escape" && !e.defaultPrevented && !(e.target && e.target.id === "nq-q") && !(window.OSAP_TIDY && window.OSAP_TIDY.isOpen()) && !document.querySelector("#thv,#ldv,#flwv,#wk:not([hidden]),#watchdlg:not([hidden]),#tierdlg:not([hidden])")) go("map"); });
    /* the plan is known a moment after Today opens, and changes after an upgrade: the chip follows it */
    window.addEventListener("osap-plan", function () { if (open) renderSoon(); });
    window.addEventListener("osap-srcs", function () { if (open) renderSoon(); });
    window.addEventListener("osap-alerts", function () { if (open) renderSoon(); });
    var map = window.__asapMap;
    if (map && window.L) {
      var Ctl = L.Control.extend({ options: { position: "topright" }, onAdd: function () {
        var d = L.DomUtil.create("div", "leaflet-control tdctl");
        d.innerHTML = '<button type="button" title="Weather, alerts and top stories for this country">Today</button>';
        L.DomEvent.disableClickPropagation(d);
        d.addEventListener("click", show);
        return d; } });
      ctl = new Ctl().addTo(map).getContainer();
    }
    /* the OSAP logo in the map header opens Today (it replaced the Today button on the map) */
    var brand = document.querySelector("header .brand");
    if (brand) {
      brand.setAttribute("role", "button"); brand.tabIndex = 0; brand.title = "Today: weather, alerts and top stories"; brand.style.cursor = "pointer";
      brand.addEventListener("click", show);
      brand.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); show(); } });
    }
    window.OSAP_TODAY = { show: show, hide: hide, isOpen: function () { return open; }, refresh: renderSoon, recMs: recMs };
    /* a new position redraws only when it changes the weather place or the location button */
    var locSig = "";
    if (window.OSAP_LOC) window.OSAP_LOC.onChange(function () {
      var P = wxPlaces(), s = window.OSAP_LOC.on() + "|" + (P[0] ? P[0].name : "");
      if (s === locSig) return; locSig = s; wxSel = 0; if (open) renderSoon();
    });
    /* open on Today: assets/osap-start.js marks every fresh open of the app ("osap-today" = "1") before the page reads the
       address; a country change reloads with it still set. Coming back after 30 minutes or more away also counts as opening
       the app. Without the start script (an older cached page) a fresh tab still opens here unless Map was chosen. */
    var was = ssGet(OPEN_KEY);
    if (was === "1" || (was == null && !homeMap())) show();
    lsSet("osap-last-cc", CC);
    var awayAt = 0;
    /* The news, alerts and weather files are read once, when the page loads. A phone keeps the app alive in the background, so
       coming back hours later showed the same headlines and nothing on Today could change them (QA note 2026-12-21: "Data is not
       refreshing"). Back after 30 minutes or more with Today open, it gets the newest files and reloads, unless there is no
       signal or something is open or half typed; the Refresh button beside "news read" does the same at any time. */
    function idle() {
      if (!open || document.visibilityState === "hidden" || navigator.onLine === false || (page && !page.hidden)) return false;
      var seen = function (e) { return e.getClientRects().length > 0; };
      if (Array.prototype.some.call(document.querySelectorAll("[role=dialog],dialog[open],#thv,#ldv"), seen)) return false;
      return !Array.prototype.some.call(document.querySelectorAll("textarea,input:not([type]),input[type=text],input[type=search],input[type=email],input[type=password]"), function (e) { return e.value && e.value !== e.defaultValue && seen(e); });
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") { awayAt = Date.now(); return; }
      if (awayAt && Date.now() - awayAt >= AWAY && !open && !homeMap() && !document.querySelector("#wk:not([hidden]),#watchdlg:not([hidden])")) show();
      else if (awayAt && Date.now() - awayAt >= AWAY && window.OSAP_REFRESH && idle()) window.OSAP_REFRESH(idle);
      awayAt = 0;
    });
  }
  /* the loading cover waits for Today on a Today start (assets/osap-start.js): let it go once Today is drawn, or is not opening */
  function letGo() { var h = window.OSAP_BOOT_TODAY; window.OSAP_BOOT_TODAY = null; if (h) h(); }
  (function wait(n) { if (window.TSAP && window.TSAP.records) { try { start(); } finally { letGo(); } } else if (n < 200) setTimeout(function () { wait(n + 1); }, 50); else letGo(); })(0);
})();
