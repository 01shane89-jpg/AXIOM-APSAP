/* AXIOM OSAP: the user guide (owner 2026-10-04: "We need a user guide").
   - Opened from Settings (the gear) > "User guide". One full-screen page: contents, a find box, then short sections written
     for a phone, top to bottom in the order an analyst meets the app. Each section names the buttons exactly as the app
     labels them, so the guide must change with the app: a renamed button means a line here changes too.
   - Works offline: the text is in this file (cached with the app) and the pictures are assets/guide/<name>.jpg, which the
     service worker keeps after install. A picture that is not there yet is left out, never shown broken.
   - "Export PDF" prints the same content with every section open and the app hidden, so the paper copy and the
     screen copy never drift apart.
   - The pictures are taken by tools/guide_shots.mjs on a phone-sized screen, run where the live map services can be reached.
   Nothing here reads or changes a record, a setting or a saved item.
   window.OSAP_GUIDE { open(sectionId?), close(), isOpen(), sections() } */
(function () {
  "use strict";
  var W = window, D = document;
  if (/[?&]watchscan=1(&|$)/.test(location.search)) return;
  var IMG = "assets/guide/";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  /* b("Med plan") marks a button name the way the app shows it */
  function b(t) { return '<b class="gb">' + esc(t) + "</b>"; }
  function ul(items) { return "<ul>" + items.map(function (i) { return "<li>" + i + "</li>"; }).join("") + "</ul>"; }
  function fig(name, cap) { return '<figure class="gfig"><img src="' + IMG + name + '.jpg" alt="' + esc(cap) + '" loading="lazy" decoding="async"><figcaption>' + esc(cap) + "</figcaption></figure>"; }
  function tip(t) { return '<p class="gtip">' + t + "</p>"; }

  /* road routes, Navigate and the evacuation planner are described only where the app has a road router (assets/osap-sold.js) */
  var ROADS = !W.OSAP_ROADS || W.OSAP_ROADS("car");
  /* ---------- the guide ---------- */
  var S = [
    { id: "start", t: "Getting started", h:
      "<p>OSAP shows public reporting, weather and reference data for one country at a time, on a map and in lists. It works on a phone, a tablet or a computer, and keeps working with no signal once you have saved what you need.</p>" +
      fig("today", "Today: the start screen") +
      "<h3>Pick a country</h3>" +
      ul(["Use the country list at the top. Countries are grouped by region.",
        "A red or orange dot beside a country means high or raised recent activity. It is an automatic count from worldwide feeds, not a threat rating.",
        "To see two countries on one map, pick " + b("+ Add a country to this map…") + " at the end of the list."]) +
      "<h3>Set the period</h3>" +
      ul(["The period decides which reports you see: " + b("24 h") + ", " + b("7 d") + ", " + b("14 d") + ", " + b("30 d") + ", " + b("90 d") + ", " + b("All") + " or " + b("Custom") + ".",
        "On a phone it is the small chip beside the gear. It always names the period in force.",
        "When reports are hidden by the period, the list says how many and offers " + b("Show all") + "."]) +
      "<h3>Today</h3>" +
      ul(["Today opens each time you start the app. Today shows the weather, warnings and alerts, top stories, a daily summary and what is new since your last visit.",
        b("Economy") + " shows the currency against the U.S. dollar (30 days and a year), staple food and fuel prices where WFP reports markets, and inflation, each with a small trend line and a link to its source. " + b("World prices") + " opens oil, gas, fertilizer and food. Inflation is the government's own figure, marked " + b("Official claim") + ". A " + b("Watch") + " flag means a figure moved fast (currency down more than 10% in 30 days or 30% in a year, a staple food or fuel price up more than 20% in a month); such moves often come before unrest, but a flag is a computed signal, not an assessment. " + b("Full detail in the country brief") + " opens the brief with a page of all the figures.",
        "Search the news from the box at the top. Use quotes to keep a phrase together and a minus sign to leave a word out.",
        "Tap the blue " + b("Go to map") + " button at the top to go to the map. To start on the map every time, pick " + b("Map") + " at the foot of Today.",
        b("Key dates") + " lists the next three dates that matter in the country: public holidays, elections and referendums, religious periods (Ramadan, Eid, Christmas, Easter, Diwali, Lunar New Year, Songkran and others) and anniversaries of its deadliest days of violence in UCDP's record. Each says why it matters, links its source and is marked " + b("Official") + " (a government holiday list), " + b("Claimed") + " (a reported election schedule) or " + b("Computed") + " (worked out from a calendar or a record). Dates are the local day, with the time that day starts in Zulu. " + b("Show all") + " opens the full list for the past 7 and next 60 days in the country brief.",
        "When a country has no news in the last 24 hours, " + b("Top stories") + " says so and gives the time of the newest item. Tap " + b("Newest older items") + " to see them, or " + b("News from nearby countries") + " for the latest from its neighbors and the same region. A card showing old data gives its age in gray, for example (17 days old).",
        "The OSAP logo at the top left brings you back to Today."]) +
      "<h3>My countries</h3>" +
      ul(["The first time you open OSAP on a device it asks for up to 5 countries and how you use it: " + b("Analyst") + ", " + b("Team in country") + " (also offers " + b("Use my location") + ") or " + b("Traveler") + " (Today shows the U.S. travel advisory at the top). " + b("Skip") + " if you would rather not; it is not asked again.",
        "Today then opens on your first country. Your countries show as chips on Today and beside the country picker on the map: one tap switches.",
        "Tap " + b("☆ Pin") + " beside the country picker to add the open country (up to 5), " + b("★ Pinned") + " to take it off. The " + b("My countries") + " card on Today shows the newest headline in each and how many are new.",
        "Today says how many headlines and warnings are new since you last looked at that country, and marks them " + b("New") + ". The count starts again once you have looked.",
        "Change your countries or role any time: " + b("My countries and setup") + ", at the foot of the country list. All of this stays on this device."]) +
      "<h3>Install it like an app</h3>" +
      ul(["Settings, " + b("Install OSAP as an app") + " installs it in one tap where the browser allows (Edge and Chrome on a computer, Android), or shows the steps for this device.",
        "iPhone or iPad: in Safari tap Share, then " + b("Add to Home Screen") + ".",
        "Android or a computer: use the browser's Install or Add to Home screen option.",
        "Installed, OSAP opens full screen, can send watch alerts, and the browser is less likely to clear your saved maps.",
        "To open quickly on a phone, OSAP downloads only what your plan includes and what the open country needs: Thailand's flood and border maps load only for Thailand, and the border map only when you open it."]) },

    { id: "course", t: "Course: video lessons", h:
      "<p>Short video lessons on using OSAP, one to two minutes each, in the order you meet the app. Lesson 1 is free for every account. The others come with the plan that has the feature they teach.</p>" +
      '<div class="gcourse" data-gcourse><p class="gtip">The lessons play on the OSAP site when you are signed in.</p></div>' },

    { id: "news", t: "News and stories on Today", h:
      "<p>Under the daily summary, Today has cards that help you see what is being reported and by whom. Each line is an outlet's own headline and link; OSAP does not judge whether a story is true.</p>" +
      ul([b("Daily summary") + ": the key events of the last 24 hours, with every source. Pick " + b("World") + " in the country list for the most reported stories of every country.",
        b("Reporting level") + ": the country's headline count for the last 24 hours against its normal level and typical range, with the last 15 days, and every country and data set that is spiking now. A spike is a count of headlines, not of events: a prompt to look, not a finding.",
        b("Story coverage") + ": the stories of the last 72 hours that two or more outlets carried, how many carried each, who owns them (state media, public broadcasters, private or independent outlets) and where they are based. " + b("Most covered") + " lists the biggest stories; " + b("Follow the trail") + " opens every headline about one event, however it was worded.",
        b("Since when?") + ", a view of Story coverage (Full plan): headlines that say something is the first, worst or highest in so many years, with the outlets that say it and the year each points back to. Claims where outlets point to different years come first. " + b("Look for one in between") + " opens the Archive on the years the claim says were empty. Every line is the outlet's claim, and OSAP does not say which year is right.",
        b("Follow the trail") + " is on every report. Open a report, or press the button where it is listed: the original is one tap away, then who else carried it and the document behind it. A story OSAP groups opens its whole trail: the story in layers, a timeline, published checks, connections, every report, the trail on the map, a picture to share, and the claim ledger (Full plan), which follows a disputed story for up to 30 days. When there is no trail it says so and why. " + b("Reports > Source documents") + " lists every document you read, with its passage and your note, and the official documents OSAP found beside the country's stories. It also has a list of newsletters on Substack: links only, because OSAP does not collect them.",
        b("Who reported it, who repeated it") + ", under " + b("All reports") + " in " + b("Follow the trail") + " and in the claim ledger (Full plan), shows which reports give another outlet as their source, which run the same wording as another report, and which outlets they lead to. OSAP reads the headlines only, by fixed rules. A report with no sign of repeating is not marked as original, because the article can still rest on a news agency or one official: open it to see what it cites.",
        b("Follow it to the source") + ", in " + b("Follow the trail") + " and in a claim ledger, takes you from headlines to the document they talk about. Search company filings, U.S. rules and notices, the U.S. Congress and its committees' own sites, House meeting papers, hearing transcripts, U.S. Justice Department releases, the White House, the president's remarks and orders, the U.S. Code, Treasury and sanctions notices, the U.S. Geological Survey and the UK Parliament, or paste any address. " + b("Search this site") + " does the same on one site you name, such as a company or a ministry. No report to start from? Open " + b("Reports > Source documents") + " and type your own question. OSAP shows the passages with your words and the page in a PDF, and can count the same words in a company's other reports. Then you record what the document says next to the headline. That is your own reading: a document shows what it says and does not settle the claim by itself.",
        b("Search inside a document") + " (Full plan): " + b("Open the whole document") + " in Follow it to the source shows the real pages with your words marked, a list of every match with its page, and Next and Previous. Whole documents open from U.S. government, UK government and Parliament, and European Union sites, which let anyone reuse what they publish. For any other document, save the file, then press " + b("Open a file") + " in " + b("Reports > Source documents") + ": PDF, Word, text or a saved web page. The file is read on your device and never sent. Pages that are pictures of text can't be searched, and OSAP says which they are.",
        b("Find in report") + " is on every report OSAP opens, on every plan. Type one or more words and each place they stand is marked in the report. Put quotes round a phrase to find only the phrase.",
        b("Blindspots") + " (in Story coverage): stories only state media carried, stories this country's state media did not carry, and stories only outlets elsewhere carried. A blindspot means no matching headline was found in the outlets OSAP reads, not that the story went unreported.",
        b("Risk equivalent") + ": OSAP's own rating for the country and its major cities, levels 1 Minimal to 5 Extreme, in five categories (security and conflict, crime, health and medical, natural hazards now, infrastructure and services). It is worked out every 6 hours from open indicators, each with its points and source. It is not an official rating: the U.S. State Department advisory is never an input and stays in its own box in the country report.",
        b("Top stories") + " and " + b("New since your last visit") + " list the newest reports for the country.",
        "Open a report and press " + b("Read the full article") + " to read it at the outlet; OSAP shows the headline only, because the article's text belongs to the outlet. Publishers whose open licence allows it (such as The Conversation and GOV.UK) show " + b("Read it here") + ": the whole article, unedited and credited, with its licence and a link to the original.",
        "When the news search finds little, " + b("Search older days") + " looks further back than the last few days."]) },

    { id: "tabs", t: "Lists and tabs", h:
      ul(["The reports list sits under the map on a phone (drag it up) and beside the map on a computer. Its tabs change what it lists.",
        b("Timeline") + ": the master timeline, every report in the period in time order. " + b("Alerts") + " holds the alerts for the open country, with how many there are.",
        "Each data set you show has a tab of its own, and so do the conflict tabs, such as " + b("Thai–Cambodian border") + " and " + b("Deep South") + " in Thailand. Opening a tab makes it the timeline's topic.",
        "Tap a report for its details: what the source said, its link, its record fingerprint and related reports.",
        b("Reports") + ", " + b("Timeline") + ", " + b("Tab summary") + " and " + b("Print the list") + " turn the open tab into a page to print or save."]) },

    { id: "map", t: "The map screen", h:
      fig("map", "The map with the toolbar down the right") +
      ul(["The " + b("toolbar") + " runs down the right of the map. The arrow at its top folds it away; tap again to bring it back. On a phone, scroll the toolbar when a down arrow shows more tools below.",
        "The strip along the bottom shows the grid of the map center. Tap the grid to switch between MGRS, decimal degrees and DMS, or tap the copy icon to copy it.",
        "On a satellite map, the top left corner says when the picture at the map center was taken and by whom. Tap it to see older pictures of the same spot, with their dates, on Esri's Wayback page. Pictures close by can be from another day, so move the map onto the place you are checking.",
        "When " + b("Use my location") + " is on, the strip also shows your own position. The target button locks the map on you until you move the map.",
        "The reports list sits under the map on a phone. Tap or drag it up to read it. On a computer, " + b("View") + ", " + b("Layout") + " chooses Map only, Map and list, or List.",
        "On a computer you can size and move the side panels (Details, Reports and windows such as the medical plan). Drag the small grip on a panel's edge to make it wider or narrower; double-click it for the normal width. Click the grip to " + b("Dock on the left") + ", " + b("Dock on the right") + ", " + b("Float over the map") + " or " + b("Reset size and place") + ". A floating panel moves by the bar on its top and gets taller or shorter by its bottom edge. Your choice is kept on this device.",
        "The title at the top names what you are looking at. Tap it to open " + b("Data sets") + " and change it.",
        "The " + b("Data") + " badge says how fresh the data is: green is fresh, amber means one or a few feeds are late (it names them, for example “Conflict tabs late”; everything else is fresh), red means data has stopped or most key feeds are down. Tap it for details and " + b("Refresh now") + "."]) },

    { id: "toolbar", t: "The toolbar", h:
      "<p>Top to bottom, the toolbar holds:</p>" +
      ul([b("Today") + ": weather, alerts and top stories for the country.",
        b("Search") + ": find a place, or type an MGRS, UTM or lat/long grid. Grids work with no signal. Tap a result for " + b("Save as point") + ", " + b("Route to here") + " or " + b("Copy grid") + ".",
        b("Search") + " finds more than places: a country by name or code (" + b("Estonia") + " or " + b("ee") + " opens it), a tool (" + b("Med plan") + ", " + (ROADS ? b("Evac") + ", " : "") + b("LZ finder") + ", " + b("Flight plan") + ", " + b("Terrain analysis") + "), a report (" + b("OSIR") + ", " + b("PowerPoint") + "), a data set (it goes on the map) or a setting (" + b("Dark map") + ", " + b("miles") + ", " + b("Offline maps") + "). Everyday words work too: " + b("hospital") + " finds Med plan, " + b("night") + " finds Dark map. The last row searches the news. On a computer press " + b("/") + " or " + b("Ctrl+K") + " (" + b("Cmd+K") + " on a Mac) to start typing, the arrow keys and Enter to pick, Esc to close.",
        b("Data sets") + ": the reporting topics, such as conflict, crime, natural disasters, public safety and news. Tick a set to show it on the map; tap its name to open its list. " + b("Clear map") + " takes everything off. " + b("Heat detections by date") + " (under Natural disasters) shows every fire and heat detection NASA published for any day since 1 November 2000: pick the day, step back and forward, and tap a dot for the exact time in UTC and local, the satellite, the confidence and the heat output. It shows that something was hot, not what caused it.",
        b("On the map") + ", a button over the map's " + b("Legend") + ", shows while any layer or data set is on. OSAP puts back what you had on last time. Tap it to see each one and why it is on, then " + b("Turn off") + " one, or all of them.",
        b("Weather") + ": radar, satellite rain, cloud, wind, temperature, air quality, cyclones and warnings. " + b("Model time") + " looks ahead up to 72 hours. " + b("Open forecasts and warnings") + " opens the full weather view, with the one-page brief, the detailed report and the " + b("5-day chart") + " (a military-style chart: night and day halves, winds, crosswind on a runway you pick, density and pressure altitude, sun, moon, illumination and mission impacts hour by hour).",
        b("Overlays") + ": map layers that are not reports: infrastructure (communications, power plants of every fuel, the grid, data centers, airfields, ports, dams, submarine cables, railways, bridges and tunnels, water and sewage works, telephone exchanges, government sites, prisons, border crossings, police and fire stations, refineries and pipelines, roads), embassies and evacuation points, elevation and terrain analysis, key terrain, aircraft and ships, borders, and your own marks. Under " + b("Live aircraft") + ", " + b("GPS interference (last 24 h)") + " shades 1° cells where many aircraft reported poor GPS accuracy (yellow low, orange medium, red high; faint green normal); tap a cell for its counts and period. It is inferred from aircraft reports: an empty cell means too few aircraft to judge, not no jamming, and it does not detect spoofing.",
        b("Airspace and sea warnings") + " (in Overlays, after Ships): " + b("Sea warnings") + " draws the navigational warnings in force worldwide (NGA broadcast warnings) as hatched areas, circles, tracks and points, colored by what they warn of; " + b("Airspace") + " draws US temporary flight restrictions (FAA) and EASA conflict zone bulletins (as country outlines). Tap a shape for the warning's id, issuer, times (UTC and local), the original text and a link to the source. Airspace coverage is partial (no other country's NOTAMs), shapes are read from text and may be wrong, and none of it is for navigation.",
        b("Earthquakes") + " (in Overlays, after Land, sea and night lights): " + b("How hard the ground shook") + " colors the area round each earthquake of magnitude 5 and up in the last 30 days by shaking intensity, from USGS ShakeMap; tap it for the strongest shaking on land, what each color means and the USGS impact alert. It is a model estimate that USGS revises for days, not a damage report. " + b("Plate boundaries and trenches") + " and " + b("Fault lines") + " show the geology underneath: purple where the ground is pushed together, red where it pulls apart, green where it slides past. Teeth on a trench point to the plate on top. No fault line does not mean no fault.",
        "At the top of Overlays, " + b("Find a layer") + " narrows the panel to what you type (ships, power, borders), and a chip for each section jumps straight to it, with how many of its switches are on. Tap a section's heading to fold it away; " + b("Fold all") + " and " + b("Open all") + " do every section. What you fold stays folded on this device.",
        b("Load only in a box") + ", also at the top of Overlays (and of the Layers list on a wide screen), makes a busy map lighter: drag a box, and aircraft, ships, power lines and the other layers that load for the area on screen are asked for inside the box only. Layers published as one whole file still download whole, but only what is in the box is drawn. The base map, your own points and drawings always show. A dashed line marks the box and a button on the map clears it; it also ends when you close OSAP.",
        b("Light mode") + " (Settings, under Display) is for a slow or restricted network, such as an office one. The map asks for its pictures once it has stopped moving, zooming goes straight to the level, and the offline copy is not fetched in the background. On Auto it turns itself on when OSAP's files are slow to arrive. " + b("Check the speed here") + ", below it, shows how long this network makes OSAP wait.",
        b("Base map") + ": Gray, Streets, Topographic, Satellite, Hybrid, Sentinel-2 cloudless, Daily satellite and Offline map. Streets are labeled in English. Changing the map keeps the spot, the zoom and everything drawn on it. " + b("Google, Yandex, Bing and more") + " opens the map center in Google Maps, Street View, Google Earth, Yandex Maps, Yandex Panoramas, Bing, 2GIS, OpenStreetMap, Mapillary or Panoramax, in a new tab. For any other spot, right-click it (long-press on a phone) and choose " + b("Open in") + ". That site sees the spot you open.",
        b("Map keys") + " (on a computer; in View, or press " + b("?") + "): keys " + b("1") + " to " + b("9") + " each switch to a map, and you choose which. Hold the " + b("space bar") + " to see the previous map at the same view, and let go to come back. " + b("H") + " hides every panel round the map and brings them back. " + b("O") + " opens the map center in another map service. One switch turns the keys off.",
        b("Street pictures") + " (in Overlays, Map display): zoomed in to street level, a dot for every photo that KartaView, Panoramax or Mapillary holds there, with a line showing which way the camera faced. Tap a dot for the picture, the day it was taken and its direction. A thick white ring is a 360° picture: tap it, then " + b("Look around") + ", and drag or use the arrow keys to turn; the yellow wedge on the map is what you are looking at. Where Mapillary has several in one spot, the dot is the newest: zoom in for the rest. The note under the switch says when a source holds more than it can list.",
        b("View") + ": a drop-down for how the map looks: " + b("Grid") + " lines, " + b("Crosshair") + ", " + b("3D") + " terrain, the " + b("Compass") + ", " + b("Layout") + " (on a computer: Map only, Map and list, or List) and " + b("Full") + " screen.",
        b("Grid") + " and " + b("Crosshair") + " (in View): MGRS grid lines that get finer as you zoom in, and a cross on the map center with its grid.",
        b("3D") + " (in View): tilt and turn the map over real ground. Tap the compass for north-up and flat, " + b("2D") + " to go back.",
        b("Compass") + " (in View, or tap the north arrow (top left of the map). On a phone it shows the way you face, true and magnetic, and a cone on your location dot; " + b("Heading up") + " turns the map to the way you face and " + b("North up") + " turns it back. On any device it gives the bearing and distance from you (or the map center) to the map center or the mouse pointer, in degrees or mils.",
        b("Plans") + ": every planning tool in one drop-down. Medical: " + b("Medical plan") + " (" + b("Med plan") + "), " + b("Hospital assessment") + ". Movement: " + (ROADS ? b("Evacuation plan (Evac)") + ", " : "") + b("Landing zones (HLZ finder)") + ". Comms and ground: " + b("Comms planning") + " (" + b("Comms") + "), " + b("Terrain analysis") + ". And the " + b("Weather brief") + ". The button lights while one of its panels is open.",
        b("Measure") + ", " + b("Route") + ", " + b("Area") + ", " + b("Point") + " and " + b("Watch") + ": each has its own section below. " + b("Point") + " also offers " + b("Check a photo or video") + ".",
        b("Draw") + ": your own marks on the map. " + b("Callout box") + ": tap a spot or an object, then type in the box that opens; a line joins it to the spot. Drag the box to move it, pull an edge or corner to resize it, click its words to change them, and press ⋯ for color, text size and " + b("Delete") + ". Also lines, areas, range rings and text labels.",
        b("My work") + ": opens on the left of the map with My places (your saved map items in folders) and your saved reports and notes; What's new, Trends and Export are on its top row.",
        b("Reports") + " (phone) or the " + b("Reports") + " button in the header: every printable report OSAP makes.",
        b("Full") + " (in View): full-screen map. Press Esc on a keyboard to leave."]) +
      fig("datasets", "Data sets: tick to show on the map") +
      fig("weather", "Weather layers") +
      fig("overlays", "Map overlays") +
      fig("grid", "Grid and crosshair") },

    { id: "ring", t: "Long-press the map", h:
      fig("ring", "The ring of actions at a point") +
      ul(["Press and hold anywhere on the map (right-click with a mouse) for a ring of actions at that point.",
        b("Measure") + " and " + b("Route") + " start from the point. " + b("Point") + " drops a mark there.",
        b("NAI/TAI") + " and " + b("Watch") + " draw a circle of the chosen " + b("Radius") + " and open the save form or the watch form. They replace any area already drawn.",
        b("Plans") + " offers " + b("Med plan from here") + (ROADS ? ", " + b("Hospital assessment here") + " and " + b("Evacuate from here") : " and " + b("Hospital assessment here")) + ".",
        b("Find LZ") + " searches for landing zones round the point. " + b("Terrain") + " opens viewshed, line of sight, elevation and radio coverage.",
        b("Satellite") + " opens " + b("Satellite before/after") + " for about 8 km round the point.",
        b("History") + " lists the English Wikipedia articles about places within 10 km, with a short summary of each and the sources the article cites. It is background, not evidence: open the sources to check it. Wikipedia sees OSAP's server, not you.",
        b("Copy") + " copies the grid. Tap the grid chip to copy it too."]) +
      tip("The ring does not open while you are measuring or while you are drawing an area.") },

    { id: "measure", t: "Measure", h:
      fig("measure", "Measuring a line on a phone") +
      ul(["Tap " + b("Measure") + ", then tap the map to add numbered points. Drag a point to move it.",
        "Each leg shows its distance and true bearing. Tap point 1 again (with 3 or more points) to close the shape and get its area.",
        "Right-click to finish. The line or area stays on the map and your clicks work as usual again. " + b("Add points") + " carries on with it, " + b("×") + " takes it off, and " + b("Save") + " keeps it for good in My places. Without a mouse, press " + b("Done") + " in the full card.",
        "On a phone the card is a bar at the bottom: tap the unit to change it, " + b("↶") + " to undo, " + b("▴") + " for the full card, " + b("×") + " to close.",
        "On a computer or tablet the box starts small. Drag it by its top row to move it off your line, and press " + b("Details") + " for the full card.",
        "The full card lists every leg (true, magnetic and back bearing), every point's grid, and units km, mi, nm or mils.",
        b("Plan route") + " sends the points to Route. " + b("Profile") + " shows the ground between the points (see Terrain analysis)."]) },

    { id: "route", t: "Route", h:
      ul(["Tap " + b("Route") + ". Add waypoints by typing a place or grid and pressing " + b("Add") + ", by tapping the map, or with " + b("My location") + ". Up to 25 waypoints.",
        b("Travel by") + ": " + (ROADS ? "Drive, Truck, Walk, Cycle or Straight line" : "Straight line") + ". Straight line asks for a speed: on foot, vehicle off-road, boat, helicopter, aircraft or your own.",
        "Set " + b("Depart (Zulu)") + " and a stop time at each waypoint to get arrival times.",
        "The result gives distance, time and arrival" + (ROADS ? ", up to 3 alternatives and turn-by-turn directions" : "") + ", then elevation, light, weather along the route and hazards near the route.",
        !ROADS ? "" : b("Navigate") + " (or " + b("Go") + " on the phone's route bar) starts turn-by-turn navigation: the map follows you, turned to your direction of travel, with the next turn, its distance and lanes, spoken turns, time left and arrival in Zulu and local time. Leave the route and it finds a new one from where you are. Hazards OSAP holds near the route are called out ahead. " + b("Simulate drive") + " rehearses it without GPS.",
        b("Search this route") + " finds reports within 1 to 25 km of the route. " + b("Comms along route") + " checks phone coverage along it.",
        b("Preview route") + " steps through pictures along the route: street pictures where they exist, otherwise satellite, terrain and map. Filter to critical points, hazards, bridges or support.",
        b("▶ Drive the route from here") + " plays the preview like a drive, at 1× to 8× speed.",
        "Save as GPX, KML or GeoJSON, print it, copy a link or name it and press " + b("Save") + ". Routes stay on this device."].filter(Boolean)) +
      tip(ROADS ? "Route and Navigate are planning and awareness aids: the road, its signs and local law come first. If road routing does not answer, OSAP shows straight lines and says so; navigation then gives the bearing to the next waypoint." : "Routes are straight lines on the ground: a planning aid. They know nothing of roads, terrain or obstacles.") +
      fig("route", "Route") },

    { id: "area", t: "Area, NAI and TAI", h:
      fig("area", "The Area menu") +
      ul(["Tap " + b("Area") + " and pick a shape: " + b("Lasso") + " (hold and draw round the area), " + b("Polygon") + " (tap each corner, then " + b("Finish") + "), " + b("Circle") + " or " + b("Square") + " (press and drag).",
        "A drawn area filters the map and the list to what is inside it.",
        b("Edit shape") + " lets you drag corners, turn and move it, and change its colors.",
        b("Summarize area") + " writes a summary of the reports inside, with numbered sources. It can also write an AI summary on this device.",
        b("Landing zones") + " searches inside the area (see LZ finder).",
        b("Satellite before/after") + " shows two Sentinel-2 pictures of the area (see Satellite before/after).",
        b("Save (NAI/TAI)") + " keeps the area with a type, a name and notes. Saved areas appear under Overlays, where you can use one as the map filter, watch it, zoom to it, edit or delete it."]) },

    { id: "satba", t: "Satellite before/after", h:
      ul(["Draw an area, then " + b("Area") + ", " + b("Satellite before/after") + ". Or open Overlays, " + b("Satellite imagery") + ", " + b("Open Satellite before/after") + " (the drawn area, or the map view when none is drawn). Or long-press the map and tap " + b("Satellite") + " for about 8 km round that spot.",
        "OSAP lists the Sentinel-2 passes over the area for the last 90 days with the time in Zulu and local time and the cloud %. It picks the newest clear pass as " + b("After") + " and one about 30 days earlier as " + b("Before") + ". Press " + b("Before") + " or " + b("After") + " on any pass to change them, filter by cloud, or " + b("Look 90 days further back") + ".",
        b("How far back") + " sets the Before picture from any year since 1972, or finds the " + b("Oldest clear picture") + ". Each picture says how many meters one pixel is: about 60 m in the 1970s, 30 m from the 1980s (Landsat), 10 m from 2015 (Sentinel-2). Pictures from the 1970s have no natural color, so both dates are then shown with plants in red. Not every place has a picture for every year.",
        b("Side by side") + " shows the two pictures in the window. " + b("Swipe on map") + " lays them on the map: drag the round handle, before on the left, after on the right.",
        "Each picture shows its scene id with a link to its catalog entry, the time and the cloud %. Sentinel-2 pictures are about 10 m, true color, read straight from the open Copernicus archive on this device.",
        b("NASA daily true color") + " (here or in Overlays, Satellite imagery) lays one day's whole-world VIIRS or MODIS picture, about 250 m, on the map. " + b("Day of the after pass") + " sets its day to the after picture's."]) +
      tip("The cloud % is for the whole 110 km tile, so a pass can still be cloudy over a small area, or clear over it. Areas up to about 250 km across. Contains modified Copernicus Sentinel data. Landsat imagery courtesy of the U.S. Geological Survey.") },

    { id: "point", t: "Points and photos", h:
      fig("point", "A new point") +
      ul(["Tap " + b("Point") + " and choose " + b("At the map center") + ", " + b("Tap the map to place it") + " or " + b("At my position") + ".",
        "Give it a name, a note and an icon (military symbol, shape or pin). Edits save as you type.",
        b("Take photo") + " or " + b("Add from library") + " adds pictures. Each original is kept unchanged with its SHA-256 fingerprint, on this device only.",
        "Tap a point on the map for " + b("Measure from") + ", " + b("Route from") + ", " + b("Route to") + " (adds it to the end of the route you are planning), " + b("Medical plan here") + ", " + b("Check a photo here") + ", " + b("Copy") + " and " + b("Remove") + ".",
        "Drag the top of any map item's detail box to move it out of the way, and pull its corner or edges to resize it. A line keeps it joined to the item. A box you move or resize stays open until you close it, so you can open several items and compare them."]) +
      tip("Points and photos stay on this device unless you turn on Sync my devices, which sends points (not photos) locked with your sync code. Clearing this site's data in the browser removes them, so keep a copy with Settings, Sync my devices, Move or back up with a file.") },

    { id: "watch", t: "Watches and alerts", h:
      fig("watch", "Watch an area") +
      ul(["Tap " + b("My alerts") + " at the top of Today, or " + b("Watch") + " on the map. What arrived, the alerts you saved and the phone test are all there. The number on the button is how many you have not looked at.",
        "Tap " + b("Set a new alert") + ". Choose the area (the drawn area, a saved NAI/TAI or the whole country), categories, words to look for and severity, give it a name and press " + b("Save alert") + ".",
        "One alert can cover several countries: under " + b("Countries") + " tick the ones tied to this country's security, the rest of its region, or any you add. Each shows why it is offered, with a source, and a story filed under several of them is sent once.",
        "What is already there when you save is not announced. Only new reports count as hits.",
        "OSAP checks when it opens and every 15 minutes while it is open. Press " + b("Turn on") + " under " + b("When OSAP can tell you") + " for system notifications.",
        "On iPhone and iPad, notifications only work from the Home Screen app."]) +
      "<h3>Alerts when OSAP is closed</h3>" +
      ul(["On a saved alert, tap " + b("Push to phone") + ", then " + b("Allow notifications") + ". Alerts then come from OSAP itself, with no other app. On iPhone and iPad, add OSAP to the Home Screen first (Safari, Share, Add to Home Screen) and open it from that icon.",
        "Tick " + b("Flash alerts only") + " for reported attacks, deaths and hazards only, then press " + b("Send to OSAP") + ". OSAP checks it within about a minute of new data arriving.",
        "Some official bodies publish the same count every day. If your alert matches that daily report, OSAP tells you when the number is well above its usual level over the last 28 days. Today this covers the daily aircraft and ship count from Taiwan's defence ministry.",
        "Prefer the free ntfy app, or want both? Open " + b("Or use the free ntfy app") + " in the same panel.",
        "The watch is kept in your account on OSAP's server, not in public. An alert is a notice about a report, not a finding."]) },

    { id: "mywork", t: "My work, workspaces and KML", h:
      fig("mywork", "My work") +
      ul([b("My work") + " drops down on the left of the map, so the map stays in view. It has two sections you open and close: " + b("My places") + " (folders for your saved points, routes, shapes, rulers, drop zones and more, each with a box to show or hide it on the map) and " + b("Saved reports and notes") + ". Its top row opens " + b("What's new") + " (reports added since your last visit), " + b("Trends") + " and " + b("Export") + ".",
        "On any report use " + b("☆ Save") + ", " + b("Mark reviewed") + " and " + b("✎ Add note") + ". Reviewed means you looked at it; it does not verify the report.",
        b("Grade") + " a report the Admiralty / NATO way: source reliability A (completely reliable) to E (unreliable), F cannot be judged, and information credibility 1 (confirmed by other sources) to 5 (improbable), 6 cannot be judged, for example B2. Press " + b("?") + " beside it for what each one means. The grade shows as a badge wherever My work lists the report and goes into every export.",
        "A grade is always your own choice; OSAP never sets one. " + b("Default … for …") + " remembers a reliability for that source (its web domain), which pre-fills ungraded reports from it until you press " + b("Confirm") + " or set the credibility. Change or remove defaults under " + b("Grading and source defaults") + " in My work.",
        b("Trends") + " counts reports by day or week. It shows how much was reported, not how much happened.",
        b("Export") + " makes a situation report to print, or a KML, GeoJSON or CSV file. Every item keeps its source link and fingerprint, and your notes go in separate columns."]) +
      "<h3>Workspaces</h3>" +
      ul(["A workspace holds your points, areas, NAI/TAI, routes, imported shapes, viewsheds, watches and notes. Keep one per job.",
        "Open " + b("Workspaces") + " at the top of My work to rename, switch, delete or make a " + b("New workspace") + ". Switching reloads the page.",
        b("Import KML, KMZ or workspace") + " brings shapes into the active workspace: placemarks become points, lines and polygons become shapes. A workspace .zip comes in as a new workspace.",
        b("Export workspace (.zip)") + " and " + b("Export KML") + " take it out."]) },
    { id: "team", t: "Team workspace", h:
      "<p>Share a workspace with your team, so everyone sees the same points, areas, NAI/TAI, routes, shapes, viewsheds, watches, saved reports and notes, plans and analyst entities. It needs the Full plan.</p>" +
      "<h3>Start a team</h3>" +
      ul(["Open " + b("My work") + ", then " + b("Workspaces") + ". Under the active workspace press " + b("Share with a team") + ".",
        "Give the team a name and your call sign (up to 24 characters, never an email address), then press " + b("Create team") + ".",
        "Copy the " + b("Copy editor link") + " for members who add and change items, or the " + b("Copy viewer link") + " for members who only look. Send each one in a private message: anyone with a link is in the team."]) +
      "<h3>Join a team</h3>" +
      ul(["Open the link you were sent. OSAP asks first: type your call sign and press " + b("Join team") + ", or " + b("Not now") + ". Nothing joins until you press it.",
        "Or open Settings, " + b("Sync my devices") + ", and press " + b("Join a team with a link or code") + " to paste it.",
        "The team's items go into a new workspace named after the team. Press " + b("Open the team workspace") + " to switch to it."]) +
      "<h3>Working in a team</h3>" +
      ul(["Each item shows the call sign of the member who added it and when, in Zulu and local time.",
        "Each item is merged on its own and the newest change wins. Changes from the team show when OSAP opens, or press " + b("Show them") + ".",
        "With a viewer link you can see the team's items but cannot change them; that is enforced by the team's keys, not only by the buttons. Your own changes stay on your device.",
        "Photos and the hidden areas are never shared. A team holds about 2 MB; when it is full OSAP says so, and new changes wait until you delete items the team no longer needs."]) +
      "<h3>Remove someone</h3>" +
      ul(["A link cannot be taken back. The owner (who made the team) presses " + b("Make new team links") + ": OSAP makes a new team key, copies the team's items to it and closes the old key with a note that the team has moved.",
        "Send the new links to the members who stay. Whoever does not get one keeps what they had, but sees nothing new and cannot add to the team.",
        "The team key stays on members' devices. The team's data passes through free public relays locked with it; OSAP's server never holds the key."]) },
    { id: "cases", t: "Team cases", h:
      "<p>A team case is a workspace shared with named OSAP accounts, each with a role. OSAP's server checks every request against the case's members and roles, and the case's items stay sealed so only members' devices can read them. Creating a case needs the Full plan and a signed-in account.</p>" +
      "<h3>Roles</h3>" +
      ul([b("Lead") + ": invites, removes and changes roles, and adds and changes items. A case always keeps at least one lead.",
        b("Analyst") + ": adds and changes items.", b("Viewer") + ": reads the case. Changes a viewer makes stay on their own device."]) +
      "<h3>Start a case</h3>" +
      ul(["Open " + b("My work") + ", then " + b("Workspaces") + ". Under a workspace press " + b("Share as a case") + ", give it a name and your call sign, and press " + b("Create case") + ".",
        "Invite each member by the email of their OSAP account, with a role. They see the invite when they sign in (the email must be confirmed).",
        "A team shared by link can move to a case: its owner opens the team and presses " + b("Move to a team case") + ". The case is made from the same workspace, with every item and who added it. Members on the old links keep what they have and are told to ask the owner for an invite."]) +
      "<h3>Join a case</h3>" +
      ul(["Press " + b("Team cases") + " in My work > Workspaces. Open the invite, type your call sign and press " + b("Join case") + ". The case's items go into a new workspace.",
        "The first time, the case waits until a lead's device hands your device the case key; this happens on the lead's next sync."]) +
      "<h3>Remove someone</h3>" +
      ul(["A lead presses " + b("Remove") + " beside the member. The server refuses them at once, and the lead's device makes a new case key for the members left, so new items are sealed under a key the removed person never had. What they already saw stays on their devices.",
        "Every change to members and roles is kept in the case record, with who made it, the reason given and when: press " + b("Show who did what") + "."]) +
      "<h3>Analyst workspace and approval</h3>" +
      ul(["With a case's workspace open, members get the " + b("Analyst") + " workspace for the case's entities and links.",
        "An entity or link a member adds is a proposal. A lead presses " + b("Approve") + " or " + b("Reject") + ", with an optional reason that is sealed in the case record. If the item is edited later, it shows as a proposal again.",
        "Auto-proposed links stay drafts until someone accepts them, and nothing is approved by OSAP or by AI."]) },
    { id: "photocheck", t: "Photo and video check", h:
      "<p>Checks where and when a picture or video was taken. Everything runs on your device: nothing is uploaded.</p>" +
      ul(["Open it from " + b("Point") + " > " + b("Check a photo or video") + ", from " + b("My work") + " > " + b("Check a photo") + ", from a point on the map with " + b("Check a photo here") + ", or from a point's photo with " + b("Check this photo") + ". It sits beside the map.",
        b("Pick a photo or video") + ". The metadata shows the camera time (with its UTC offset when the file has one), the GPS position (a red pin on the map), the camera, the software that saved it and the size. JPEG, PNG, WebP, HEIC, MP4 and MOV are read.",
        "No metadata is normal: social media, chat apps and screenshots strip it. Any field can be faked, and camera clocks are often wrong, so treat it as a lead.",
        "<b>Sun and shadow</b>: set the place (" + b("Map center") + ", " + b("Tap the map") + " or " + b("Photo GPS") + ") and the date, time and UTC offset. You get the sun's direction and height, and the map shows the expected shadow (black) and the way to the sun (orange, dashed).",
        "Type a shadow bearing you measured, or " + b("Draw the shadow on the map") + " (tap the foot of an object, then the tip of its shadow). The times that day when shadows point that way are listed; " + b("Use this time") + " puts one in the time box.",
        "<b>Video</b>: step with " + b("◀ Frame") + " and " + b("Frame ▶") + ", then " + b("Take this frame as a picture") + " to use it in the other checks.",
        "<b>Text in the photo</b>: under the picture, pick the letters on the sign (Latin, Cyrillic, Arabic, Chinese or Japanese, Korean, Thai or Hindi) and press " + b("Read the text") + ". Signs, shop names and captions become text you can copy, each beside the piece of the photo it came from. The first time, 13 to 22 MB is downloaded; the photo stays on your device. Small, blurred or tilted signs are often missed, and names and numbers can be wrong, so compare each line with the photo.",
        "<b>Reverse image search</b>: " + b("Save the picture") + ", then open Google Lens, Bing Visual Search, Yandex Images or TinEye and upload it there yourself. Lens is best for places and landmarks, Yandex often for faces and Eastern Europe, TinEye for the oldest copy.",
        b("Save to My work") + " keeps the results and your note as a My work note for this country."]) +
      tip("The sun position uses the NOAA solar equations (about 0.01°). A shadow in a photo is foreshortened by the camera angle, so take its bearing from features you can place on the map.") },

    { id: "medplan", t: "Medical plan", h:
      fig("medplan", "The medical plan for the map center") +
      ul(["Tap " + b("Plans") + ", " + b("Medical plan") + ". It plans for the drawn area, or the map center when nothing is drawn. Or long-press, " + b("Plans") + ", " + b("Med plan from here") + ".",
        "Set the point of injury: type a grid and press " + b("Set") + ", or press " + b("Pick on map") + ".",
        "The plan opens folded to a bar showing its status, so the whole map stays in view. Press " + b("Half") + " or " + b("Full") + " on the bar to pull it up, and " + b("Map") + " to fold it again. On a phone you can also drag the bar. Watch, NAI/TAI, Terrain and the evacuation plan have the same bar.",
        "The plan lists receiving hospitals, most capable first, with drive times against the golden hour, routes, emergency contacts, landing sites, ways out of the country, health threats, weather and ground.",
        "The table of Primary, Secondary and Tertiary hospitals covers major trauma, severe head injury, major burn and complex limb trauma. It says when to bypass a hospital and go straight to the next.",
        "Only capabilities from a credible source count: an official register or your own check. OpenStreetMap and Wikipedia are shown but never qualify.",
        "Record your own check on a hospital under " + b("Assessment") + ". It replaces older checks and expires after the hours you set.",
        "One hospital on its own, with no plan: press " + b("Hospital assessment") + " in a hospital's map popup, or long-press, " + b("Plans") + ", " + b("Hospital assessment here") + ", or " + b("Reports") + ", " + b("Medical") + ", " + b("One hospital") + ". It prints with " + b("Export PDF") + ".",
        "The status at the top is GREEN (complete), AMBER (needs medical checks) or RED (a blocking error). The checklist under it says what is missing.",
        b("Print view (map and details)") + " shows every page with maps, then " + b("Export PDF") + "."]) +
      tip("The plan is an automatic draft from open data, not AI and not approved. Acceptance is never assumed: call the receiving hospital. Drive times assume no traffic.") },

    { id: "evac", t: "Evacuation plan", h:
      fig("evac", "The evacuation plan") +
      ul(["Tap " + b("Plans") + ", " + b("Evacuation plan (Evac)") + ", or long-press, " + b("Plans") + ", " + b("Evacuate from here") + ".",
        "Set where the people are: " + b("Pick on map") + ", " + b("My location") + ", one of your points, or type a grid or place and press " + b("Find") + ".",
        "Choose " + b("Travel by") + " and how many days of incidents to weigh, then press " + b("Work out the options") + ".",
        "OSAP finds routes to the nearest U.S. embassy or consulate, major airport, airfield and seaport, plus an alternate road. Its first choice has the fewest incidents near the route, unless it is much slower.",
        "Give each option a role: P Primary, A Alternate, C Contingency, E Emergency, or press " + b("Use suggested roles") + ". Set its status: Available, Degraded, Blocked or Unknown.",
        "Legs: pick a kind of node (assembly area, pickup point, transfer, vehicle change, air or sea departure, border crossing, safe haven), press " + b("Place on map") + " and tap where it is. The option splits into numbered legs; name and reorder the nodes as you need.",
        b("Mark unusable") + " on a leg works out a different line for that leg only, from the node before it. The other legs stay as they are. If there is no other line the leg stays unusable and the option is proposed Blocked.",
        "Corridor: pick a width (0.5 to 25 km or your own) and wider circles at chosen nodes. " + b("Find air and sea nodes in the corridor") + " lists airports, heliports, airfields, helipads, seaports and ferry terminals in it, in route order.",
        "Landing zones: " + b("Find candidate LZs near it") + " searches round a node. A candidate stays a candidate until you press " + b("Verify LZ") + ".",
        b("Fly out from here") + " or " + b("Sail from here") + " makes a ground-to-air or ground-to-sea option ending where you tap. Flown and sailed legs are straight lines timed at the speeds you set (helicopter 220 kt, fixed wing 400 kt, vessel 12 kt by default).",
        b("Find bridges and crossings") + " lists what the road legs depend on, in route order, with the detour if a bridge, tunnel or ferry is lost. Each border crossing gets a card: country entered, hours, the U.S. advisory and the nearest other crossing. Nothing is ever shown as open without a source.",
        b("Add a cross-border option") + " routes to the nearest official border crossings.",
        "Evacuation map: add a " + b("Checkpoint") + ", " + b("Ground extraction point") + " or " + b("Air extraction point (HLZ)") + " with one tap, or a " + b("Phase line") + ", " + b("Evacuation corridor") + " or " + b("Area to avoid") + " with a tap per corner and " + b("Finish") + ". Drag points to move them; rename any of them. Each option lists them by km (phase lines by where it crosses them).",
        "Areas to avoid are kept off every time OSAP routes a leg; adding one routes the options that ran through it round it, and a line that still runs through one is proposed Blocked. " + b("Corridor from the selected route") + " keeps that route's corridor as your evacuation corridor.",
        "Directions: tick a direction as blocked (for example South) and options heading that way are proposed Blocked. " + b("Find a way out in each open direction") + " adds the nearest destination OSAP holds, or your own extraction point, in each open direction without one. " + b("Route to it") + " on an extraction point makes it an option; " + b("On selected route") + " routes the selected option through it.",
        b("Check along the route") + " groups hazards in the corridor by km and shows phone coverage by stretch, fuel (the longest stretch without it), U.S. posts and hospitals near the line. The card then shows data freshness and how complete OSAP's checks are. Tick the map layers you want; Sustainment and Medical start off.",
        b("Open in Route (checkpoints, print)") + " takes an option to Route to print it. " + b("Where this route can be seen from") + " shows the ground that overlooks it.",
        b("Make a route package of this plan") + " freezes it with everything found, and its printed page (" + b("Export PDF") + ") carries the evacuation map with every route and control measure. Each finding keeps its source, when it was fetched, its basis and a SHA-256 fingerprint. Packages open with no connection; " + b("Export PDF") + ", " + b("KML") + " and " + b("KMZ") + " for ATAK-style viewers.",
        b("Active mode") + " shows only the P route and one large card: next node, route status, next hazard, the A route, next fuel, next air option and the distance left. Tick each node as you pass it, or tick " + b("Count from My location") + ".",
        "Plans are kept on this device, up to 20; route packages, up to 5."]) +
      tip("OSAP never proposes Available: only you do. An embassy is shown as a place to go, not a confirmed evacuation point. Call the post first.") },

    { id: "lz", t: "Landing zone finder", h:
      fig("lz", "Landing zone candidates") +
      ul(["Long-press and tap " + b("Find LZ") + ", or draw an area and pick " + b("Landing zones") + " from the Area menu.",
        "Set the search " + b("Radius") + ", the " + b("LZ size") + " (25 m for light helicopters up to 250 m for many aircraft) and the " + b("Max slope") + ", then press " + b("Find landing zones") + ".",
        "Up to 8 numbered candidates show. Green is a candidate; orange means a slope over 7°. Each says how much ground is clear, the slope, the nearest obstacle and which aircraft fit.",
        "Each candidate needs ground clear of buildings, trees, wires, water and roads, a slope under the limit, and at least one clear approach.",
        "When the size is over 50 m, purple spots show places that fit a 50 m LZ only.",
        b("Check on satellite") + " switches to the satellite map so you can look."]) +
      tip("Candidates come from open data. Soil, crops and unmapped wires are not checked: verify on the ground.") },

    { id: "terrain", t: "Terrain analysis", h:
      fig("terrain", "A viewshed: what can be seen from a point") +
      ul(["Long-press, tap " + b("Terrain") + ", then " + b("Viewshed from here") + ", " + b("Reverse viewshed to here") + ", " + b("Line of sight from here") + ", " + b("Elevation here") + " or " + b("Radio coverage from here") + ".",
        "Or open Overlays, " + b("Elevation and terrain analysis") + ", " + b("Terrain analysis") + ". Or press " + b("Profile") + " in Measure.",
        b("Viewshed") + " shows the ground that can be seen from a point. " + b("Reverse viewshed") + " shows where a point can be seen from.",
        "Set the heights (standing person, vehicle, building or antenna), the range and the detail, then press " + b("CALCULATE") + ". " + b("3D") + " keeps the colors on the ground.",
        b("Azimuth") + " draws a line from the observer on a bearing you type, true or magnetic, or " + b("Aim on map") + " and tap a direction. It works in 3D too.",
        b("Line of sight") + " between two points says VISIBLE or BLOCKED, with a profile of the ground. With more points it is an elevation profile with climb and steepest grade.",
        b("Slope") + " colors the steepness of the ground round a point.",
        "Name and save a viewshed to show it again later from Overlays."]) +
      tip("Terrain only: buildings and trees are not modeled. Gray means no elevation data, never “not visible”. Everything is worked out on this device.") },

    { id: "comms", t: "Comms planning", h:
      fig("comms", "Comms planning on the Coverage tab") +
      ul(["Tap " + b("Plans") + ", " + b("Comms planning") + " on the toolbar; pick it again to go back. Or open Overlays, Infrastructure, " + b("Communications infrastructure") + ". From Route, " + b("Comms along route") + " opens it on the route.",
        b("Plan") + ": build a PACE plan by phase, with method, device, net, expected coverage, failure trigger and what to do next. Export it as a PDF or copy it as text.",
        b("Coverage") + ": " + b("Will I have phone signal?") + " at a place, along a line or along your planned route. Answers are Likely, Possible, No sign of coverage or Unknown.",
        b("Link") + ": a radio link budget with free-space loss, margin, radio horizon and Fresnel zone, the terrain between two points, and " + b("Radio coverage from a point") + ": where a radio there could be heard over the ground (green likely, orange marginal). Long-press the map, " + b("Terrain") + ", " + b("Radio coverage from here") + " does the same for that spot.",
        b("Networks") + ": reported internet outages, the masts on the map and a switch for each phone network. Each network has its own color, for its masts and for the places phones picked up its cells (OpenCelliD); tick or untick a network to show or hide it. Tap a mast to see the networks heard round it. In the US, black diamonds are structures on the FCC's antenna register, which is not a list of cell sites. In France, Poland, Switzerland and Luxembourg, dots with a dark ring are phone sites on the government's own list; tap one for its networks.",
        b("Equipment") + ": power and batteries, loadout, cable, antenna lengths, connectors, channel plan and COMSEC records (status only, never key material).",
        b("Status") + ": a board for each PACE level, the check log, message traffic, interference reports and a troubleshooting walk-through."]) +
      tip("Coverage is modeled from measured tests and mast line of sight. Unknown is never shown as no. OSAP does not test any network.") },

    { id: "reports", t: "Reports to print or share", h:
      fig("reports", "The Reports menu") +
      ul(["Tap " + b("Reports") + " for the 12 reports OSAP makes: country brief, daily brief, weather, medical, timeline, area, route, a report to share, OSIR, PowerPoint brief, report builder and source documents. Where a report comes in more than one length or format, the buttons under its name pick one, for example " + b("One page") + ", " + b("5-day chart") + " or " + b("Hour by hour") + " under " + b("Weather") + ".",
        "A grayed one needs something first. Tap it: OSAP says what to do, or takes you there, for example to draw an area or plan a route.",
        "Each report opens as a page with one " + b("Export PDF") + " button. It opens the print dialog: choose " + b("Save as PDF") + " and A4 or Letter. Every page carries the report's title, when it was exported (Zulu and local time), " + b("Page X of Y") + " and, where any part is AI generated, a note saying so; source links stay clickable in the PDF.",
        b("PowerPoint brief") + ": pick the country, a region (the whole country, one province or the drawn area), a topic and the dates, then " + b("Make PowerPoint") + ". The deck is built on your device and downloads; nothing is sent anywhere. OSAP writes no judgments: the bottom line is a machine count, and every slide that needs one carries a red " + b("NEEDS ANALYST REVIEW") + " box.",
        b("OSIR (Open Source Intelligence Report)") + ": a printable report in OSIR format (Full plan), with every source and its SHA-256 fingerprint. " + b("Daily brief (PDF)") + " and " + b("Area brief (PDF)") + " make today's summary, or the last 24 hours inside the drawn area, as a PDF in one tap.",
        b("TAK package") + ": workspaces in " + b("My work") + ", the Route tab, evacuation plans, the medical plan and landing zones can be saved as a TAK data package (.zip) that opens in ATAK and WinTAK, markers and areas included.",
        "The country brief ends with the country's " + b("Key dates") + ": every holiday, election, religious date and anniversary of the past 7 and next 60 days, with its source."]) +
      "<h3>Report builder</h3>" +
      ul(["Turns your clips into a finished SITREP (Full plan). Open it from " + b("Reports") + ", " + b("Report builder") + ", " + b("Build a SITREP") + ".",
        b("Sandbox") + ": the open workspace's map snips and sources. Draw a box, circle or lasso with " + b("Area") + " and pick " + b("Snip to report") + " (in the Area menu or in Reports), or press " + b("Snip drawn area") + " or " + b("Snip this view") + " in the builder. Saved items from " + b("My work") + " can be added as sources.",
        "A snip is data, not a screenshot: the area, the base map and every item inside it, each with its title, link, publisher, times, claim status and SHA-256 fingerprint. Its map is drawn with a north arrow, scale bar, a key that lists only the symbols shown, a lat/long grid, the as-of time and the base map credit. " + b("Re-render") + " snips the same area with today's data as a new version and keeps the old one.",
        b("New SITREP") + " starts the product: header, BLUF, situation, key judgments (each with a likelihood word, a separate confidence level and citations), figures, gaps, outlook and numbered sources. Cite a source as [S1], a figure as [F1] and one item on it as [F1.I3]; " + b("Items and their numbers") + " under each figure lists them. " + b("Data statistics") + " counts what the product cites: items, sources, dates and source types.",
        b("QC check") + " runs fixed rules as you write, with no AI. A block stops " + b("Export PDF") + " unless you give a reason, which is printed in the product; warnings must be acknowledged. Each export is a numbered version with its SHA-256 in the QC annex.",
        b("Make sitrep") + ", beside Summarize on a data set tab, starts a one-page sitrep from that tab: its headlines in the period shown, its researched records, and a light map of the ones with a position. Untick what does not belong, correct a translation, say whose words they are, then " + b("Export PDF") + ". It is information only, with no judgments, and it prints how many days of news were read and how old the newest record is.",
        "Nothing in the builder changes a report, a claim status or a grade. A snip is a reference, not evidence."]) },

    { id: "settings", t: "Settings", h:
      fig("settings", "Settings, under the gear") +
      ul(["The gear holds settings for this device, in four groups: Display, Location and privacy, Data and devices, and Setup, help and safety. " + b("Map colors") + " (Light, Gray, Dark), " + b("Grid format") + " (MGRS, Lat/long, DMS) and " + b("Distance units") + " (km, miles, nautical mi).",
        b("Use my location") + ": off until you turn it on. OSAP then starts on your country and shows where you are. Only the country is stored, never your position.",
        b("Language") + ": English, Thai, Vietnamese, Filipino, Indonesian, Malay, Chinese, Japanese or Korean for the app's menus and buttons. Reports stay in their original language. The translations are AI drafts, marked AI generated.",
        b("Install OSAP as an app") + ": its own icon and window, working offline; one tap in Edge, Chrome and on Android, the steps on iPhone. Gone from the list once OSAP is installed.",
        b("User guide") + ": this guide. At its top, " + b("Take the tour") + " runs the tour of the toolbar (see Tips and the tour), " + b("Staying hidden online") + " gives plain advice on hiding who and where you are, and " + b("Reviews") + " shows what others say and takes yours.",
        "The safety settings (" + b("Protected mode") + ", " + b("Lock my saved work") + ", " + b("Staying hidden online") + ", " + b("Erase this device") + ") are in Staying secure."]) +
      "<h3>Offline maps and data</h3>" +
      ul(["Save a country so OSAP opens and works with no signal: the Offline map, the country's layers, brief, news, history and the medical plan's hospitals.",
        "Pick " + b("Whole country") + " or " + b("What the map shows now") + ", choose the detail, and press " + b("Download for offline") + ". Pressing again later fetches only what is missing.",
        "The Offline map is satellite imagery without street names. " + b("Download terrain") + " saves elevation for viewshed and line of sight.",
        "The download also saves the country's connected stories, posts and event history, and OSAP itself; it only says " + b("Saved") + " once all of it is on the device. Tick the 7-day news search box to add every country's headlines from the last week (about 70 MB).",
        "With no signal, an " + b("Offline") + " tag on the map says when the country was saved and how old that is; it turns orange after 3 days. Tap it to update.",
        "Live weather, road routing, satellite fire and flood layers, Refresh now and AI summaries still need signal."]) +
      "<h3>Move to another device</h3>" +
      ul(["In Settings, " + b("Sync my devices") + ", press " + b("Move or back up with a file") + ". No account is needed. Your saved data goes into one file locked with a passphrase you choose.",
        "On the old device: type a passphrase twice, press " + b("Make backup file") + ", then " + b("Save file") + " or " + b("Share or AirDrop") + ".",
        "On the new device: " + b("Open backup") + ", type the passphrase, then " + b("Replace and reload") + ". This replaces what the new device had; " + b("Put back what was here before") + " undoes it.",
        "If the passphrase is lost the file cannot be opened. Four or more random words make a strong one.",
        "Offline map downloads, Use my location and On-device AI settings stay behind."]) +
      "<h3>Sync my devices</h3>" +
      ul(["Keeps your saved points, areas, routes, shapes, watches, plans and workspaces, and which map layers you have on, the same on your phone and computer. No account.",
        "On the first device press " + b("Start on this device") + ", note the sync code and press " + b("Turn on sync on this device") + ".",
        "On the other device press " + b("I have a code") + " and type it. What each device has is joined; nothing is replaced.",
        "Each item is merged on its own and the newest change wins. Deleted items stay deleted. Changes from the other device show when OSAP opens, or press " + b("Show them") + ".",
        "Photos, the base map and other settings, offline maps and the hidden areas stay on each device. Keep the code private: anyone with it can read your synced data.",
        "Data is locked on your device before it is passed through free public relays, which cannot read it. Keep a backup with Move to another device too."]) +
      "<h3>On-device AI</h3>" +
      ul(["AI summaries (area, route and tab summaries) run on your device, never on a server.",
        "OSAP uses the browser's own model if it has one, or your own AI server on your network, or OSAP's own small model.",
        "OSAP's model is under 1 GB and downloads once (Wi-Fi is best), then works offline. It needs a recent Chrome or Edge, or Safari on iOS 26 or later.",
        "Press " + b("Check it works") + " to test it."]) },

    { id: "security", t: "Staying secure", h:
      "<p>For users who must keep their device and their work private. Each is in Settings, under the gear.</p>" +
      ul([b("Protected mode") + ": off until you turn it on. The page then contacts no outside service itself: maps, weather and search go through OSAP's own server, so those services never see your device. Traffic cameras, sync, push and the AI download stay off. Turning it on reloads OSAP.",
        b("Lock my saved work") + ": keeps your saved points, photos, areas, routes, watches, workspaces and plans encrypted on this device whenever OSAP is locked. Unlocking needs Face ID, Touch ID or Windows Hello, or a passphrase where the device cannot give those.",
        b("How OSAP protects your identity") + ": what is protected from the start, what Protected mode adds, what OSAP keeps about your account, and what it cannot hide.",
        b("Staying hidden online") + " (at the top of this guide): plain advice on hiding who and where you are while using OSAP, and a check of where OSAP's server sees your device connecting from.",
        b("Erase this device") + ": press and hold " + b("Hold to erase") + " until it fills, and it erases everything OSAP keeps in this browser. Let go early and nothing happens. Opening OSAP with #panic on the end of the address shows the same confirm screen at once. Nothing is erased without that hold. " + b("Sign out") + " erases this device too: it first offers " + b("Save a copy") + " (a file locked with your passphrase, opened again with Move to another device), then " + b("Hold to sign out and erase") + "."]) },

    { id: "tips", t: "Tips and the tour", h:
      ul(["Now and then a small " + b("Tip") + " at the foot of the screen suggests a tool, chosen by what you are doing: after you draw an area it suggests " + b("Area summary") + "; on Today it points out " + b("Story coverage") + "; otherwise a tool you have not used yet.",
        b("Show me") + " rings the tool on screen and " + b("Open it") + " opens it. " + b("Next tip") + " shows another, " + b("More in the guide") + " opens this guide at the right place.",
        "Tips never cover an open window, plan or menu, never come while you are tapping or typing, and come a few times a visit at most. They keep coming until you turn them off: close a tip with its " + b("×") + ", press " + b("Turn off tips") + ", or press " + b("Turn tips off") + " here. Once off they stay off on this device. To turn them back on, press " + b("Turn tips on") + " here.",
        b("Take the tour") + " at the top of this guide rings each toolbar button in turn and says what it is for. Most sections of this guide have " + b("Show me in the app") + ", which does the same for that feature.",
        "What you have seen and used is kept on this device only, never sent anywhere.",
        b("Help") + " (the round " + b("?") + " at the top beside Settings on a computer, beside the toolbar on a phone) answers how to find or use a part of OSAP, from this guide only and within your plan. Its buttons point you to a tool, open this guide or show the plans; it never changes your data or settings, and it does not answer about the news. Answers are AI generated where AI is switched on; otherwise it shows the matching parts of this guide. Your question is sent to OSAP's server to answer and is not saved. " + b("−") + " makes it small again.",
        b("Your tour") + ", below, ticks off each tour step you have seen. " + b("Resume") + " picks up at the first step you have not seen, and you can tap any step to start there. A " + b("Show me in the app") + " button you have used shows a tick."]) +
      '<div class="gtour" data-gtour></div>' },

    { id: "reading", t: "Reading what you see", h:
      "<h3>Reports are claims</h3>" +
      ul(["Every report is what a source said. It is not verified unless it says so. A trusted source can still be wrong.",
        "Labels: " + b("Observed") + " is an instrument reading, " + b("Reported") + " is a statement or news report that has not been confirmed.",
        "Government figures are claims too. Outlets tagged " + b("State media") + " carry a government's own statements.",
        "Figures such as casualties are shown as reported by the source."]) +
      "<h3>Prove it stopped before you call it dark</h3>" +
      ul(["Silence is not a finding. When something that usually reports stops showing up, the first question is whether it really stopped or whether we just stopped hearing it.",
        "Before OSAP calls anything dark, it checks whether that thing is still reporting somewhere else. If it is, it did not stop, and OSAP says so.",
        "A gap can be a source that is down, a slow update or a place nobody covers. OSAP shows those as gaps in what it holds, not as a choice someone made.",
        "Use the same habit yourself: before you read meaning into a missing report, look for it in another source."]) +
      "<h3>Source links</h3>" +
      ul(["Each report links to the original. Open it to read the source in full.",
        b("Machine translated") + " means OSAP translated the headline; check the original for the exact words."]) +
      "<h3>Fingerprints</h3>" +
      ul(["A " + b("Record fingerprint") + " is a SHA-256 code made from the record as OSAP holds it. If the report's title, text, time, place, link or source changes, or the category OSAP puts it in, the code changes. A refresh alone does not change it.",
        "Use it to show that a report you cite is the same one you saw. It does not cover the source page itself.",
        "Photos and drawn shapes have fingerprints too."]) +
      "<h3>AI generated, Automatic and Automatic draft</h3>" +
      ul([b("AI generated") + ": written by an AI model. It is a draft and has not been approved by an analyst. Tap the tag for details.",
        b("Automatic") + ": written by fixed rules, not AI, and not approved by an analyst.",
        b("Automatic draft") + ": a plan (medical, evacuation) built by fixed rules from open data. You check it and make the decisions."]) +
      "<h3>Times</h3>" +
      ul(["Every time shows Zulu first, then local time, on a 24-hour clock, for example " + b("4 Oct 2026 0340Z / 10:40 ICT") + "."]) },

    { id: "help", t: "Quick answers", h:
      ul(["<b>The map is blank or stuck.</b> Check the Data badge, then close and reopen OSAP. If it stays blank, open <a href=\"reset.html\">the reset page</a>. It resets the layout and keeps your saved work.",
        "<b>A news search finds nothing.</b> It reads the last few days first. Press " + b("Search older days") + " to look further back, or widen the period.",
        "<b>A layer shows nothing.</b> Check the period: 24 h may hide older reports. Some layers draw only when you zoom in.",
        "<b>“Point not saved: storage is full”.</b> Delete some saved items or workspaces you no longer need, then try again.",
        "<b>No alerts arrive.</b> On iPhone, open OSAP from the Home Screen. For alerts while OSAP is closed, use Push to phone.",
        "<b>New phone.</b> Use Settings, " + b("Sync my devices") + ", " + b("Move or back up with a file") + " before you reset the old one.",
        "<b>Where did the data come from?</b> Settings, " + b("Credits and data sources") + "."]) }
  ];
  if (!ROADS) S = S.filter(function (x) { return x.id !== "evac"; });
  /* the Easter egg hunt (assets/osap-hunt.js, loaded only when opened). Out of sight until its opening day, 9 AM in Tokyo on 8 January
     2027; the owner and the testers see it before then (OSAP_TIER.hunt()), and ?hunt=preview shows the card earlier in that visit. It never opens by itself: only from here, Settings, Search or a ?hunt=1 link */
  var HUNT = (function () {
    var q = /[?&]hunt=(1|preview)(&|$)/.exec(location.search || ""), early = false, was = false;
    try { if (q && q[1] === "preview") sessionStorage.setItem("osap-hunt-early", "1"); early = sessionStorage.getItem("osap-hunt-early") === "1"; was = sessionStorage.getItem("osap-hunt-open") === "1"; } catch (e) { early = !!q && q[1] === "preview"; }
    return { on: early || Date.now() >= Date.UTC(2027, 0, 8), asked: !!q || was };
  })();
  var HUNTSEC = { id: "hunt", t: "Easter egg hunt", h:
    "<p>Five new eggs every Friday, each one a real case. In most of them you work out who, what, when and where from evidence anyone can open; the last one follows the day's news. Every tool you need is in the Free plan. Nothing in OSAP was added or changed for the game.</p>" +
      '<p><button type="button" class="gshow" data-ghunt>See the eggs</button></p>' +
      "<ul><li>Clicking an egg starts its clock. Old eggs stay open.</li><li>A solved case gives up to 100 points: 50 for the answers, 25 for speed and 25 for using the right tools. Each hint costs 5.</li><li>Your score and badges are kept on your account. Other users can't see them.</li><li>It stays in a small card while you work.</li></ul>" };
  function hunt() {
    if (!HUNT.on) return;
    if (W.OSAP_HUNT) { W.OSAP_HUNT.open(); return; }
    var s = D.createElement("script"); s.src = "assets/osap-hunt.js"; s.onload = function () { if (W.OSAP_HUNT) W.OSAP_HUNT.open(); }; D.head.appendChild(s);
  }

  /* ---------- the page ---------- */
  var box = null, lastFocus = null;
  function build() {
    var SH = HUNT.on ? [S[0], HUNTSEC].concat(S.slice(1)) : S;
    box = D.createElement("div"); box.id = "guidedlg"; box.hidden = true;
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-labelledby", "guide-h");
    box.innerHTML =
      '<div class="ghead"><h2 id="guide-h">User guide</h2>' +
      '<button type="button" class="gbtn" data-g="print">Export PDF</button>' +
      '<button type="button" class="gx" data-g="close" aria-label="Close the guide">&times;</button></div>' +
      '<div class="gbody"><p class="gsub">AXIOM OSAP, Open Source Awareness Platform. Short help for each part of the app. It works with no signal.</p>' +
      '<div class="gtbtns gdoors">' + [["tour", "Take the tour", W.OSAP_TIPS], ["safe", "Staying hidden online", W.OSAP_SAFETY], ["reviews", "Reviews", W.OSAP_REVIEWS && W.OSAP_REVIEWS.on()]].map(function (d) {
        return d[2] ? '<button type="button" class="gshow" data-gdoor="' + d[0] + '">' + d[1] + "</button>" : ""; }).join("") + "</div>" +
      '<input type="search" class="gfind" placeholder="Find in the guide" aria-label="Find in the guide">' +
      '<nav class="gtoc" aria-label="Contents">' + SH.map(function (s) { return '<a href="#" data-gto="' + s.id + '">' + esc(s.t) + "</a>"; }).join("") + "</nav>" +
      '<p class="gnone" hidden>Nothing in the guide matches that.</p>' +
      SH.map(function (s) {
        /* "Show me in the app": the tips' ring walks through this feature's buttons (assets/osap-tips.js) */
        var walk = W.OSAP_TIPS && W.OSAP_TIPS.hasWalk(s.id) ? '<button type="button" class="gshow" data-gwalk="' + s.id + '"><span class="gtxt">Show me in the app</span></button>' : "";
        return '<section class="gsec" data-gsec="' + s.id + '"><h2>' + esc(s.t) + "</h2>" + walk + s.h + '<a href="#" class="gtop" data-gto="top">Back to contents</a></section>'; }).join("") +
      "</div>";
    D.body.appendChild(box);
    /* a picture that has not been saved yet is left out rather than shown broken */
    Array.prototype.forEach.call(box.querySelectorAll(".gfig img"), function (im) { im.addEventListener("error", function () { var f = im.closest("figure"); if (f) f.hidden = true; }); });
    box.addEventListener("click", function (e) {
      var t = e.target.closest && e.target.closest("[data-g],[data-gto],[data-gwalk],[data-gtgo],[data-gtips],[data-gplans],[data-gdoor],[data-ghunt]"); if (!t) return;
      e.preventDefault();
      if (t.hasAttribute("data-ghunt")) { close(); hunt(); return; }
      if (t.hasAttribute("data-gplans")) { if (W.OSAP_TIER && W.OSAP_TIER.open) { close(); W.OSAP_TIER.open(); } return; }
      var dr = t.getAttribute("data-gdoor");
      if (dr) { if (dr === "tour") W.OSAP_TIPS.tour("resume"); else { close(); (dr === "safe" ? W.OSAP_SAFETY : W.OSAP_REVIEWS).open(); } return; }
      if (t.hasAttribute("data-gwalk")) { if (W.OSAP_TIPS) W.OSAP_TIPS.walk(t.getAttribute("data-gwalk")); return; }
      if (t.hasAttribute("data-gtips")) { if (W.OSAP_TIPS && W.OSAP_TIPS.set) { W.OSAP_TIPS.set(t.getAttribute("data-gtips") === "on"); progress(); } return; }
      if (t.hasAttribute("data-gtgo")) { var gv = t.getAttribute("data-gtgo"); if (W.OSAP_TIPS) W.OSAP_TIPS.tour(gv === "resume" ? "resume" : +gv); return; }
      var g = t.getAttribute("data-g"), to = t.getAttribute("data-gto");
      if (g === "close") close();
      else if (g === "print") print();
      else if (to) go(to);
    });
    /* Esc closes the guide first, before the map's own Esc handlers see it */
    D.addEventListener("keydown", function (e) { if (e.key === "Escape" && box && !box.hidden) { e.stopImmediatePropagation(); e.preventDefault(); close(); } }, true);
    var find = box.querySelector(".gfind");
    find.addEventListener("input", function () { filter(find.value); });
    style();
  }
  /* "Your tour": each tour step ticked or not, Resume and Start again; and a tick on each Show me in the app already used.
     Read from the tips' progress (this device only) each time the guide opens. */
  function progress() {
    var T = W.OSAP_TIPS && W.OSAP_TIPS.progress ? W.OSAP_TIPS.progress() : null, el = box && box.querySelector("[data-gtour]");
    if (!T || !el) return;
    var resume = T.next ? T.steps[T.next - 1] : null, h = "<h3>Your tour</h3>";
    h += '<p class="gtsum" role="status">' + (T.seen === 0 ? "You have not taken the tour yet. It has " + T.total + " steps." :
      T.seen === T.total ? "You have seen all " + T.total + " steps of the tour." : "You have seen " + T.seen + " of " + T.total + " steps. The ones without a tick are still to see.") + "</p>";
    h += '<div class="gtbtns">' + (T.seen === 0 ? '<button type="button" class="gshow gtgo1" data-gtgo="1">Take the tour</button>' :
      resume ? '<button type="button" class="gshow gtgo1" data-gtgo="resume">Resume at step ' + resume.n + ": " + esc(resume.name) + "</button>" +
        '<button type="button" class="gshow" data-gtgo="1">Start again</button>' : '<button type="button" class="gshow gtgo1" data-gtgo="1">Take it again</button>') +
      (W.OSAP_TIPS.on ? '<button type="button" class="gshow" data-gtips="' + (W.OSAP_TIPS.on() ? "off" : "on") + '" aria-pressed="' + (W.OSAP_TIPS.on() ? "true" : "false") + '">' +
        (W.OSAP_TIPS.on() ? "Turn tips off" : "Turn tips on") + "</button>" : "") + "</div>";
    h += '<ol class="gtlist" aria-label="Tour steps">' + T.steps.map(function (x) {
      return '<li class="' + (x.seen ? "seen" : "") + '"><button type="button" data-gtgo="' + x.n + '"><span class="gtk" aria-hidden="true">' + (x.seen ? "&#10003;" : "") + "</span>" +
        '<span class="gtn">' + x.n + ".</span> " + esc(x.name) + '<span class="gts">' + (x.seen ? "Seen" : "Not seen") + "</span></button></li>";
    }).join("") + "</ol>";
    var walks = box.querySelectorAll("[data-gwalk]"), nw = 0;
    Array.prototype.forEach.call(walks, function (b) {
      var done = !!T.walked[b.getAttribute("data-gwalk")]; if (done) nw++;
      b.classList.toggle("gseen", done);
      b.setAttribute("aria-label", "Show me in the app" + (done ? " (seen)" : ""));
    });
    h += '<p class="gtsum">' + b("Show me in the app") + ": used in " + nw + " of " + walks.length + " sections.</p>";
    el.innerHTML = h;
  }
  /* the Course section: each lesson with its plan; a video only where the plan allows it and the lesson is out. The list comes
     from the plan's rules (OSAP_TIER.course()); the gate (netlify/edge-functions/osap-course.js) checks every video itself. */
  function course() {
    var el = box && box.querySelector("[data-gcourse]"), T = W.OSAP_TIER, L = T && T.course ? T.course() : null;
    if (!el || !L || !L.length) return;
    var names = { free: "Free", full: "Full" }, signed = T.signedIn && T.signedIn(), owner = T.owner && T.owner();
    el.innerHTML = L.map(function (l) {
      var plan = l.team ? "Team" : names[l.tier] || l.tier, can = owner || (T.allows && T.allows(l.tier)), body;
      if (!l.ready && !owner) body = '<p class="gcsoon">Coming soon.</p>';
      else if (!signed) body = '<p class="gcsoon">Sign in to watch.</p>';
      else if (!can) body = '<p class="gcsoon">Comes with the ' + esc(plan) + ' plan. <button type="button" class="gshow" data-gplans>See plans</button></p>';
      else body = '<video class="gvid" controls playsinline preload="none" poster="api/course/' + esc(l.id) + '.jpg" src="api/course/' + esc(l.id) + '.mp4" aria-label="Lesson ' + esc(l.n) + ": " + esc(l.title) + '"></video>' +
        (!l.ready ? '<p class="gcsoon">Not published yet: only you can see it.</p>' : "");
      return '<div class="gles"><h3>Lesson ' + esc(l.n) + ": " + esc(l.title) + ' <span class="gcplan">' + esc(plan) + " &middot; " + esc(l.mins) + "</span></h3><p>" + esc(l.about) + "</p>" + body + "</div>";
    }).join("");
  }
  function go(id) {
    var body = box.querySelector(".gbody");
    if (id === "top") { body.scrollTop = 0; return; }
    var el = box.querySelector('[data-gsec="' + id + '"]');
    if (el) { el.hidden = false; body.scrollTop = el.offsetTop - body.offsetTop - 4; }
  }
  /* find: keep the sections with every typed word, hide the rest */
  function filter(q) {
    var words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean), any = false;
    Array.prototype.forEach.call(box.querySelectorAll(".gsec"), function (s) {
      var text = s.textContent.toLowerCase(), hit = words.every(function (w) { return text.indexOf(w) >= 0; });
      s.hidden = !hit; if (hit) any = true;
    });
    box.querySelector(".gtoc").hidden = words.length > 0;
    box.querySelector(".gnone").hidden = any;
  }
  function open(id) {
    if (!box) build();
    lastFocus = D.activeElement;
    box.hidden = false; D.documentElement.classList.add("guide-open");
    progress(); course();
    var x = box.querySelector(".gx"); if (x) x.focus({ preventScroll: true });
    if (id) go(id); else box.querySelector(".gbody").scrollTop = 0;
  }
  function close() {
    if (!box || box.hidden) return;
    box.hidden = true; D.documentElement.classList.remove("guide-open");
    Array.prototype.forEach.call(box.querySelectorAll("video"), function (v) { try { v.pause(); } catch (e) {} });
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
  }
  /* print the whole guide: every section shown (a find in progress is cleared), the app itself hidden by the print CSS */
  function print() {
    var f = box.querySelector(".gfind"); if (f.value) { f.value = ""; filter(""); }
    Array.prototype.forEach.call(box.querySelectorAll("img[loading=lazy]"), function (im) { im.loading = "eager"; });
    setTimeout(function () { W.OSAP_PDF.print({ title: "AXIOM OSAP user guide", root: box }); }, 300);
  }
  function style() {
    var css = D.createElement("style"); css.id = "guide-css";
    css.textContent =
      "#guidedlg{position:fixed;inset:0;z-index:100003;background:var(--surface,#F1F4F7);color:var(--ink,#1A2129);display:flex;flex-direction:column}" +
      "#guidedlg[hidden]{display:none}" +
      "#guidedlg .gles{margin:12px 0 18px}#guidedlg .gles h3{margin:0 0 4px}#guidedlg .gcplan{font-weight:400;font-size:13px;color:var(--muted,#5A6672)}" +
      "#guidedlg .gvid{display:block;width:100%;max-width:720px;aspect-ratio:16/9;background:#000;border-radius:8px}" +
      "#guidedlg .gcsoon{color:var(--muted,#5A6672)}" +
      "@media print{#guidedlg .gvid{display:none}}" +
      "#guidedlg .ghead{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-bottom:1px solid var(--line,#C9D1DA);background:var(--surface,#F1F4F7)}" +
      "#guidedlg .ghead h2{flex:1;margin:0;font-size:18px}" +
      "#guidedlg .gbtn{min-height:40px;padding:0 12px;border:1px solid var(--line,#C9D1DA);border-radius:8px;background:var(--surface2,#E7EBF0);color:inherit;font:inherit;font-size:14px;cursor:pointer}" +
      "#guidedlg .gx{min-width:44px;min-height:44px;font-size:28px;line-height:1;background:none;border:none;color:inherit;cursor:pointer}" +
      "#guidedlg .gbody{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 16px 40px;font-size:15px;line-height:1.5}" +
      "#guidedlg .gbody>*{max-width:720px;margin-left:auto;margin-right:auto}" +
      "#guidedlg .gsub{color:var(--muted,#56626F);margin:0 auto 10px}" +
      "#guidedlg .gfind{display:block;width:100%;box-sizing:border-box;min-height:44px;padding:6px 12px;font:inherit;font-size:16px;border:1px solid var(--line,#C9D1DA);border-radius:8px;background:var(--surface,#fff);color:inherit}" +
      "#guidedlg .gtoc{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;margin-bottom:8px}" +
      "#guidedlg .gtoc a{display:inline-flex;align-items:center;min-height:36px;padding:0 12px;border-radius:999px;background:var(--accent-soft,#D6E3EE);color:var(--ink,#1A2129);text-decoration:none;font-size:14px}" +
      "#guidedlg .gsec{border-top:1px solid var(--line,#C9D1DA);padding-top:6px;margin-top:18px}" +
      "#guidedlg .gsec>h2{font-size:20px;margin:8px 0}#guidedlg h3{font-size:16px;margin:14px 0 4px}" +
      "#guidedlg ul{padding-left:20px;margin:6px 0}#guidedlg li{margin:5px 0}" +
      "#guidedlg .gb{font-weight:600;white-space:nowrap}" +
      "#guidedlg .gtip{background:var(--surface2,#E7EBF0);border-left:3px solid var(--accent,#1D5A86);padding:6px 10px;margin:10px 0;font-size:14px}" +
      "#guidedlg .gfig{margin:10px 0;text-align:center}#guidedlg .gfig[hidden]{display:none}" +
      "#guidedlg .gfig img{max-width:min(100%,300px);height:auto;border:1px solid var(--line,#C9D1DA);border-radius:10px}" +
      "#guidedlg .gfig figcaption{font-size:13px;color:var(--muted,#56626F);margin-top:2px}" +
      "#guidedlg .gtop{display:inline-block;margin-top:6px;font-size:13px;color:var(--accent,#1D5A86)}" +
      "#guidedlg .gnone{color:var(--muted,#56626F)}" +
      "#guidedlg .gshow{display:inline-flex;align-items:center;min-height:40px;margin:0 0 4px;padding:0 14px;border:1px solid var(--accent,#1D5A86);border-radius:999px;background:none;color:var(--accent,#1D5A86);font:inherit;font-size:14px;font-weight:600;cursor:pointer}" +
      "@media (pointer:coarse){#guidedlg .gshow{min-height:44px}}" +
      "#guidedlg .gshow.gseen .gtxt::after{content:'\\2713';margin-left:8px}" +
      "#guidedlg .gtour{margin-top:10px;padding:10px 12px;border:1px solid var(--line,#C9D1DA);border-radius:10px;background:var(--surface2,#E7EBF0)}" +
      "#guidedlg .gtour h3{margin:0 0 4px}#guidedlg .gtsum{margin:4px 0 8px;font-size:14px}" +
      "#guidedlg .gtbtns{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px}#guidedlg .gtgo1{background:var(--accent,#1D5A86);color:var(--on-accent,#fff)}" +
      "#guidedlg .gtlist{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:4px}" +
      "#guidedlg .gtlist li{margin:0}#guidedlg .gtlist button{display:flex;align-items:center;gap:6px;width:100%;min-height:44px;padding:4px 10px;font:inherit;font-size:14px;text-align:left;" +
      "border:1px solid var(--line,#C9D1DA);border-radius:8px;background:var(--surface,#fff);color:var(--ink,#1A2129);cursor:pointer}" +
      "#guidedlg .gtk{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;border:2px solid var(--muted,#56626F);font-size:12px;font-weight:700;box-sizing:border-box}" +
      "#guidedlg .gtlist li.seen .gtk{background:var(--accent,#1D5A86);border-color:var(--accent,#1D5A86);color:var(--on-accent,#fff)}" +
      "#guidedlg .gtn{color:var(--muted,#56626F);font-variant-numeric:tabular-nums}" +
      "#guidedlg .gts{margin-left:auto;padding-left:6px;white-space:nowrap;font-size:12px;color:var(--muted,#56626F)}" +
      /* print: only the guide, all of it, in ink on paper */
      "@media print{html.guide-open body>*:not(#guidedlg){display:none!important}" +
      "html.guide-open #guidedlg{position:static;display:block;background:#fff;color:#000}" +
      "html.guide-open #guidedlg .gbody{overflow:visible;padding:0;font-size:11pt}" +
      "html.guide-open #guidedlg .gbtn,html.guide-open #guidedlg .gx,html.guide-open #guidedlg .gfind,html.guide-open #guidedlg .gtop,html.guide-open #guidedlg .gshow,html.guide-open #guidedlg .gtour{display:none}" +
      "html.guide-open #guidedlg .gtoc a{background:none;padding:0 6px;min-height:0}" +
      "html.guide-open #guidedlg .gsec{break-inside:auto}html.guide-open #guidedlg .gsec>h2{break-after:avoid}" +
      "html.guide-open #guidedlg .gfig{break-inside:avoid;float:right;width:56mm;margin:0 0 3mm 5mm}html.guide-open #guidedlg .gfig img{max-width:100%;max-height:105mm;width:auto}" +
      "html.guide-open #guidedlg .gfig figcaption{font-size:8.5pt}html.guide-open #guidedlg .gsec{clear:both;display:flow-root}}";
    D.head.appendChild(css);
  }

  W.OSAP_GUIDE = { open: open, close: close, hunt: HUNT.on ? hunt : null, isOpen: function () { return !!box && !box.hidden; }, sections: function () { return S.map(function (s) { return { id: s.id, title: s.t }; }); },
    /* the sections with their text, read by tools/build_help_kb.mjs to build the help chat's guide extracts (tools/help_kb.json) */
    content: function () { return S.map(function (s) { return { id: s.id, title: s.t, html: s.h }; }); } };
  /* a ?hunt=1 link, or a page opened again while the hunt was on screen */
  function resume() { if (HUNT.on && HUNT.asked) (function wait(n) { if (W.TSAP && W.__asapMap) hunt(); else if (n < 120) setTimeout(function () { wait(n + 1); }, 500); })(0); }
  resume();
  if (!HUNT.on && W.setTimeout) (function tier(n) {
    var T = W.OSAP_TIER;
    if (!T || !T.ready) { if (n < 60) setTimeout(function () { tier(n + 1); }, 500); return; }
    T.ready.then(function () {
      if (HUNT.on || !T.hunt || !T.hunt()) return;
      HUNT.on = true; W.OSAP_GUIDE.hunt = hunt;
      if (box && box.hidden) { box.remove(); box = null; } /* made before the account was known: made again, with the hunt in it, when next opened */
      resume();
    });
  })(0);
})();
