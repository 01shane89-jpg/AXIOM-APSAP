// The QA feature checklist (owner 2026-12-06: "we need a list of all the features so she can check them off as she goes").
// Every OSAP feature a tester can check, grouped by area, with the plan tools/tiers.mjs says opens it. The owner-only locked
// features (tools/locked.mjs, docs/LOCKED_FEATURES.md) are left out on purpose; tests/qa_notes.test.mjs checks none slip in.
// Feature ids never change once published: the team site keys its ticks and triage on them, and QA notes carry them.
// A feature that leaves the app keeps its entry with "retired" (a date): the note form and the help chat skip it.
// Served only to staff (netlify/functions/osap-qa.mjs): in the QA note form, and server to server to the team site.
export const QA_FEATURES = {
 "schema": "osap-qa-features/1",
 "updated": "2027-01-03",
 "about": "Every OSAP feature a tester can check, by area, with the plan it needs. The owner-only locked features (docs/LOCKED_FEATURES.md) are left out on purpose. tier = the plan tools/tiers.mjs says opens it (a data file it does not name needs Full); a lower plan should see a lock that opens the plans sheet. Feature ids never change once published (a feature that left the app stays listed with retired set, so old ticks and notes keep their name): the team site keys ticks and notes on them. Shown to staff in the QA note form (netlify/functions/osap-qa.mjs) and on the team site's QA page.",
 "features": [
  {
   "id": "acct-signup",
   "area": "Account and plans",
   "name": "Create an account and confirm the email",
   "tier": "free",
   "where": "Settings > Plan and sign-in",
   "check": "Sign-up email arrives, the link confirms, sign-in works on a second device."
  },
  {
   "id": "acct-signin",
   "area": "Account and plans",
   "name": "Sign in, sign out, forgot password",
   "tier": "free",
   "where": "Settings > Plan and sign-in",
   "check": "Wrong password message is clear; reset email arrives and the new password works."
  },
  {
   "id": "acct-plans",
   "area": "Account and plans",
   "name": "Plans sheet (Free, Full) and prices",
   "tier": "free",
   "where": "Settings > Plan and sign-in, or tap any lock",
   "check": "Prices match the website; a Free account that has not had it sees the 14-day free trial of Full at the top (no card), an account on the trial sees its end date and can still buy; a locked tool opens this sheet naming the plan it needs."
  },
  {
   "id": "acct-buy",
   "area": "Account and plans",
   "name": "Buy Full (Stripe checkout)",
   "tier": "free",
   "where": "Plans sheet > Choose Full, yearly or monthly",
   "check": "Checkout opens, payment switches the plan on within a minute, locks disappear after reload, receipt email arrives."
  },
  {
   "id": "acct-manage",
   "area": "Account and plans",
   "name": "Manage or cancel a subscription",
   "tier": "full",
   "where": "Settings > Plan and sign-in > Manage",
   "check": "Stripe portal opens; cancel and plan change take effect; app plan follows."
  },
  {
   "id": "acct-locks",
   "area": "Account and plans",
   "name": "Locks for lower plans",
   "tier": "free",
   "where": "Toolbar and Data sets on a Free account",
   "check": "Full tools and data sets show a lock and the plan name; tapping opens the plans sheet, never a broken tool."
  },
  {
   "id": "acct-team-plan",
   "area": "Account and plans",
   "name": "Team and organization page",
   "tier": "free",
   "where": "Settings > Plan and sign-in > Team and organization",
   "check": "Team prices and seat rules read correctly; checkout says payment opens soon."
  },
  {
   "id": "acct-team-claimwatch",
   "area": "Account and plans",
   "name": "Team claim watch (follow a claim with my team)",
   "tier": "full",
   "where": "Follow the trail > Claim ledger > Follow this claim with my team; Settings > Plan and sign-in > Team and organization > Team claim watch",
   "check": "Without a team it says a Team seat is needed; on a team the claim appears for every member; Alert me, Open ledger and Unpin work."
  },
  {
   "id": "acct-reviews",
   "area": "Account and plans",
   "name": "Leave a review",
   "tier": "free",
   "where": "Settings > User guide > Reviews",
   "check": "Review saves and waits for approval; the ask appears only after three weeks of use."
  },
  {
   "id": "start-load",
   "area": "Getting started",
   "name": "First load and loading screen",
   "tier": "free",
   "where": "Open the app",
   "check": "Loads in a few seconds on phone and laptop; no blank screen; coin logo shows while loading."
  },
  {
   "id": "start-setup",
   "area": "Getting started",
   "name": "First-time questions and My countries",
   "tier": "free",
   "where": "First open, or the country list > My countries and setup",
   "check": "Answers are kept; pinned countries show first; base country can be changed and stays changed."
  },
  {
   "id": "start-country",
   "area": "Getting started",
   "name": "Country picker (regions, US states, two countries on one map)",
   "tier": "free",
   "where": "Country list at the top",
   "check": "Every region opens; activity dots show; '+ Add a country to this map' works; switching is quick."
  },
  {
   "id": "start-period",
   "area": "Getting started",
   "name": "Reporting period (24 h to All, Custom)",
   "tier": "free",
   "where": "Period chip beside the gear",
   "check": "Lists and map change with the period; the chip names the period in force; Custom dates work."
  },
  {
   "id": "start-today",
   "area": "Getting started",
   "name": "Today start screen (weather, alerts, top stories)",
   "tier": "free",
   "where": "Toolbar > Today",
   "check": "Cards load for the chosen country; tapping a story opens it; closing Today shows the map."
  },
  {
   "id": "start-install",
   "area": "Getting started",
   "name": "Install OSAP as an app",
   "tier": "free",
   "where": "Settings > Install OSAP as an app",
   "check": "One-tap install on Chrome/Edge/Android; iPhone steps are right; installed app opens full screen."
  },
  {
   "id": "start-tour",
   "area": "Getting started",
   "name": "Tips and the tour",
   "tier": "free",
   "where": "Settings > User guide > Take the tour; Tips and the tour",
   "check": "Tour steps point at the right buttons; tips can be turned off and stay off."
  },
  {
   "id": "start-guide",
   "area": "Getting started",
   "name": "User guide (find box, Export PDF)",
   "tier": "free",
   "where": "Settings > User guide",
   "check": "Button names match the app; find box works; pictures load; Export PDF prints every section."
  },
  {
   "id": "news-today",
   "area": "News and reports",
   "name": "News and stories on Today",
   "tier": "free",
   "where": "Today",
   "check": "Only analyst-relevant news (no sport or celebrity); times in Zulu and local; source link opens."
  },
  {
   "id": "news-coverage",
   "area": "News and reports",
   "name": "Story coverage card (Most covered, Blindspots)",
   "tier": "free",
   "where": "Today > Story coverage",
   "check": "Toggle switches lists; counts look sensible; selected button is readable."
  },
  {
   "id": "news-timeline",
   "area": "News and reports",
   "name": "Timeline and Alerts tab",
   "tier": "free",
   "where": "Reports list > Timeline, Alerts",
   "check": "Reports in time order for the period; alert count matches the list."
  },
  {
   "id": "news-detail",
   "area": "News and reports",
   "name": "Report details (source, link, fingerprint, related reports)",
   "tier": "free",
   "where": "Tap any report",
   "check": "Source link opens; SHA-256 fingerprint shows; related reports make sense; original language shown with translation."
  },
  {
   "id": "news-fulltext",
   "area": "News and reports",
   "name": "Full article in the app or Read the full article",
   "tier": "free",
   "where": "Report details",
   "check": "Full text only for free-to-reuse sources; others show 'Read the full article' and open the outlet."
  },
  {
   "id": "news-translate",
   "area": "News and reports",
   "name": "Machine translation labels",
   "tier": "free",
   "where": "Any non-English report",
   "check": "Translated text is marked; untranslated shows the original; no invented sentences."
  },
  {
   "id": "news-search",
   "area": "News and reports",
   "name": "Search places, grids and reports",
   "tier": "free",
   "where": "Toolbar > Search",
   "check": "Place names, MGRS, UTM and lat/long all jump to the right spot; Enter works."
  },
  {
   "id": "news-social",
   "area": "News and reports",
   "name": "Social media view (Posts, By platform, Replies)",
   "tier": "full",
   "where": "Social media tab",
   "check": "Tabs switch; left-out posts sit behind 'Show left-out posts'; no personal names shown in Replies."
  },
  {
   "id": "news-claimtrail",
   "area": "News and reports",
   "name": "Claim ledger and source traceability",
   "tier": "full",
   "where": "Follow the trail > Claim ledger; or Today > Story coverage > Claim ledgers",
   "check": "Disputed stories show who said what first, who else carried it, and follow-ups; no true/false ruling."
  },
  {
   "id": "news-trail",
   "area": "News and reports",
   "name": "Follow the trail (on every report)",
   "tier": "free",
   "where": "Any report: the Follow the trail section when it is open, or the Follow the trail button where it is listed (Today, Local news, News search, Story coverage, conflict tabs, area summary, printed reports)",
   "check": "The original opens in one tap; a report in a followed story offers See the whole trail; one that is not says plainly why there is no trail; a story file that could not be read says so instead of no trail; on Free the trail opens and the document search is marked Full."
  },
  {
   "id": "news-source-docs",
   "area": "News and reports",
   "name": "Source documents (every document in one place)",
   "tier": "free",
   "where": "Reports > Source documents; My work > Source documents; or All source documents in Follow the trail",
   "check": "Start from your own question opens the document search with no report, and Open this question brings it back; documents you read are listed with the passage, your note and a link; search narrows the list; Open its trail goes back to the report; official documents OSAP proposes for the country are marked as machine proposals; Full only for those. Newsletters on Substack lists links that open in a new tab; none of their posts appear in OSAP."
  },
  {
   "id": "news-source",
   "area": "News and reports",
   "name": "Follow it to the source (read the document behind a headline)",
   "tier": "full",
   "where": "Follow the trail > Follow it to the source; or inside a claim ledger; or Reports > Source documents > Start from your own question",
   "check": "Search finds documents by collection and says when a collection could not be searched; Search this site lists pages of one site you name, or says why it cannot; Read it here shows the passages with the PDF page; a saved reading shows in the ledger and in the saved trail; no true/false ruling."
  },
  {
   "id": "news-docview",
   "area": "News and reports",
   "name": "Document viewer (a whole document, searched and marked)",
   "tier": "full",
   "where": "Follow it to the source > Read it here > Open the whole document, or See it on the page; or Reports > Source documents > Open a file",
   "check": "The PDF's real pages show; typed words are marked on the page, counted, and listed with page numbers; Next and Previous move between them; See it on the page lands on that passage; Use this passage fills step 3 with the passage and page; a scan says its words can't be searched; a site that is not open for reuse says to save the file instead; a file from this device opens with no connection."
  },
  {
   "id": "news-findreport",
   "area": "News and reports",
   "name": "Find in report (search words inside any report)",
   "tier": "free",
   "where": "Any open report: Find in report beside Export PDF, or the magnifier at the top of a report panel, claim ledger or Follow the trail",
   "check": "Words are marked in the report with a count for each; Next and Previous scroll to them; closing it clears the marks; an exported PDF or print has no marks and no search bar."
  },
  {
   "id": "news-godeeper",
   "area": "News and reports",
   "name": "The whole trail (a story in layers, connections)",
   "tier": "free",
   "where": "Follow the trail on a story in Today or Story coverage; or a report > Follow the trail > See the whole trail",
   "check": "Layers open (what happened, why, officials, who is affected, next); outlets and links match; a connection opens its story with a trail back."
  },
  {
   "id": "news-lineage",
   "area": "News and reports",
   "name": "Who reported it, who repeated it",
   "tier": "free",
   "where": "Follow the trail > All reports (or See who repeats whom at the top); a claim ledger; Follow the trail on a report",
   "check": "Each marked report's headline really gives that outlet as its source or runs the same wording; the link goes to the other report; no report is called original; no true/false ruling."
  },
  {
   "id": "news-sharetrail",
   "area": "News and reports",
   "name": "Share this trail (story trail picture)",
   "tier": "free",
   "where": "Follow the trail > Share this trail",
   "check": "Phone-sized picture shows the earliest report OSAP holds, who else carried it, denials and sources; it saves and shares."
  },
  {
   "id": "news-replevel",
   "area": "News and reports",
   "name": "Reporting level (spikes against normal)",
   "tier": "full",
   "where": "Today > Reporting level, under the daily summary",
   "check": "Levels show for the country; Free sees the Full lock that opens the plans sheet."
  },
  {
   "id": "news-since",
   "area": "News and reports",
   "name": "Since when? (first or worst in so many years, and the years outlets give)",
   "tier": "full",
   "where": "Today > Story coverage > Since when?; a story's own claims also show in Follow the trail > Check it",
   "check": "Each claim shows a bar for the year outlets point back to; headlines open at the outlet; Look for one in between opens the Archive with dates filled in (Full); Free sees the Full lock that opens the plans sheet."
  },
  {
   "id": "news-daily",
   "area": "News and reports",
   "name": "Daily country summary (AI) with source check",
   "tier": "full",
   "where": "Today > Daily summary",
   "check": "Summary is tagged AI generated; each line traces to a source; untraced lines are flagged or dropped."
  },
  {
   "id": "news-ask",
   "area": "News and reports",
   "name": "Ask about this country",
   "tier": "full",
   "where": "Today > Ask",
   "check": "Answers cite sources from the summary; refuses cleanly when it has no source; Free sees a lock."
  },
  {
   "id": "news-transcripts",
   "area": "News and reports",
   "name": "Official briefing video transcripts",
   "tier": "full",
   "where": "Reports from official briefings",
   "check": "Transcript opens and matches the video; marked as machine speech-to-text."
  },
  {
   "id": "news-flash",
   "area": "News and reports",
   "name": "Flash alerts",
   "tier": "free",
   "where": "Today and Alerts",
   "check": "Reported attacks, deaths and hazards appear as flash; no duplicates of the same event."
  },
  {
   "id": "tabs-datasets",
   "area": "Data sets and tabs",
   "name": "Data sets list (reporting topics)",
   "tier": "free",
   "where": "Toolbar > Data sets",
   "check": "Turning a set on adds its tab and map items; News, Alerts, Flood, Hazards, Weather, Timeline are free; others show Full locks."
  },
  {
   "id": "tabs-topic",
   "area": "Data sets and tabs",
   "name": "Custom topic (your own words and Boolean search)",
   "tier": "full",
   "where": "Data sets > custom topic",
   "check": "AND/OR/NOT words filter as the help text says; topic stays after reload."
  },
  {
   "id": "tabs-conflict",
   "area": "Data sets and tabs",
   "name": "Conflict tabs (e.g. Thai-Cambodian border, Deep South, Ukraine)",
   "tier": "full",
   "where": "Conflict tab in the reports list",
   "check": "Front lines, incidents and jump buttons work; panel order is title, jump buttons, map layers."
  },
  {
   "id": "tabs-incident",
   "area": "Data sets and tabs",
   "name": "Verified incident record and analyst confirm/reject",
   "tier": "full",
   "where": "Conflict tab > incident",
   "check": "Coded fields show; AI suggestions are marked; ticks save; CSV export opens."
  },
  {
   "id": "tabs-history",
   "area": "Data sets and tabs",
   "name": "History of violence (UCDP coded events)",
   "tier": "full",
   "where": "Conflict tab > History",
   "check": "Events load with dataset names; dates and places look right."
  },
  {
   "id": "tabs-deepsouth",
   "area": "Data sets and tabs",
   "name": "Deep South IED records, search, patterns and weekly brief",
   "tier": "full",
   "where": "Thailand > Deep South tab",
   "check": "IED search and print work; patterns chart loads; weekly brief opens."
  },
  {
   "id": "tabs-et",
   "area": "Data sets and tabs",
   "name": "UFO and UAP reports",
   "tier": "full",
   "where": "Data sets > UFO and UAP reports",
   "check": "Cases list loads and map pins match.",
   "retired": "2026-12-31"
  },
  {
   "id": "tabs-bills",
   "area": "Data sets and tabs",
   "name": "Bill tracker and beneficiaries trail (US)",
   "tier": "full",
   "where": "United States > Bills",
   "check": "Bills list loads; money and lobbying trail opens with sources; nonpartisan wording."
  },
  {
   "id": "tabs-econ",
   "area": "Data sets and tabs",
   "name": "Economy and trade data",
   "tier": "full",
   "where": "Today > pick a country > Economy",
   "check": "Currency, staple food and fuel prices and inflation load with source and date; World prices opens oil, gas, fertilizer and food."
  },
  {
   "id": "tabs-risk",
   "area": "Data sets and tabs",
   "name": "Risk rating equivalents (countries and cities)",
   "tier": "full",
   "where": "Country and city pop-ups",
   "check": "Rating shows with its source; not presented as OSAP's own judgment."
  },
  {
   "id": "tabs-chokepoints",
   "area": "Data sets and tabs",
   "name": "Maritime chokepoints",
   "tier": "full",
   "where": "Data sets or Overlays > Chokepoints",
   "check": "Chokepoints show with traffic and reporting; no owner-only marks appear."
  },
  {
   "id": "map-screen",
   "area": "Map screen",
   "name": "Map, grid strip and copy grid",
   "tier": "free",
   "where": "Bottom strip",
   "check": "Grid switches MGRS/decimal/DMS; copy works; map pans round the globe."
  },
  {
   "id": "map-location",
   "area": "Map screen",
   "name": "Use my location",
   "tier": "free",
   "where": "Settings > Use my location",
   "check": "Off by default; asks permission; target button follows you until you move the map."
  },
  {
   "id": "map-imgdate",
   "area": "Map screen",
   "name": "Date and source of the satellite picture on screen, in the corner of the map",
   "tier": "free",
   "where": "Toolbar > Base map > Satellite, zoomed in to street level: top left corner of the map",
   "check": "The date changes as the map moves between pictures; tapping it opens Esri's older pictures at the same spot; no line on Streets, Gray or Topographic."
  },
  {
   "id": "map-streetpics",
   "area": "Map screen",
   "name": "Street pictures on the map, with the day taken and the direction",
   "tier": "free",
   "where": "Overlays > Map display > Street pictures, on a satellite map at street level",
   "check": "Dots appear where pictures exist (central Bangkok, Paris); tapping one shows the picture, date, direction and source; in a busy city (Shibuya) every street Mapillary covers has dots; a source that did not answer is named."
  },
  {
   "id": "map-street360",
   "area": "Map screen",
   "name": "360° street pictures you can turn, with the direction on the map",
   "tier": "free",
   "where": "Overlays > Map display > Street pictures; tap a dot with a thick white ring, then Look around",
   "check": "Dragging and the arrow keys turn the picture, and the yellow wedge on the map turns with it; + and - zoom; Larger fills the map; no other dot opens while turning; Esc closes it. Try Mapillary in Shibuya and KartaView in Singapore (Fort Canning)."
  },
  {
   "id": "map-basemap",
   "area": "Map screen",
   "name": "Base maps (gray, streets in English, topo, satellite, Esri)",
   "tier": "free",
   "where": "Toolbar > Base map",
   "check": "Each base map loads; labels in English; satellite is sharp; no blank tiles."
  },
  {
   "id": "map-openin",
   "area": "Map screen",
   "name": "Open the same spot in Google, Yandex, Bing and other maps",
   "tier": "free",
   "where": "Right-click or long-press the map > Open in, or Toolbar > Base map > Google, Yandex, Bing and more",
   "check": "Each service opens in a new tab at the same spot, and the same zoom where it takes one; Yandex and 2GIS show the Leaving OSAP card first."
  },
  {
   "id": "map-keys",
   "area": "Map screen",
   "name": "Map keys: 1 to 9 switch maps, hold space for the previous map, H hides the panels",
   "tier": "free",
   "where": "Toolbar > View > Map keys, or press ? (on a computer)",
   "check": "Keys switch maps with the view unchanged; holding space shows the previous map and letting go returns; changed keys are kept; typing in a box is not affected."
  },
  {
   "id": "map-view",
   "area": "Map screen",
   "name": "View: grid lines, crosshair, compass, layout, full screen",
   "tier": "free",
   "where": "Toolbar > View, Layout, Full",
   "check": "Each switch works and is remembered; Map only / Map and list / List all work on phone and PC."
  },
  {
   "id": "map-3d",
   "area": "Map screen",
   "name": "3D terrain, scale bar and compass",
   "tier": "full",
   "where": "View > 3D",
   "check": "Terrain tilts smoothly; tools still work over 3D; compass resets north."
  },
  {
   "id": "map-panels",
   "area": "Map screen",
   "name": "Resizable, dockable and floating side panels (computer)",
   "tier": "free",
   "where": "Grip on a side panel",
   "check": "Dock left/right, float, reset; size kept on this device."
  },
  {
   "id": "map-deskleft",
   "area": "Map screen",
   "name": "Left column on a computer (folder tree, Map layers, Data sets)",
   "tier": "free",
   "where": "Any map screen 1200 px wide or more (not on phones)",
   "check": "Folders and their boxes turn layers on and off; folding keeps the map width; locked layers never listed."
  },
  {
   "id": "map-symbols",
   "area": "Map screen",
   "name": "Map icons and event pins",
   "tier": "free",
   "where": "Map markers",
   "check": "Markers use the right symbols; pins sit at the right place; dateline is right."
  },
  {
   "id": "map-heat",
   "area": "Map screen",
   "name": "Heat map and activity badges",
   "tier": "full",
   "where": "View or Overlays",
   "check": "Heat follows the reports in the period; badges count correctly."
  },
  {
   "id": "map-longpress",
   "area": "Map screen",
   "name": "Long-press ring (What's here, Drop a point, Plans, Find LZ, Satellite, Copy)",
   "tier": "free",
   "where": "Long-press the map",
   "check": "Each ring button works; no text-select bubble on iPhone."
  },
  {
   "id": "map-placehist",
   "area": "Map screen",
   "name": "History: background on a place (Wikipedia)",
   "tier": "free",
   "where": "Long-press the map > History",
   "check": "Articles near the spot, nearest first, each with a short summary and a link; Sources it cites lists the article's own sources by section; the list says it is background, not evidence; open sea says what was searched."
  },
  {
   "id": "map-sides",
   "area": "Map screen",
   "name": "Country sides (friend, neutral, hostile tint)",
   "tier": "full",
   "where": "Overlays > Country sides",
   "check": "Tint follows what you set; military sites follow your sides.",
   "retired": "2026-12-31"
  },
  {
   "id": "map-health",
   "area": "Map screen",
   "name": "Data freshness badge",
   "tier": "free",
   "where": "Data badge on the map",
   "check": "Green when fresh; amber names the late feed; tap explains."
  },
  {
   "id": "wx-layers",
   "area": "Weather and hazards",
   "name": "Weather layers (radar, cloud, wind, warnings, cyclones)",
   "tier": "free",
   "where": "Toolbar > Weather",
   "check": "Each layer draws; legend readable; time is shown."
  },
  {
   "id": "wx-forecast",
   "area": "Weather and hazards",
   "name": "Forecast, 5-day chart and weather impacts",
   "tier": "free",
   "where": "Weather > Forecast",
   "check": "Chart loads; impact ratings for a place make sense; pinch zoom works on iPhone."
  },
  {
   "id": "wx-metar",
   "area": "Weather and hazards",
   "name": "Airport weather (METAR/TAF)",
   "tier": "full",
   "where": "Reports > Weather > One page (or Area > Weather brief), Observed now",
   "check": "The nearest airfield's METAR is decoded with its time and age; a TAF in force is named; none within range says so."
  },
  {
   "id": "wx-heatdates",
   "area": "Weather and hazards",
   "name": "Heat detections by date: any day since November 2000, with exact time and satellite",
   "tier": "free",
   "where": "Data sets > Natural disasters > Heat detections by date",
   "check": "Pick an old day and today: dots change; tapping one gives UTC and local time, satellite, confidence and position; a satellite or day that did not load is named."
  },
  {
   "id": "wx-flood",
   "area": "Weather and hazards",
   "name": "Flood map and flood warnings",
   "tier": "free",
   "where": "Data sets > Flood",
   "check": "Flood overlay readable (no gray swamp); legend clears when turned off."
  },
  {
   "id": "wx-hazards",
   "area": "Weather and hazards",
   "name": "Earthquakes, tsunami, volcanoes, storms, GDACS",
   "tier": "free",
   "where": "Data sets > Hazards",
   "check": "Events show with time and source; tapping opens details."
  },
  {
   "id": "wx-illum",
   "area": "Weather and hazards",
   "name": "Night illumination",
   "tier": "full",
   "where": "Reports > Weather > Night light",
   "check": "Moon and sun times match the place; values make sense."
  },
  {
   "id": "wx-radiation",
   "area": "Weather and hazards",
   "name": "Air quality",
   "tier": "full",
   "where": "Weather > Air quality",
   "check": "Monitors load with readings and time."
  },
  {
   "id": "ov-quake",
   "area": "Overlays",
   "name": "Earthquakes (ground shaking, fault lines, plate boundaries)",
   "tier": "full",
   "where": "Toolbar > Overlays > Earthquakes",
   "check": "Shaking areas show in color round recent strong earthquakes; tapping one gives the strongest shaking on land and the USGS link; trench teeth and fault lines draw and can be tapped; the legend explains every color."
  },
  {
   "id": "ov-infra",
   "area": "Overlays",
   "name": "Infrastructure (power grid, data centers, sites, bridges)",
   "tier": "full",
   "where": "Toolbar > Overlays > Infrastructure",
   "check": "Each layer loads with official symbols; pop-ups show details and sources."
  },
  {
   "id": "ov-comms",
   "area": "Overlays",
   "name": "Communications infrastructure (masts, towers, phone coverage)",
   "tier": "full",
   "where": "Overlays > Infrastructure > Communications",
   "check": "Masts load; coverage by network colors are clear."
  },
  {
   "id": "ov-air",
   "area": "Overlays",
   "name": "All air traffic (ADS-B)",
   "tier": "full",
   "where": "Overlays > Aircraft",
   "check": "Planes move and are recent (minutes, not hours); pop-up shows flight details."
  },
  {
   "id": "ov-ships",
   "area": "Overlays",
   "name": "Ships (AIS) with credit line",
   "tier": "full",
   "where": "Overlays > Ships",
   "check": "Ships load; credit line shows; no owner-only marks appear.",
   "retired": "2026-12-31"
  },
  {
   "id": "ov-drones",
   "area": "Overlays",
   "name": "Drones and drone reporting",
   "tier": "full",
   "where": "Overlays > Drones",
   "check": "Reports load with sources; no owner-only marks appear."
  },
  {
   "id": "ov-transit",
   "area": "Overlays",
   "name": "Live public transport (buses, trains, ferries)",
   "tier": "full",
   "where": "Retired: no live public transport layer in the app",
   "check": "Nothing to check; kept so old ticks and notes keep their name.",
   "retired": "2026-12-21"
  },
  {
   "id": "ov-cams",
   "area": "Overlays",
   "name": "Official traffic cameras and mapped surveillance cameras",
   "tier": "full",
   "where": "Overlays > Cameras",
   "check": "Only official agency feeds play; mapped cameras are positions only."
  },
  {
   "id": "ov-pop",
   "area": "Overlays",
   "name": "Population density",
   "tier": "full",
   "where": "Overlays > Population",
   "check": "Layer draws; year picker works."
  },
  {
   "id": "ov-borders",
   "area": "Overlays",
   "name": "Country borders and territorial sea line",
   "tier": "free",
   "where": "Overlays > Boundaries",
   "check": "Fine outline and dashed 12 nm line for the open country."
  },
  {
   "id": "ov-places",
   "area": "Overlays",
   "name": "Places (hospitals, police, fuel, embassies, hotels, stations)",
   "tier": "full",
   "where": "Overlays > Places",
   "check": "Each group loads; pop-up has name and details; no private phones."
  },
  {
   "id": "ov-embassies",
   "area": "Overlays",
   "name": "Embassies and evacuation points",
   "tier": "full",
   "where": "Overlays > Embassies",
   "check": "Embassies load for the country with sources."
  },
  {
   "id": "ov-milsites",
   "area": "Overlays",
   "name": "Military sites",
   "tier": "full",
   "where": "Overlays > Military sites",
   "check": "Bases group by type and follow country sides."
  },
  {
   "id": "ov-mobility",
   "area": "Overlays",
   "name": "Ground mobility and roads",
   "tier": "full",
   "where": "Overlays > Roads",
   "check": "Road classes draw; legend matches."
  },
  {
   "id": "ov-satimg",
   "area": "Overlays",
   "name": "Satellite imagery: Sentinel-2 band views, NASA daily true color",
   "tier": "full",
   "where": "Overlays > Satellite imagery",
   "check": "Band views load for the area; NASA day picker changes the image."
  },
  {
   "id": "ov-nasa",
   "area": "Overlays",
   "name": "NASA imaging layers (radar imagery, land change alerts)",
   "tier": "full",
   "where": "Overlays > Satellite imagery > NASA",
   "check": "Layers load keyless; date shown; land change alerts list opens."
  },
  {
   "id": "ov-lidar",
   "area": "Overlays",
   "name": "Terrain layers and lidar where available",
   "tier": "full",
   "where": "Overlays > Terrain",
   "check": "Hillshade and elevation draw; lidar shows where offered."
  },
  {
   "id": "ov-space",
   "area": "Overlays",
   "name": "Your sky (satellites overhead)",
   "tier": "full",
   "where": "Today > Tools > Your sky",
   "check": "Newest satellite picture around you and the next passes; times in Zulu and local."
  },
  {
   "id": "ov-clear",
   "area": "Overlays",
   "name": "Clear map",
   "tier": "free",
   "where": "Data sets > Clear map",
   "check": "Takes every data set off the map at once; nothing stays stuck on the map."
  },
  {
   "id": "ov-onmap",
   "area": "Overlays",
   "name": "On the map: what is showing, with an off switch",
   "tier": "free",
   "where": "Map > On the map (over the Legend)",
   "check": "Lists every layer and data set that is on and why; Turn off takes it off the map; the button goes when nothing is on."
  },
  {
   "id": "tool-measure",
   "area": "Map tools",
   "name": "Measure distance, bearing and area",
   "tier": "free",
   "where": "Toolbar > Measure",
   "check": "Distances match units setting; saved rulers stay."
  },
  {
   "id": "tool-route",
   "area": "Map tools",
   "name": "Route on roads or straight line, waypoints",
   "tier": "full",
   "where": "Toolbar > Route",
   "check": "Route draws; add/delete waypoint works; map keeps its view; Zoom to route works."
  },
  {
   "id": "tool-route-saved",
   "area": "Map tools",
   "name": "Route between saved points, MGRS on points",
   "tier": "full",
   "where": "Route > From saved points",
   "check": "Saved points list; route builds between them."
  },
  {
   "id": "tool-drive",
   "area": "Map tools",
   "name": "Route preview, Drive and Drive 3D",
   "tier": "full",
   "where": "Route > Preview / Drive",
   "check": "Preview plays the route; Drive follows it; 3D works."
  },
  {
   "id": "tool-nav",
   "area": "Map tools",
   "name": "Navigate / Go (turn by turn)",
   "tier": "full",
   "where": "Route > Navigate",
   "check": "Your dot sits on the route; heading line shows; turns announced.",
   "retired": "2026-12-31"
  },
  {
   "id": "tool-area",
   "area": "Map tools",
   "name": "Draw an area (circle, square, polygon), edit shape",
   "tier": "full",
   "where": "Toolbar > Area",
   "check": "Draw, resize, turn and move; size and area figures right."
  },
  {
   "id": "tool-areasum",
   "area": "Map tools",
   "name": "Summarize area and related reports",
   "tier": "full",
   "where": "Area > Summarize",
   "check": "Summary appears after drawing; related reports are inside the area."
  },
  {
   "id": "tool-nai",
   "area": "Map tools",
   "name": "Save as NAI/TAI",
   "tier": "full",
   "where": "Area > Save as NAI/TAI",
   "check": "Saved area shows in My work and on the map after reload."
  },
  {
   "id": "tool-satba",
   "area": "Map tools",
   "name": "Satellite before/after (side by side, swipe)",
   "tier": "full",
   "where": "Area > Satellite before/after, or long-press the map > Satellite",
   "check": "Passes list with cloud %; swipe handle works; scene links open. How far back: a year and Oldest clear picture each bring a dated older picture with its meters per pixel."
  },
  {
   "id": "tool-draw",
   "area": "Map tools",
   "name": "Draw planning graphics (callout boxes, lines, phase lines, range rings, labels)",
   "tier": "free",
   "where": "Toolbar > Draw",
   "check": "Each graphic draws; styles and colors apply; saved with the workspace. A callout box takes typing on the map, drags and resizes, and its line stays on its spot."
  },
  {
   "id": "tool-point",
   "area": "Map tools",
   "name": "Points with notes, photos and icons",
   "tier": "full",
   "where": "Toolbar > Point",
   "check": "Point saves with photo; icon picker works; survives reload."
  },
  {
   "id": "tool-photocheck",
   "area": "Map tools",
   "name": "Photo and video check (metadata, sun and shadow, frames)",
   "tier": "full",
   "where": "Point > Check a photo or video",
   "check": "Metadata reads; shadow bearing gives times; video frame capture works; Read the text turns a clear sign into text beside its piece of the photo, in the letters picked; nothing uploads."
  },
  {
   "id": "tool-seenit",
   "area": "Map tools",
   "name": "Seen it before? (has this photo run before)",
   "tier": "free",
   "where": "Today > Tools > Photo and video check; Search; Photo check > Seen it before?",
   "check": "A picture that ran in the news is matched with its first appearance and link; a new picture says no match. On a photo with Content Credentials, Check the signature says who signed it and whether the file changed since."
  },
  {
   "id": "tool-skyline",
   "area": "Map tools",
   "name": "Skyline match (where the horizon fits the terrain)",
   "tier": "full",
   "where": "Point > Check a photo or video > Skyline",
   "check": "Trace the skyline; proposed spots appear on the map as proposals, not answers."
  },
  {
   "id": "tool-watch",
   "area": "Map tools",
   "name": "Watch an area or keywords (in-app alerts)",
   "tier": "full",
   "where": "Toolbar > Watch",
   "check": "Only new reports alert; notification permission asked once."
  },
  {
   "id": "tool-push",
   "area": "Map tools",
   "name": "Push alerts to phone and flash-only alerts",
   "tier": "full",
   "where": "Watch > Push to phone",
   "check": "Alert arrives with OSAP closed (iPhone: from Home Screen app); Free sees a lock."
  },
  {
   "id": "tool-area-alerts",
   "area": "Map tools",
   "name": "Change alerts by area",
   "tier": "full",
   "where": "Watch > around a city or drawn area",
   "check": "Change alerts list for the area; no owner-only alerts appear."
  },
  {
   "id": "work-mywork",
   "area": "My work and teams",
   "name": "My work: My places folders, saved reports and notes, what's new",
   "tier": "full",
   "where": "Toolbar > My work",
   "check": "Folders open; items jump to the map; What's new since last visit is right."
  },
  {
   "id": "work-workspaces",
   "area": "My work and teams",
   "name": "Workspaces and KML/KMZ import and export",
   "tier": "full",
   "where": "My work > Workspaces",
   "check": "New workspace, switch, export KML, import KML/KMZ round trip."
  },
  {
   "id": "work-tak",
   "area": "My work and teams",
   "name": "TAK data package export (ATAK/WinTAK)",
   "tier": "full",
   "where": "My work > Export > TAK",
   "check": "Package opens in ATAK/WinTAK with the right items."
  },
  {
   "id": "work-analyst",
   "area": "My work and teams",
   "name": "Analyst workspace (Add bar, link chart auto-populate)",
   "tier": "full",
   "where": "My work > Analyst",
   "check": "+Entity/+Link/+Note/+Location add items; link chart fills from reports."
  },
  {
   "id": "work-team",
   "area": "My work and teams",
   "name": "Team workspace (create, join by link, viewer link)",
   "tier": "full",
   "where": "My work > Workspaces > Share with a team",
   "check": "Second account joins; items sync with call signs; viewer cannot change items."
  },
  {
   "id": "work-cases",
   "area": "My work and teams",
   "name": "Team cases (lead, analyst, viewer roles)",
   "tier": "full",
   "where": "My work > Workspaces > Share as a case",
   "check": "Invite by email; roles enforced; removed member loses access."
  },
  {
   "id": "work-sync",
   "area": "My work and teams",
   "name": "Sync my devices",
   "tier": "free",
   "where": "Settings > Sync my devices",
   "check": "Workspace appears on a second device; changes flow both ways."
  },
  {
   "id": "work-move",
   "area": "My work and teams",
   "name": "Move to another device (passphrase backup)",
   "tier": "free",
   "where": "Settings > Sync my devices > Move or back up with a file",
   "check": "Backup restores on another device with the passphrase."
  },
  {
   "id": "plan-medplan",
   "area": "Plans",
   "name": "Medical plan (hospitals, evac times, routes, CONOP, print)",
   "tier": "full",
   "where": "Toolbar > Plans > Medical plan",
   "check": "Receiving hospitals have documented capabilities; times and routes plausible; print has all pages."
  },
  {
   "id": "plan-hospital",
   "area": "Plans",
   "name": "Hospital assessment",
   "tier": "free",
   "where": "Plans > Hospital assessment",
   "check": "Capabilities quote their evidence; translations marked. Plan check: tools/tiers.mjs sets no lock on this one; note it if it should be Full like Med plan."
  },
  {
   "id": "plan-medcountry",
   "area": "Plans",
   "name": "Country medical overview",
   "tier": "full",
   "where": "Reports > Medical > Country overview",
   "check": "Opens for the country with sources."
  },
  {
   "id": "plan-seatransit",
   "area": "Plans",
   "name": "Sea transit medevac assessment and RCC",
   "tier": "full",
   "where": "Plans > Sea transit medevac",
   "check": "Assessment builds for a point at sea; rescue center listed. Not in any menu except on the owner's account (23 Dec 2026)."
  },
  {
   "id": "plan-dive",
   "area": "Plans",
   "name": "Dive plan and dive medical plan (Navy tables)",
   "tier": "full",
   "where": "Plans > Dive plan",
   "check": "Table values match the Navy tables; chamber listed. Not in any menu except on the owner's account (23 Dec 2026)."
  },
  {
   "id": "plan-evac",
   "area": "Plans",
   "name": "Evacuation plan (P/A/C/E routes, checkpoints, phase lines)",
   "tier": "full",
   "where": "Plans > Evacuation plan",
   "check": "Routes to embassy, airports and seaport; roles editable; map graphics right; print.",
   "retired": "2026-12-31"
  },
  {
   "id": "plan-flight",
   "area": "Plans",
   "name": "Flight plan (airborne)",
   "tier": "full",
   "where": "Plans > Flight plan",
   "check": "Aircraft picker; legs and times compute. Not in any menu except on the owner's account (23 Dec 2026)."
  },
  {
   "id": "plan-lz",
   "area": "Plans",
   "name": "Landing zone finder",
   "tier": "full",
   "where": "Plans > Landing zones",
   "check": "LZs found near the point; size and slope figures; aircraft that fit. Free sees the plans sheet instead."
  },
  {
   "id": "plan-dzso",
   "area": "Plans",
   "name": "Drop zone (DZSO sheet, DZ edit on map)",
   "tier": "full",
   "where": "Plans > Drop zone (DZSO)",
   "check": "DZ handles move; sheet fills; hazards listed. Not in any menu except on the owner's account (23 Dec 2026)."
  },
  {
   "id": "plan-survey",
   "area": "Plans",
   "name": "Site survey (DZ, HLZ, airfield)",
   "tier": "full",
   "where": "Plans > Site survey",
   "check": "Survey form fills from the map; print works. Not in any menu except on the owner's account (23 Dec 2026)."
  },
  {
   "id": "plan-comms",
   "area": "Plans",
   "name": "Comms planning (PACE, coverage, links, networks, equipment)",
   "tier": "full",
   "where": "Toolbar > Comms",
   "check": "Each tab works; radio coverage from a point draws."
  },
  {
   "id": "plan-terrain",
   "area": "Plans",
   "name": "Terrain analysis (viewshed, line of sight)",
   "tier": "full",
   "where": "Plans > Terrain analysis",
   "check": "Viewshed draws; line-of-sight profile right; works on conflict tabs. Free sees the plans sheet instead."
  },
  {
   "id": "plan-wxbrief",
   "area": "Plans",
   "name": "Weather brief",
   "tier": "free",
   "where": "Weather > Weather reports and night light > One-page weather brief; or Reports > Weather > One page; or long-press > Plans > Weather brief here",
   "check": "Brief fills for the place and time."
  },
  {
   "id": "rep-menu",
   "area": "Reports and exports",
   "name": "Reports menu and grayed entries",
   "tier": "free",
   "where": "Reports",
   "check": "Every report listed; grayed ones say what to do first."
  },
  {
   "id": "rep-country",
   "area": "Reports and exports",
   "name": "Country brief and country report",
   "tier": "full",
   "where": "Reports > Country brief",
   "check": "Opens and exports PDF with title, time, page X of Y."
  },
  {
   "id": "rep-osir",
   "area": "Reports and exports",
   "name": "OSIR report",
   "tier": "full",
   "where": "Reports > OSIR",
   "check": "Sections in order; every source with SHA-256."
  },
  {
   "id": "rep-pptx",
   "area": "Reports and exports",
   "name": "Intelligence brief (PowerPoint)",
   "tier": "full",
   "where": "Reports > PowerPoint brief",
   "check": "Deck downloads; NEEDS ANALYST REVIEW boxes present; no judgments written by OSAP."
  },
  {
   "id": "rep-daily",
   "area": "Reports and exports",
   "name": "Daily summary and daily brief (PDF)",
   "tier": "full",
   "where": "Reports > Daily brief",
   "check": "PDF matches the summary; AI note present."
  },
  {
   "id": "rep-weather",
   "area": "Reports and exports",
   "name": "Weather reports (easy read, brief, 5-day chart, detailed)",
   "tier": "free",
   "where": "Reports > Weather",
   "check": "Each opens and prints."
  },
  {
   "id": "rep-onscreen",
   "area": "Reports and exports",
   "name": "Timeline report, summary of this tab, report list, event report",
   "tier": "full",
   "where": "Reports > Timeline",
   "check": "Each reflects what is on screen."
  },
  {
   "id": "rep-share",
   "area": "Reports and exports",
   "name": "Report to share (PDF)",
   "tier": "free",
   "where": "Reports > Report to share",
   "check": "Share picture/PDF has the right report and no locked data."
  },
  {
   "id": "rep-area",
   "area": "Reports and exports",
   "name": "Area summary, area report with maps, area brief (PDF)",
   "tier": "full",
   "where": "Reports > Area",
   "check": "Maps print; only reports inside the area."
  },
  {
   "id": "rep-route",
   "area": "Reports and exports",
   "name": "Route plan (print) and route search brief",
   "tier": "full",
   "where": "Reports > Route",
   "check": "Prints the summary, legs, waypoints, weather, hazards and directions. The printed sheet has no map."
  },
  {
   "id": "rep-builder",
   "area": "Reports and exports",
   "name": "Report builder (SITREP), snip to report, situation report",
   "tier": "full",
   "where": "Reports > Report builder",
   "check": "Snips land in the builder; Make sitrep on a data set tab opens a one-page draft; export works."
  },
  {
   "id": "set-display",
   "area": "Settings and safety",
   "name": "Map colors, grid format, distance units",
   "tier": "free",
   "where": "Settings",
   "check": "Each choice applies everywhere and is remembered."
  },
  {
   "id": "set-language",
   "area": "Settings and safety",
   "name": "App language (menus) with AI tag",
   "tier": "free",
   "where": "Settings > Language",
   "check": "Menus switch; reports stay original; AI generated tag shown."
  },
  {
   "id": "set-offline",
   "area": "Settings and safety",
   "name": "Offline maps and data",
   "tier": "full",
   "where": "Settings > Offline maps and data",
   "check": "Saved country opens in airplane mode."
  },
  {
   "id": "set-ai",
   "area": "Settings and safety",
   "name": "On-device AI",
   "tier": "free",
   "where": "Settings > On-device AI",
   "check": "Model downloads and summarizes on the device; clear message on unsupported phones."
  },
  {
   "id": "set-protect",
   "area": "Settings and safety",
   "name": "Protected mode, How OSAP protects your identity, Lock my saved work, Staying hidden online",
   "tier": "free",
   "where": "Settings > Staying secure",
   "check": "Lock asks for the passcode; protected mode hides what it says."
  },
  {
   "id": "set-erase",
   "area": "Settings and safety",
   "name": "Erase this device",
   "tier": "free",
   "where": "Settings > Erase this device",
   "check": "Asks to confirm; everything local is gone after."
  },
  {
   "id": "set-credits",
   "area": "Settings and safety",
   "name": "Credits and data sources",
   "tier": "free",
   "where": "Settings > Credits and data sources",
   "check": "Every source listed with licence."
  },
  {
   "id": "set-legal",
   "area": "Settings and safety",
   "name": "Privacy, terms and refunds pages",
   "tier": "free",
   "where": "Links in Settings and the plans sheet",
   "check": "Pages open and match the website."
  },
  {
   "id": "set-phone",
   "area": "Settings and safety",
   "name": "Phone layout (bottom sheet, toolbar scroll, no sideways drift)",
   "tier": "free",
   "where": "Any screen on a phone",
   "check": "Sheet drags up; nothing cut off on the left; toolbar scrolls."
  },
  {
   "id": "set-desktop",
   "area": "Settings and safety",
   "name": "Desktop program and Android app",
   "tier": "free",
   "where": "Website downloads, Play Store test build",
   "check": "Opens the live app full screen; sign-in carries over."
  }
 ]
};
