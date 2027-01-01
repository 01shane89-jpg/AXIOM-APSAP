/* ASAP service worker: makes the app installable and usable offline.
   - Install is small on purpose: only the core shell (the page, manifest, icons, Leaflet and the app scripts, about 2 MB)
     must download before a new version takes over. Everything else in PRECACHE (all of data/, the packaged map tiles, the
     big logo) is saved afterwards one file at a time ("warm"), and a file that fails is simply tried again next time. An
     all-or-nothing 18 MB install used to fail on phones, which then kept an old version for good.
   - App shell (index.html, manifest, assets/): the page and the rest served cache-first from this version's own cache, so an
     open is always one whole release, replaced when VERSION changes. VERSION is a hash of index.html, the manifest and every file under assets/, set by
     `node tools/sw_version.mjs` (Check index.html fails a PR whose VERSION is out of date), so a phone never keeps an old script.
   - Everything under data/: network-first, kept in its own cache (DATA) that survives version changes, so a connected device
     always sees the newest published data and an offline one falls back to the last copy it saw. Data files wait at most
     DATA_WAIT and the page PAGE_WAIT for the network; the network copy is still saved when the wait runs out.
   - Live feeds (ThaiWater, GISTDA) are never cached here; the page handles their failure itself.
   - Map tiles from other hosts: cached as they are viewed, capped at MAX_TILES entries. Tiles a person saved for offline use
     (assets/osap-offline.js) live in their own cache, OFFLINE, which is read first and never trimmed. */
const VERSION = "9967d29b502b";
const SHELL = "asap-shell-" + VERSION, TILES = "asap-tiles", MAX_TILES = 1500, OFFLINE = "osap-offline";
// A phone on a slow connection opens from its saved copies rather than waiting: feed files wait at most DATA_WAIT ms and the
// page itself PAGE_WAIT ms for the network; the network copy keeps downloading and is used on the next open.
const DATA_WAIT = 1200, PAGE_WAIT = 2500;
// A saved data copy older than OLD_COPY_MS is not taken just because the network is slow: the page waits up to OLD_WAIT ms more
// for the network copy (10 Dec 2026: a phone showed the daily summary saved on 27 Nov, 13 days old, while the site's was new).
const OLD_COPY_MS = 6 * 3600e3, OLD_WAIT = 8000;
const oldCopy = (r) => { const t = Date.parse((r && r.headers.get("date")) || ""); return isFinite(t) && Date.now() - t > OLD_COPY_MS; };
const OWNER_ONLY = [/^\/locked\//, /^\/data\/live\/gnss\//, /^\/data\/(cnpresence|rupresence|irpresence)\//, /^\/assets\/osap-(rfi|rfihist|radarcov|radarsite|radarhub|gnss|darkships|airdark|darkfleet|tipcue|tipcue-lib|planeref|planeref-lib|satplanes|planes-lib|planes-worker|planes-proof|quiet|ugf|ugf-data|presence|seis|answerkey|msscore|ownerfree|trackday|idtricks|thinning|exercues|jamloc|photoplace|photoplace-lib|photoplace-worker)\.js$/];
const PRECACHE = [
"./",
"index.html",
"manifest.webmanifest",
"assets/osap-cyber.js",
"assets/osap-bets.js",
"assets/osap-readable.js",
"assets/osap-news.js",
"assets/osap-daily.js",
"assets/osap-lineage.js",
"assets/osap-threads.js",
"assets/osap-trail.js",
"assets/osap-trailmap.js",
"assets/osap-gap.js",
"assets/osap-ledger.js",
"assets/osap-followtrail.js",
"assets/osap-find.js",
"data/basemap/capitals.js",
"assets/osap-outletfacts.js","assets/osap-statevoice.js",
"assets/osap-reader.js",
"assets/osap-coverage.js",
"assets/osap-ask.js",
"assets/osap-mobility.js",
"assets/osap-panels.js",
"assets/osap-spikes.js",
"assets/osap-attention.js",
"assets/osap-homeabroad.js",
"assets/osap-since.js",
"data/thailand/power.js",
"data/thailand/flood-live-snapshot.js",
"data/thailand/flood-exposure.js",
"data/thailand/province-alerts.js",
"data/thailand/border-geometry.js",
"data/thailand/border-conflict.js",
"data/layers/th/insurgency.js",
"data/layers/th/crime.js",
"data/layers/th/scam.js",
"data/layers/th/aml.js",
"data/layers/th/weather.js",
"data/layers/th/safety.js",
"data/layers/th/transport.js",
"data/layers/th/infra.js",
"data/layers/th/health.js",
"data/layers/au/weather.js",
"data/layers/au/flood.js",
"data/layers/au/safety.js",
"data/layers/au/health.js",
"data/layers/au/crime.js",
"data/layers/au/insurgency.js",
"data/layers/au/aml.js",
"data/layers/au/border.js",
"data/layers/au/transport.js",
"data/layers/au/scam.js",
"data/layers/au/infra.js",
"data/layers/bd/health.js",
"data/layers/bd/insurgency.js",
"data/layers/bd/transport.js",
"data/layers/bd/border.js",
"data/layers/bd/safety.js",
"data/layers/bd/crime.js",
"data/layers/bd/infra.js",
"data/layers/bd/weather.js",
"data/layers/bd/aml.js",
"data/layers/bd/flood.js",
"data/layers/bd/scam.js",
"data/layers/bn/flood.js",
"data/layers/bn/transport.js",
"data/layers/bn/infra.js",
"data/layers/bn/aml.js",
"data/layers/bn/scam.js",
"data/layers/bn/safety.js",
"data/layers/bn/health.js",
"data/layers/bn/weather.js",
"data/layers/bn/crime.js",
"data/layers/bn/border.js",
"data/layers/bt/safety.js",
"data/layers/bt/infra.js",
"data/layers/bt/transport.js",
"data/layers/bt/flood.js",
"data/layers/bt/weather.js",
"data/layers/bt/crime.js",
"data/layers/bt/scam.js",
"data/layers/bt/health.js",
"data/layers/bt/border.js",
"data/layers/cn/scam.js",
"data/layers/cn/border.js",
"data/layers/cn/aml.js",
"data/layers/cn/crime.js",
"data/layers/cn/safety.js",
"data/layers/cn/weather.js",
"data/layers/cn/flood.js",
"data/layers/cn/infra.js",
"data/layers/cn/health.js",
"data/layers/cn/transport.js",
"data/layers/id/flood.js",
"data/layers/id/aml.js",
"data/layers/id/crime.js",
"data/layers/id/safety.js",
"data/layers/id/insurgency.js",
"data/layers/id/weather.js",
"data/layers/id/scam.js",
"data/layers/id/infra.js",
"data/layers/id/health.js",
"data/layers/id/border.js",
"data/layers/id/transport.js",
"data/layers/in/health.js",
"data/layers/in/scam.js",
"data/layers/in/transport.js",
"data/layers/in/border.js",
"data/layers/in/insurgency.js",
"data/layers/in/aml.js",
"data/layers/in/crime.js",
"data/layers/in/safety.js",
"data/layers/in/weather.js",
"data/layers/in/infra.js",
"data/layers/in/flood.js",
"data/layers/jp/health.js",
"data/layers/jp/border.js",
"data/layers/jp/aml.js",
"data/layers/jp/scam.js",
"data/layers/jp/infra.js",
"data/layers/jp/weather.js",
"data/layers/jp/safety.js",
"data/layers/jp/transport.js",
"data/layers/jp/crime.js",
"data/layers/jp/flood.js",
"data/layers/kh/border.js",
"data/layers/kh/aml.js",
"data/layers/kh/health.js",
"data/layers/kh/safety.js",
"data/layers/kh/transport.js",
"data/layers/kh/flood.js",
"data/layers/kh/scam.js",
"data/layers/kh/infra.js",
"data/layers/kh/weather.js",
"data/layers/kh/crime.js",
"data/layers/kp/border.js",
"data/layers/kp/weather.js",
"data/layers/kp/health.js",
"data/layers/kp/scam.js",
"data/layers/kp/flood.js",
"data/layers/kp/crime.js",
"data/layers/kp/aml.js",
"data/layers/kp/safety.js",
"data/layers/kp/transport.js",
"data/layers/kp/infra.js",
"data/layers/kr/transport.js",
"data/layers/kr/border.js",
"data/layers/kr/safety.js",
"data/layers/kr/aml.js",
"data/layers/kr/scam.js",
"data/layers/kr/crime.js",
"data/layers/kr/health.js",
"data/layers/kr/weather.js",
"data/layers/kr/infra.js",
"data/layers/kr/flood.js",
"data/layers/la/safety.js",
"data/layers/la/transport.js",
"data/layers/la/scam.js",
"data/layers/la/aml.js",
"data/layers/la/health.js",
"data/layers/la/infra.js",
"data/layers/la/crime.js",
"data/layers/la/weather.js",
"data/layers/la/flood.js",
"data/layers/la/border.js",
"data/layers/lk/aml.js",
"data/layers/lk/border.js",
"data/layers/lk/crime.js",
"data/layers/lk/health.js",
"data/layers/lk/scam.js",
"data/layers/lk/infra.js",
"data/layers/lk/weather.js",
"data/layers/lk/transport.js",
"data/layers/lk/safety.js",
"data/layers/lk/flood.js",
"data/layers/lk/insurgency.js",
"data/layers/mm/crime.js",
"data/layers/mm/insurgency.js",
"data/layers/mm/aml.js",
"data/layers/mm/infra.js",
"data/layers/mm/weather.js",
"data/layers/mm/health.js",
"data/layers/mm/safety.js",
"data/layers/mm/transport.js",
"data/layers/mm/flood.js",
"data/layers/mm/scam.js",
"data/layers/mm/border.js",
"data/layers/mn/aml.js",
"data/layers/mn/safety.js",
"data/layers/mn/weather.js",
"data/layers/mn/crime.js",
"data/layers/mn/border.js",
"data/layers/mn/health.js",
"data/layers/mn/transport.js",
"data/layers/mn/infra.js",
"data/layers/mn/scam.js",
"data/layers/mn/flood.js",
"data/layers/mv/health.js",
"data/layers/mv/transport.js",
"data/layers/mv/safety.js",
"data/layers/mv/weather.js",
"data/layers/mv/aml.js",
"data/layers/mv/flood.js",
"data/layers/mv/border.js",
"data/layers/mv/infra.js",
"data/layers/mv/crime.js",
"data/layers/mv/scam.js",
"data/layers/mv/insurgency.js",
"data/layers/my/safety.js",
"data/layers/my/infra.js",
"data/layers/my/flood.js",
"data/layers/my/weather.js",
"data/layers/my/transport.js",
"data/layers/my/aml.js",
"data/layers/my/health.js",
"data/layers/my/scam.js",
"data/layers/my/crime.js",
"data/layers/my/border.js",
"data/layers/my/insurgency.js",
"data/layers/np/scam.js",
"data/layers/np/transport.js",
"data/layers/np/border.js",
"data/layers/np/crime.js",
"data/layers/np/health.js",
"data/layers/np/aml.js",
"data/layers/np/weather.js",
"data/layers/np/flood.js",
"data/layers/np/safety.js",
"data/layers/np/infra.js",
"data/layers/np/insurgency.js",
"data/layers/nz/crime.js",
"data/layers/nz/safety.js",
"data/layers/nz/flood.js",
"data/layers/nz/weather.js",
"data/layers/nz/scam.js",
"data/layers/nz/infra.js",
"data/layers/nz/transport.js",
"data/layers/nz/health.js",
"data/layers/nz/border.js",
"data/layers/nz/aml.js",
"data/layers/nz/insurgency.js",
"data/layers/oki/border.js",
"data/layers/oki/crime.js",
"data/layers/oki/infra.js",
"data/layers/oki/scam.js",
"data/layers/oki/aml.js",
"data/layers/oki/transport.js",
"data/layers/oki/safety.js",
"data/layers/oki/health.js",
"data/layers/oki/weather.js",
"data/layers/oki/flood.js",
"data/layers/pg/aml.js",
"data/layers/pg/insurgency.js",
"data/layers/pg/border.js",
"data/layers/pg/weather.js",
"data/layers/pg/flood.js",
"data/layers/pg/safety.js",
"data/layers/pg/health.js",
"data/layers/pg/infra.js",
"data/layers/pg/transport.js",
"data/layers/pg/crime.js",
"data/layers/pg/scam.js",
"data/layers/ph/border.js",
"data/layers/ph/transport.js",
"data/layers/ph/insurgency.js",
"data/layers/ph/flood.js",
"data/layers/ph/scam.js",
"data/layers/ph/aml.js",
"data/layers/ph/safety.js",
"data/layers/ph/crime.js",
"data/layers/ph/health.js",
"data/layers/ph/infra.js",
"data/layers/ph/weather.js",
"data/layers/pk/transport.js",
"data/layers/pk/insurgency.js",
"data/layers/pk/safety.js",
"data/layers/pk/border.js",
"data/layers/pk/crime.js",
"data/layers/pk/infra.js",
"data/layers/pk/aml.js",
"data/layers/pk/health.js",
"data/layers/pk/weather.js",
"data/layers/pk/flood.js",
"data/layers/pk/scam.js",
"data/layers/sg/weather.js",
"data/layers/sg/safety.js",
"data/layers/sg/insurgency.js",
"data/layers/sg/scam.js",
"data/layers/sg/infra.js",
"data/layers/sg/flood.js",
"data/layers/sg/crime.js",
"data/layers/sg/aml.js",
"data/layers/sg/border.js",
"data/layers/sg/transport.js",
"data/layers/sg/health.js",
"data/layers/tl/health.js",
"data/layers/tl/infra.js",
"data/layers/tl/crime.js",
"data/layers/tl/flood.js",
"data/layers/tl/transport.js",
"data/layers/tl/scam.js",
"data/layers/tl/border.js",
"data/layers/tl/weather.js",
"data/layers/tl/aml.js",
"data/layers/tl/safety.js",
"data/layers/tl/insurgency.js",
"data/layers/tw/border.js",
"data/layers/tw/safety.js",
"data/layers/tw/health.js",
"data/layers/tw/aml.js",
"data/layers/tw/flood.js",
"data/layers/tw/infra.js",
"data/layers/tw/transport.js",
"data/layers/tw/scam.js",
"data/layers/tw/weather.js",
"data/layers/tw/crime.js",
"data/layers/vn/health.js",
"data/layers/vn/scam.js",
"data/layers/vn/crime.js",
"data/layers/vn/border.js",
"data/layers/vn/aml.js",
"data/layers/vn/weather.js",
"data/layers/vn/infra.js",
"data/layers/vn/transport.js",
"data/layers/vn/safety.js",
"data/layers/vn/flood.js",
"data/sof/au.js",
"data/sof/bd.js",
"data/sof/bn.js",
"data/sof/bt.js",
"data/sof/cn.js",
"data/sof/id.js",
"data/sof/in.js",
"data/sof/jp.js",
"data/sof/kh.js",
"data/sof/kp.js",
"data/sof/kr.js",
"data/sof/la.js",
"data/sof/lk.js",
"data/sof/mm.js",
"data/sof/mn.js",
"data/sof/mv.js",
"data/sof/my.js",
"data/sof/np.js",
"data/sof/nz.js",
"data/sof/oki.js",
"data/sof/pg.js",
"data/sof/ph.js",
"data/sof/pk.js",
"data/sof/sg.js",
"data/sof/th.js",
"data/sof/tl.js",
"data/sof/tw.js",
"data/sof/vn.js",
"data/brief/au.js",
"data/brief/bd.js",
"data/brief/bn.js",
"data/brief/bt.js",
"data/brief/cn.js",
"data/brief/id.js",
"data/brief/in.js",
"data/brief/jp.js",
"data/brief/kh.js",
"data/brief/kp.js",
"data/brief/kr.js",
"data/brief/la.js",
"data/brief/lk.js",
"data/brief/mm.js",
"data/brief/mn.js",
"data/brief/mv.js",
"data/brief/my.js",
"data/brief/np.js",
"data/brief/nz.js",
"data/brief/oki.js",
"data/brief/pg.js",
"data/brief/ph.js",
"data/brief/pk.js",
"data/brief/sg.js",
"data/brief/th.js",
"data/brief/tl.js",
"data/brief/tw.js",
"data/brief/vn.js",
"data/sof/exercises-outside.js",
"data/live/quakes.js",
"data/live/air-quality.js",
"data/live/gdacs.js",
"data/live/reliefweb.js",
"data/live/warnings.js",
"data/live/advisories.js",
"data/live/tsunami.js",
"data/live/volcano.js",
"data/live/outages.js",
"data/live/outbreaks.js",
"data/live/maritime.js",
"data/live/sanctions.js",
"data/live/displacement.js",
"data/live/national-quakes.js",
"data/live/eonet.js",
"data/live/ifrc.js",
"data/live/cdc.js",
"data/live/navwarnings.js",
"data/live/ucdp.js",
"data/live/deepsouth.js",
"data/live/storms.js",
"data/live/wx-forecast.js",
"data/live/roads.js",
"data/basemap/country-outlines.js",
"data/basemap/world-countries.js",
"data/basemap/regions.js",
"data/basemap/world-outlines.js",
"data/basemap/tz-zones.json",
"favicon.ico",
"assets/icons/favicon-16.png",
"assets/icons/favicon-32.png",
"assets/icons/apple-touch-icon.png",
"assets/icons/icon-192.png",
"assets/icons/icon-512.png",
"assets/icons/maskable-512.png",
"assets/logo-mark.png",
"assets/logo.png",
"assets/logo-cover.webp",
"assets/osap-cf-iran.js",
"assets/osap-heat.js",
"assets/osap-conflicts.js",
"assets/osap-space.js",
"assets/osap-cf-code.js",
"assets/osap-cf-match.js",
"assets/osap-incident-match.js",
"assets/osap-incident-links.js",
"assets/osap-source-docs.js",
"assets/osap-docview.js",
"assets/osap-cf-russia-ukraine.js",
"assets/osap-cf-thailand.js",
"assets/osap-cf-history.js",
"assets/osap-cf-sites.js",
"assets/osap-cf-deepsouth.js",
"assets/osap-cf-dspat.js",
"data/thailand/deepsouth-corridors.js",
"data/thailand/deepsouth-peace.js",
"assets/osap-evsum.js",
"assets/osap-digest.js",
"assets/osap-share.js",
"assets/osap-shared.js",
"assets/osap-relmatch.js",
"assets/osap-regions.js",
"assets/osap-push.js",
"assets/osap-team-alerts.js",
"assets/osap-team-activity.js",
"assets/osap-usage.js",
"assets/osap-boolq.js",
"assets/osap-health.js",
"assets/osap-clock.js",
"assets/osap-ds-review.js",
"assets/osap-carry.js",
"assets/osap-sync-boot.js",
"assets/osap-lock.js",
"assets/osap-stepup.js",
"assets/osap-tier.js",
"assets/osap-datagate.js",
"assets/osap-start.js",
"assets/osap-symbols.js",
"assets/osap-tlreport.js",
"assets/osap-ai.js",
"assets/osap-ai-worker.js",
"assets/osap-areasum.js",
"assets/osap-areareport.js",
"assets/osap-rb-core.js",
"assets/osap-rb.js",
"assets/osap-dssit.js",
"assets/osap-medcountry.js",
"assets/osap-aoi.js",
"assets/osap-viewrep.js",
"assets/osap-socialstats.js",
"assets/osap-geo.js",
"assets/osap-measure.js",
"assets/osap-rulers.js",
"assets/osap-draw.js",
"assets/osap-tools.js",
"assets/osap-zonetime.js",
"assets/osap-atak.js",
"assets/osap-imgdate.js",
"assets/osap-streetpics.js",
"assets/osap-pano.js",
"assets/osap-heatdates.js",
"assets/osap-mapkeys.js",
"assets/osap-tidy.js",
"assets/osap-cpick.js",
"assets/osap-install.js",
"assets/osap-press.js",
"assets/osap-hold.js",
"assets/osap-points.js",
"assets/osap-ptdeclutter.js",
"assets/osap-places.js",
"assets/osap-desk.js",
"assets/osap-stack.js",
"assets/osap-onmap.js",
"assets/osap-display.js",
"assets/osap-mlfold.js",
"assets/osap-3d.js",
"assets/osap-heading.js",
"assets/osap-compass.js",
"assets/osap-ws.js",
"assets/osap-tak.js",
"assets/osap-an-auto.js",
"assets/osap-analyst.js",
"data/thailand/deepsouth-entities.js",
"assets/osap-milsym.js",
"assets/osap-milsym-cat.js",
"assets/osap-icons-cat.js",
"assets/osap-maploading.js",
"assets/osap-grid.js",
"assets/osap-osm.js",
"assets/osap-power.js",
"assets/osap-surveil.js",
"assets/osap-cams.js",
"assets/osap-borders.js",
"assets/osap-pop.js",
"assets/osap-sat.js",
"assets/osap-satradar.js",
"assets/osap-reflayers.js",
"assets/osap-quake.js",
"assets/osap-newimg.js",
"assets/osap-plumes.js",
"assets/osap-lidar.js",
"assets/osap-terrainlayers.js",
"assets/osap-evac.js",
"assets/osap-dc.js",
"assets/osap-radiation.js",
"assets/osap-infra.js",
"assets/osap-bridges.js",
"assets/osap-route.js",
"assets/comms/radio-lib.js",
"assets/osap-comms.js",
"assets/osap-commsplan.js",
"assets/osap-search.js",
"assets/osap-mapshot.js",
"assets/osap-findall.js",
"assets/osap-bills.js",
"assets/osap-reviews.js",
"assets/osap-commission.js",
"assets/hospital-sources/base-provider.js",
"assets/hospital-sources/resolver.js",
"assets/hospital-sources/sof-provider.js",
"assets/hospital-sources/web-provider.js",
"assets/hospital-sources/osm-provider.js",
"assets/hospital-sources/countries/th-provider.js",
"assets/osap-facility-intel.js",
"assets/osap-medplan-decide.js",
"assets/osap-medplan-air.js",
"assets/osap-sea.js",
"assets/osap-seatransit.js",
"assets/osap-medplan-model.js",
"assets/osap-medplan.js",
"assets/osap-medslide.js",
"assets/osap-lz.js",
"assets/osap-dz.js",
"assets/osap-aircraft.js",
"assets/osap-dzso.js",
"assets/osap-survey.js",
"assets/osap-dive.js",
"assets/osap-terrain.js",
"assets/terrain/terrain-provider.js",
"assets/terrain/providers/remote-dem.js",
"assets/terrain/providers/packaged-dem.js",
"assets/terrain/viewshed-engine.js",
"assets/terrain/viewshed-worker.js",
"assets/terrain/canopy.js",
"assets/osap-xc.js",
"assets/osap-epe.js",
"assets/osap-flight.js",
"assets/osap-preview.js",
"assets/osap-nav.js",
"assets/osap-split.js",
"assets/osap-reports.js",
"assets/osap-intelbrief.js",
"assets/osap-osir.js",
"assets/osap-pdf.js",
"assets/vendor/html2canvas-1.4.1.min.js",
"assets/vendor/pptxgenjs-4.0.1.bundle.js",
"assets/osap-offline.js",
"assets/osap-move.js",
"assets/osap-protect.js",
"assets/osap-pic.js",
"assets/osap-leave.js",
"assets/osap-sold.js",
"assets/osap-vault.js",
"assets/osap-safety.js",
"assets/osap-wipe.js",
"assets/osap-layersync.js",
"assets/osap-sync.js",
"assets/osap-team.js",
"assets/osap-case-crypto.js",
"assets/osap-cases.js",
"assets/osap-choke.js",
"assets/osap-econ.js",
"assets/osap-risk.js",
"assets/osap-milref.js", "assets/osap-milmap.js",
"assets/osap-photocheck.js",
"assets/osap-seenit.js",
"assets/osap-picorigin.js",
"assets/osap-skyline.js",
"assets/osap-guide.js","assets/osap-guidepics.js",
"assets/osap-tips.js",
"assets/osap-help.js",
"assets/osap-railfeat.js",
"assets/osap-popmove.js",
"assets/osap-cursor.js",
"assets/osap-areafeat.js",
"assets/osap-axopen.js",
"assets/osap-i18n.js",
"assets/i18n/th.js",
"assets/i18n/vi.js",
"assets/i18n/fil.js",
"assets/i18n/id.js",
"assets/i18n/ms.js",
"assets/i18n/zh.js",
"assets/i18n/ja.js",
"assets/i18n/ko.js",
"assets/guide/today.jpg",
"assets/guide/map.jpg",
"assets/guide/datasets.jpg",
"assets/guide/weather.jpg",
"assets/guide/overlays.jpg",
"assets/guide/grid.jpg",
"assets/guide/ring.jpg",
"assets/guide/measure.jpg",
"assets/guide/route.jpg",
"assets/guide/area.jpg",
"assets/guide/point.jpg",
"assets/guide/watch.jpg",
"assets/guide/mywork.jpg",
"assets/guide/medplan.jpg",
"assets/guide/evac.jpg",
"assets/guide/lz.jpg",
"assets/guide/terrain.jpg",
"assets/guide/comms.jpg",
"assets/guide/reports.jpg",
"assets/guide/settings.jpg",
"assets/osap-illum.js",
"assets/osap-locate.js",
"assets/osap-drones.js",
"assets/osap-traffic.js",
"assets/osap-keydates.js",
"assets/osap-yoursky.js",
"assets/osap-warngeo.js",
"assets/osap-airspace.js",
"assets/osap-entity-lib.js",
"assets/osap-entities.js",
"assets/osap-today.js",
"assets/osap-update.js",
"assets/osap-archive.js",
"assets/osap-orig.js",
"assets/osap-mycountries.js",
"assets/osap-empty.js",
"assets/osap-srcs.js",
"assets/osap-weather.js",
"assets/osap-work.js",
"assets/osap-grade.js",
"assets/world-watermark.svg",
"assets/fonts/plex.css",
"assets/fonts/ibmplexmono--F63fjptAgt5VM-kVkqdyU8n1i8q1w.woff2",
"assets/fonts/ibmplexmono--F63fjptAgt5VM-kVkqdyU8n1iAq129k.woff2",
"assets/fonts/ibmplexmono--F63fjptAgt5VM-kVkqdyU8n1iEq129k.woff2",
"assets/fonts/ibmplexmono--F63fjptAgt5VM-kVkqdyU8n1iIq129k.woff2",
"assets/fonts/ibmplexmono--F63fjptAgt5VM-kVkqdyU8n1isq129k.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3twJwl1FgtIU.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3twJwl5FgtIU.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3twJwl9FgtIU.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3twJwlBFgg.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3twJwlRFgtIU.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3vAOwl1FgtIU.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3vAOwl5FgtIU.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3vAOwl9FgtIU.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3vAOwlBFgg.woff2",
"assets/fonts/ibmplexmono--F6qfjptAgt5VM-kVkqdyU8n3vAOwlRFgtIU.woff2",
"assets/fonts/ibmplexsans-zYXzKVElMYYaJe8bpLHnCwDKr932-G7dytD-Dmu1syxQKYbABA.woff2",
"assets/fonts/ibmplexsans-zYXzKVElMYYaJe8bpLHnCwDKr932-G7dytD-Dmu1syxRKYbABA.woff2",
"assets/fonts/ibmplexsans-zYXzKVElMYYaJe8bpLHnCwDKr932-G7dytD-Dmu1syxTKYbABA.woff2",
"assets/fonts/ibmplexsans-zYXzKVElMYYaJe8bpLHnCwDKr932-G7dytD-Dmu1syxaKYbABA.woff2",
"assets/fonts/ibmplexsans-zYXzKVElMYYaJe8bpLHnCwDKr932-G7dytD-Dmu1syxdKYbABA.woff2",
"assets/fonts/ibmplexsans-zYXzKVElMYYaJe8bpLHnCwDKr932-G7dytD-Dmu1syxeKYY.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY4S7bvhpYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY4S7bvipYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY4S7bvjpYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY4S7bvspYY.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY527LvhpYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY527LvipYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY527LvjpYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY527LvspYY.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY5a67vhpYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY5a67vipYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY5a67vjpYY1Fw.woff2",
"assets/fonts/ibmplexsanscondensed-Gg8gN4UfRSqiPg7Jn2ZI12V4DCEwkj1E4LVeHY5a67vspYY.woff2",
"assets/vendor/leaflet-1.9.4.js",
"assets/vendor/milsymbol-3.0.4.js"
];
// Network-first: the page and every data file. Only data/live and the flood snapshot change between deploys (the refresh
// jobs), but briefs, layers and reference data change in ordinary merges that do not touch assets/, so all of data/ is asked for.
// The sign-in code (assets/osap-tier.js) too: a reset or confirmation link opened right after a deploy must run the new copy,
// not the one the old version saved. The hand-off from the old address (assets/osap-carry.js) the same way.
const FRESH = [/\/index\.html$/, /\/$/, /\/data\//, /\/assets\/osap-tier\.js$/, /\/assets\/osap-carry\.js$/];
const NEVER = [/\/\/([^/]*\.)?huggingface\.co\//, /\/\/([^/]*\.)?hf\.co\//, /raw\.githubusercontent\.com\/mlc-ai\//,  // OSAP's AI model (assets/osap-ai.js): WebLLM keeps its own copy
  // Mapterhorn's coverage file (assets/osap-lidar.js) is read in byte ranges, which the Cache API cannot keep
  /download\.mapterhorn\.com\//,
  /thaiwater\.net/, /gistda\.or\.th/, /open-meteo\.com/, /gibs\.earthdata\.nasa\.gov/, /geo\.weather\.gc\.ca/, /maps\.dwd\.de/, /openwms\.fmi\.fi/, /geoservices\.knmi\.nl/, /jma\.go\.jp\/bosai\/jmatile/, /nowcoast\.noaa\.gov/, /api\.weather\.gov/, /raw\.githubusercontent\.com\/[^/]+\/[^/]+\/live-drones\//, /raw\.githubusercontent\.com\/[^/]+\/[^/]+\/live-air\//, /raw\.githubusercontent\.com\/[^/]+\/[^/]+\/live-avwx\//, /ais\.openwaters\.io/,
  // traffic camera stills (assets/osap-cams.js): always the agency's newest image, never a saved copy
  /api\.data\.gov\.sg\/v1\/transport/, /images\.data\.gov\.sg\//, /tdcctv\.data\.one\.gov\.hk/, /trafficnz\.info\/camera/, /jamcams\.tfl\.gov\.uk/,
  /weathercam\.digitraffic\.fi/, /drivebc\.ca\/images\//, /webcams\.transport\.nsw\.gov\.au/, /cwwp2\.dot\.ca\.gov\/data\/d\d+\/cctv\/image/, /webcams\.nyctmc\.org\/api\/cameras\/[^/]+\/image/,
  /\/map\/Cctv\/\d+/, /carsprogram\.org\//, /websvc\.coloradosprings\.gov\//, /atmsqf\.iowadot\.gov\//, /dot511\.nebraska\.gov\/images\//, /kcscout\.net\//,
  /images\.wsdot\.wa\.gov\//, /tripcheck\.com\/RoadCams\//, /cameras\.qldtraffic\.qld\.gov\.au\//, /vegagerdin\.is\/vgdata\/vefmyndavelar\//, /eismoinfo\.lt\/eismoinfo-backend\/image-provider\//, /data\.livetraffic\.com\/cameras\/[^/]+\.jpe?g/,
  /camerai1\.iticfoundation\.org\//, /telemetry\.dwr\.go\.th\/api\//,
  // added 2026-11-08: SC, VA, MI, AL, IL, Austin, King County, Lexington, Toronto, Calgary, Ottawa, ALERTCalifornia
  /scdotsnap\.[\w.-]*skyvdn\.com\/thumbs\//, /snapshot\.vdotcameras\.com\/thumbs\//, /micamerasimages\.net\//, /api\.algotraffic\.com\/v4\/Cameras\//, /cctv\.travelmidwest\.com\/snapshots\//,
  /cctv\.austinmobility\.io\/image\//, /info\.kingcounty\.gov\/transportation\/kcdot\/Roads\/TrafficCameras\//, /streamlock\.net(:\d+)?\/thumbnail/, /opendata\.toronto\.ca\/transportation\/tmc\/rescucameraimages\//,
  /trafficcam\.calgary\.ca\//, /traffic\.ottawa\.ca\/camera\?/, /cameras\.alertcalifornia\.org\/public-camera-data\//, /lakecountypassage\.com\//, /gis\.redmond\.gov\//, /mdotjboss\.state\.mi\.us\/docs\/drive\/camfiles\//,
  // volcano, river and weather camera stills (and JMA's camera page, read for the newest picture)
  /volcview\.wr\.usgs\.gov\/ashcam-api\/images\//, /images\.geonet\.org\.nz\/volcano\/cameras\//, /data\.jma\.go\.jp\/.*(volcam\.php|\/camera\/)/, /cam\.river\.go\.jp\/cam\//,
  /usgs-nims-images\.s3\.amazonaws\.com\//, /hpwren\.ucsd\.edu\/cameras\//, /egatwater\.egat\.co\.th\/assets\/CCTV\//, /etraffic\.dgt\.es\/camarasEtraffic\//, /ndbc\.noaa\.gov\/buoycam\.php/,
  // live camera video (playlists and their pieces): never kept, always the stream as it is now
  /cctv\d*\.dot\.wi\.gov\//, /itsstreaming[\w-]*\.dotd\.la\.gov\//i, /\.its\.nv\.gov(:\d+)?\//, /publicstreamer\d*\.cotrip\.org(:\d+)?\//, /video\d*\.iowadot\.gov(:\d+)?\//,
  /skysfs\d*\.trafficwise\.org\//, /wzmedia\.dot\.ca\.gov(:\d+)?\//, /video\.deldot\.gov(:\d+)?\//, /strmr\d*\.sha\.maryland\.gov\//];
// Saved after install rather than during it (see the top of this file).
// The font files (about 450 KB, the browser fetches only the subsets a page uses) are saved by the warm-up so text keeps its
// face with no signal on a device whose first visit fetched them before this worker took over.
const LATER = [/^data\//, /^assets\/fonts\/.*\.woff2$/, /^assets\/tiles-/, /^assets\/vendor\/milsymbol/, /^assets\/vendor\/pptxgenjs/, /^assets\/vendor\/html2canvas/, /^assets\/osap-milsym-cat/, /^assets\/osap-icons-cat/, /^assets\/logo\.png$/, /^assets\/world-watermark\.svg$/, /^assets\/guide\//];
const CORE = PRECACHE.filter((u) => !LATER.some((r) => r.test(u)));
const DATA = "asap-data";
const home = (u) => new URL(u, self.registration.scope).href;
const isData = (u) => /\/data\//.test(new URL(u, self.registration.scope).pathname);
const store = (u) => (isData(u) ? DATA : SHELL);
// The saved copy of a page, app file or data file: this release's own cache first, then the NEWEST older release still kept.
// caches.match() alone looks through the caches oldest first, so with no signal a phone that had not yet dropped earlier
// releases (their warm-up stopped before it finished, as iOS does) got the OLDEST saved page with this release's scripts: the
// header came up untidied, with the raw Period, Credits, Country brief and Light/Gray/Dark buttons (owner, 10 Dec 2026, airplane
// mode). tests/sw_offline_shell_smoke.mjs
// ignoreSearch makes the browser read every entry of the cache to find one file (27 Dec 2026, a PC with 1,139 saved data files: 159 ms
// for one data file, 43 ms for one app file, against under 1 ms by plain address). At a start some 45 data files and 150 app files each
// asked that way, one after another, and the page waited for them all. Copies are kept under the plain address, so that is asked
// first; only an app file or page not found there is looked for the slow way (activate drops data copies kept with a query).
async function find(cache, req) {
  const url = typeof req === "string" ? req : req.url, u = new URL(url, self.registration.scope);
  const hit = await cache.match(u.origin + u.pathname, { ignoreVary: true });
  return hit || (isData(url) ? undefined : cache.match(url, { ignoreSearch: true, ignoreVary: true }));
}
async function saved(req) {
  // ignoreVary: one copy is kept per address, so the request headers it was saved with (Vary: Accept-Encoding from the host)
  // must not hide it from a request whose headers differ (a page script versus this worker's own install request)
  const u = typeof req === "string" ? req : req.url;
  const own = await caches.open(store(u)).then((c) => find(c, req)).catch(() => null);
  if (own) return own;
  const older = (await caches.keys()).filter((k) => k.startsWith("asap-shell-") && k !== SHELL).reverse();   // keys() lists oldest first
  for (const k of older) { const r = await caches.open(k).then((c) => find(c, req)).catch(() => null); if (r) return r; }
  return undefined;
}
// A data copy that cannot be kept (the device's storage for this site is full) is tried once more after the map tile cache is
// halved: otherwise every newer copy was dropped without a word and the page kept the last one that fitted, days old.
// A non-commercial copy served to the owner's account alone (X-OSAP-Owner-Twin, netlify/edge-functions/osap-data.js) is never
// kept: it must not outlive signing out, or reach another account on the same device as its offline copy.
const save = (req, res) => { if (res.headers.get("x-osap-owner-twin")) return Promise.resolve(); const back = res.clone(); return caches.open(store(typeof req === "string" ? req : req.url)).then((c) => c.put(req, res)
  .catch(() => trim(TILES, MAX_TILES / 2).then(() => c.put(req, back)))).catch(() => {}); };
// Hidden areas (assets/osap-lock.js, tools/seal_hidden.mjs): these files are sealed in the repository and on the site, readable only
// with an owner device's private key. While that device is unlocked the page keeps the key in IndexedDB ("osap-lock", as a
// CryptoKey that cannot be exported) with its end time, and this worker opens the sealed files on their way to the page. The
// caches only ever hold the sealed copies; the opened copy is marked (X-OSAP-Unsealed) so the page does not save it either.
// Locked, or with no key, the sealed text is passed on as it is: one JavaScript comment, so a script runs nothing.
// SEALED must equal "sealed" in tools/hidden-areas.json (tests/seal.test.mjs); empty while no area is hidden.
const SEALED = [].map((r) => new RegExp(r));
const SEAL_PREFIX = "/*osap-sealed:v1 ";
function sealedPath(u) {
  const p = new URL(u).pathname, s = new URL(self.registration.scope).pathname;
  return p.startsWith(s) && SEALED.some((r) => r.test(p.slice(s.length)));
}
const unb64u = (t) => Uint8Array.from(atob(String(t).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
function lockKey() {
  return new Promise((done) => {
    try {
      const o = indexedDB.open("osap-lock", 1);
      o.onupgradeneeded = () => o.result.createObjectStore("k");
      o.onerror = () => done(null);
      o.onsuccess = () => {
        const db = o.result;
        try {
          const g = db.transaction("k").objectStore("k").get("open");
          g.onsuccess = () => { const r = g.result; db.close(); done(r && r.until > Date.now() && r.key && r.f ? r : null); };
          g.onerror = () => { db.close(); done(null); };
        } catch (e) { db.close(); done(null); }
      };
    } catch (e) { done(null); }
  });
}
async function unseal(res) {
  if (!res || !res.ok) return res;
  try {
    const text = await res.clone().text();
    if (!text.startsWith(SEAL_PREFIX)) return res;
    const k = await lockKey();
    if (!k) return res;
    const env = JSON.parse(text.slice(SEAL_PREFIX.length).replace(/\*\/\s*$/, "")), r = (env.r || []).find((x) => x.f === k.f);
    if (!r) return res;
    const S = crypto.subtle, e = unb64u(r.e);
    const eph = await S.importKey("spki", e, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const hk = await S.importKey("raw", await S.deriveBits({ name: "ECDH", public: eph }, k.key, 256), "HKDF", false, ["deriveKey"]);
    const kek = await S.deriveKey({ name: "HKDF", hash: "SHA-256", salt: e, info: new TextEncoder().encode("osap-seal v1") }, hk, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const ck = await S.importKey("raw", await S.decrypt({ name: "AES-GCM", iv: unb64u(r.iv) }, kek, unb64u(r.w)), "AES-GCM", false, ["decrypt"]);
    const z = await S.decrypt({ name: "AES-GCM", iv: unb64u(env.iv) }, ck, unb64u(env.c));
    const body = await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const h = new Headers(res.headers); h.delete("content-length"); h.delete("content-encoding"); h.set("X-OSAP-Unsealed", "1");
    return new Response(body, { status: 200, statusText: "OK", headers: h });
  } catch (err) { return res; }
}
const opened = (req) => (r) => (r && sealedPath(req.url) ? unseal(r) : r);
// The saved copy answered for a Refresh-now request because the network failed is marked (X-OSAP-Saved-Copy), so the page can
// say it is showing this device's last copy, not that OSAP stopped refreshing: on 9 Dec 2026 a laptop waking from sleep got the
// copy saved 12 h 43 min earlier and the Today badge read "DATA 12 H 43 MIN OLD" in red while every feed was fresh.
const savedCopy = (r, why) => {
  if (!r) return r;
  const h = new Headers(r.headers); h.set("X-OSAP-Saved-Copy", "1"); if (why) h.set("X-OSAP-Saved-Why", why);
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
};

// The host answered, but with a server error (500 to 599): the same as no answer, so this device's saved copy is used. Until 30 Dec
// 2026 an outage at the host that answered 503 showed its error page on devices that held a full copy of OSAP. Only server errors:
// signed out (401), not in the plan (402) and not there or locked (404) are real answers and are always passed on.
// tests/sw_host_error_smoke.mjs
const broke = (res) => !!res && res.status >= 500;

self.addEventListener("install", (e) => {
  // cache: "reload" skips the browser's HTTP cache (GitHub Pages lets it keep files for 10 minutes),
  // so a new version never stores the previous deploy's files.
  // Releases older than the one in use are dropped first: on a phone whose storage for this site was full of them, saving this
  // release's files failed every time, so the phone never moved on from an old release.
  e.waitUntil(dropOlder(1).catch(() => {}).then(() => caches.open(SHELL)).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
// Old version caches are dropped once this version has warmed; until then they are used only when offline.
let warming = null;
// plan: the signed-in plan's data rules, sent by the page on the Netlify site (assets/osap-datagate.js, tools/tiers.mjs). A file
// the plan cannot open is left out rather than asked for (and refused) on every warm-up.
const TIERS = ["free", "mid", "full"]; // mid: rules kept on a device from before 2026-12-30
function locked(u, plan) {
  if (!plan || !plan.data || !/^(data|source)\//.test(u)) return false;
  let need = plan.dataDefault || "full";
  for (const [re, t] of plan.data) { try { if (new RegExp(re).test(u)) { need = t; break; } } catch (e) { /* skip that rule */ } }
  return TIERS.indexOf(plan.tier) < TIERS.indexOf(need);
}
function warm(plan) {
  if (warming) return warming;
  warming = (async () => {
    const todo = [];
    for (const u of PRECACHE) if (u !== "./" && !locked(u, plan) && !(await caches.open(store(u)).then((c) => find(c, home(u))))) todo.push(u);
    // the app's own files (fonts, pictures, the rest of the shell) before the data files, so a phone that stops the worker part
    // way through still has the whole look of this release; older releases are dropped as soon as that part is saved
    const shell = todo.filter((u) => !isData(u)), data = todo.filter((u) => isData(u));
    let failed = 0, shellFailed = 0;
    const get = async (list) => { for (let i = 0; i < list.length; i += 4) {
      await Promise.all(list.slice(i, i + 4).map((u) => fetch(home(u), { cache: "no-cache", credentials: "same-origin" })
        .then((res) => { if (!res.ok) throw 0; return save(home(u), res); }).catch(() => { failed++; })));
    } };
    await get(shell); shellFailed = failed;
    if (!shellFailed) await dropOlder(0);
    await get(data);
    await dropOlder(0);
    return { n: PRECACHE.length, fetched: todo.length - failed, failed };
  })().finally(() => { warming = null; });
  return warming;
}
// Older releases' app caches, oldest first, keeping the newest `keep` of them (used only when this release lacks a file).
async function dropOlder(keep) {
  const old = (await caches.keys()).filter((k) => k.startsWith("asap-shell-") && k !== SHELL);
  await Promise.all(old.slice(0, Math.max(0, old.length - keep)).map((k) => caches.delete(k)));
}
self.addEventListener("activate", (e) => {
  // drop data copies saved under an address with a query (?t=...) by earlier versions; the plain-address copy stays.
  // Only the newest earlier release is kept until this one's warm-up has saved the app's files (it still has the fonts and
  // pictures this release saves after install); older ones went unused and piled up on phones whose warm-up never finished.
  e.waitUntil(Promise.all([self.clients.claim(), dropOlder(1).catch(() => {}),
    caches.open(DATA).then((c) => c.keys().then((ks) => Promise.all(ks.filter((k) => new URL(k.url).search).map((k) => c.delete(k))))).catch(() => {})]));
});
// The page asks for the warm-up once it has loaded, so it never competes with the first paint.
// Offline maps and data (assets/osap-offline.js) sends a MessageChannel port and waits for the answer, so a country is only
// called saved once the app's own files are on the device too.
self.addEventListener("message", (e) => {
  if (!(e.data === "warm" || (e.data && e.data.warm))) return;
  const port = e.ports && e.ports[0];
  e.waitUntil(warm(e.data.warm || null).then((r) => { if (port) port.postMessage(r || { n: PRECACHE.length, failed: 0 }); },
    () => { if (port) port.postMessage({ n: PRECACHE.length, failed: -1 }); }));
});
async function trim(name, max) {
  const c = await caches.open(name), ks = await c.keys();
  for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]);
}
// The newest pictures stay, up to MAX_GUIDE_PICS (about 12 MB); the guides' words (16 small pages) always stay.
const GUIDES = "osap-guides", MAX_GUIDE_PICS = 200;
async function trimGuides(c) {
  const ks = (await c.keys()).filter((k) => /\/guides\/img\//.test(k.url));
  for (let i = 0; i < ks.length - MAX_GUIDE_PICS; i++) await c.delete(ks[i]);
}
// The tile cache is trimmed once things go quiet, not after every tile: listing 1,500 saved tiles for each new one kept this
// worker busy while a map was filling in, and every tile waits on it.
let trimT = 0;
function trimTilesSoon() { if (!trimT) trimT = setTimeout(() => { trimT = 0; trim(TILES, MAX_TILES).catch(() => {}); }, 5000); }
// The network's copy first, this device's saved one when the network is slow, gone or failing: data files, and the page when this
// release has no saved copy of it.
function newest(e, req, url) {
  // "no-cache" asks the server every time (a cheap check when nothing changed), so a new deploy shows on the next load.
  // The save is part of the event (waitUntil), so the new copy is kept even when the saved one was shown and the phone
  // would otherwise stop the worker before the download finished.
  // A data file is kept once, under its plain address: the page adds ?t=<10 minutes> to some of them, and one saved copy
  // per value used to pile up, so a slow load (served with ignoreSearch) got the OLDEST copy, days out of date.
  const key = /\/data\//.test(url.pathname) ? url.origin + url.pathname : req.url;
  // The page gets the network copy as it comes; it used to wait until the copy was also written to this device's storage.
  let keeping = null;
  const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((res) => {
    if (res.ok) keeping = save(key, res.clone());
    return res;
  });
  e.waitUntil(net.then(() => keeping).catch(() => {}));
  // With no network and no saved copy, only a page load gets the saved page; a script or data file gets a plain network
  // error (handled by the page as a missing file) rather than the page's HTML, which threw "Unexpected token '<'" offline.
  const fallback = () => saved(req).then((r) => r || (req.mode === "navigate" ? saved(home("index.html")) : null)).then((r) => r || Response.error());
  // Feed files wait at most DATA_WAIT ms and the page PAGE_WAIT ms, then use the last saved copy so the page still opens;
  // the network copy keeps downloading and is saved for the next open (or Refresh now, above).
  const wait = /\/data\//.test(url.pathname) ? DATA_WAIT : PAGE_WAIT;
  return Promise.race([net.catch(() => null), new Promise((r) => setTimeout(() => r(null), wait))])
    .then((res) => res && !broke(res) ? res : saved(req).then((r) => {
      if (!r) return req.mode === "navigate" ? net.then((n) => (broke(n) ? saved(home("index.html")).then((x) => x || n) : n), () => saved(home("index.html")).then((x) => x || Promise.reject(new TypeError("offline")))) : net;
      if (wait !== DATA_WAIT || !oldCopy(r)) return r;
      return Promise.race([net.then((n) => (n && n.ok ? n : r), () => r), new Promise((ok) => setTimeout(() => ok(r), OLD_WAIT))]);
    })).catch(fallback).then(opened(req));
}
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // A request that asks not to be cached (cache: "no-store") goes straight to the network: Offline maps and data downloads
  // its tiles that way and saves them itself, so they are not also copied into the capped tile cache.
  if (url.origin !== location.origin && req.cache === "no-store") return;
  if (NEVER.some((r) => r.test(url.href))) return;
  // the paywall's sign-in and plan (Netlify site only, assets/osap-tier.js): always the network, never saved
  if (url.origin === location.origin && /^\/(api|\.netlify)\//.test(url.pathname)) return;
  // owner-only features (tools/locked.mjs): always the network, never saved, so nothing locked stays on a device after
  // signing out (tests/locked.test.mjs keeps this list equal to LOCKED)
  if (url.origin === location.origin && OWNER_ONLY.some((r) => r.test(url.pathname))) return;
  // Protected mode's relay (assets/osap-protect.js): map tiles come as /px?u=<tile address>. Tiles saved by Offline maps and
  // data are found under their own address, and relayed tiles are kept in TILES like any other; anything else relayed
  // (weather, search, routes, live feeds) is never saved.
  if (url.origin === location.origin && url.pathname === "/px" && url.searchParams.get("u")) {
    const inner = url.searchParams.get("u");
    let tile = false; try { tile = /\/\d+\/\d+\/\d+(\.\w+)?$/.test(new URL(inner).pathname); } catch (er) { /* not an address */ }
    if (!tile || NEVER.some((r) => r.test(inner))) return;
    const ok = (hit) => (hit && !(hit.type === "opaque" && req.mode === "cors") ? hit : null);
    e.respondWith(caches.open(OFFLINE).then((c) => c.match(inner, { ignoreVary: true })).catch(() => null).then(ok)
      .then((hit) => hit || caches.open(TILES).then((c) => c.match(req)).then(ok))
      .then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(TILES).then((c) => c.put(req, copy)).then(trimTilesSoon).catch(() => {})); }
        return res;
      })));
    return;
  }
  // OSAP's own page opens from this release's saved copy, with this release's scripts. It used to come from the network first, so an
  // open just after a release was the new page with the old scripts, and the page had to load a second time, after Today was already
  // on screen, to put that right (owner 2026-12-31: "It opens-then goes back to loading"). A newer release is found, installed and
  // moved to as before (index.html's last script, assets/osap-update.js), but never during an open. tests/open_once_smoke.mjs
  if (req.mode === "navigate" && url.origin === location.origin && (url.href.split(/[?#]/)[0] === home("./") || url.href.split(/[?#]/)[0] === home("index.html"))) {
    const own = caches.open(SHELL), kept = own.then((c) => find(c, home("index.html"))).catch(() => null);
    e.respondWith(kept.then((r) => r || newest(e, req, url)));
    // the host can still refuse the page itself (403, 451: a place OSAP may not be offered): then the saved page goes, so the next open
    // shows the host's answer
    e.waitUntil(kept.then((r) => r && fetch(home("index.html"), { method: "HEAD", cache: "no-store", credentials: "same-origin" })
      .then((h) => (h.status === 403 || h.status === 451) && own.then((c) => Promise.all([c.delete(home("./")), c.delete(home("index.html"))])))).catch(() => {}));
    return;
  }
  // The website's guides with pictures (netlify.toml /guides/, assets/osap-guidepics.js): the network first, so a guide changed on the
  // website is never hidden by an old copy; what was opened is kept for when there is no signal. Not part of the offline download.
  if (url.href.startsWith(home("guides/"))) {
    const key = url.origin + url.pathname, kept = () => caches.open(GUIDES).then((c) => c.match(key, { ignoreVary: true })).catch(() => null);
    e.respondWith(fetch(req.url, { cache: "no-cache", credentials: "omit" }).then((res) => {
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(GUIDES).then((c) => c.put(key, copy).then(() => trimGuides(c))).catch(() => {})); }
      return broke(res) ? kept().then((r) => r || res) : res;
    }, () => kept().then((r) => r || Response.error())));
    return;
  }
  if (url.origin === location.origin && FRESH.some((r) => r.test(url.pathname))) {
    if (/\/data\//.test(url.pathname) && url.searchParams.has("fresh")) {
      // Refresh now: wait for the network copy however long it takes, and save it as the copy for the plain address
      e.respondWith(fetch(req.url, { cache: "no-store", credentials: "same-origin" }).then((res) => {
        if (res.ok) e.waitUntil(save(url.origin + url.pathname, res.clone()));
        return broke(res) ? saved(req).then((r) => savedCopy(r, "host-error") || res) : res;
      }).catch(() => saved(req).then((r) => savedCopy(r))).then(opened(req)));
      return;
    }
    e.respondWith(newest(e, req, url));
    return;
  }
  if (url.origin === location.origin) {
    // App files: this version's copy first, then the network; an older version's copy only when the network or the host fails.
    e.respondWith(caches.open(isData(req.url) ? DATA : SHELL).then((c) => find(c, req)).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) e.waitUntil(save(req, res.clone()));
      return broke(res) ? saved(req).then((r) => r || res) : res;
    }).catch(() => saved(req).then((r) => r || Promise.reject(new TypeError("offline"))))));
    return;
  }
  // Tiles saved by "Offline maps and data" (assets/osap-offline.js) are looked up first and never trimmed; they are saved
  // under the plain address with no Vary, so the map's image requests find them however they were fetched.
  // Other hosts' files are otherwise only ever saved in TILES, so only that cache is searched (not every cache this app keeps).
  // A tile the map showed is saved opaque (no CORS); a canvas that asks for it with CORS (the Medical plan print map)
  // cannot use that copy, so it goes to the network and the CORS copy replaces it.
  const usable = (hit) => (hit && !(hit.type === "opaque" && req.mode === "cors") ? hit : null);
  e.respondWith(caches.open(OFFLINE).then((c) => c.match(req.url, { ignoreVary: true })).catch(() => null).then((hit) => usable(hit) || caches.open(TILES).then((c) => c.match(req)).then(usable)).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok || res.type === "opaque") {
      const copy = res.clone();
      e.waitUntil(caches.open(TILES).then((c) => c.put(req, copy)).then(trimTilesSoon).catch(() => {}));
    }
    return res;
  })));
});
// OSAP's own push alerts (2026-11-08, tools/webpush.mjs, netlify/functions/osap-webpush.mjs): the push check sends
// { t: title, b: text, u: link, g: tag, f: 1 for a flash alert }, encrypted for this device only. A link into the app is opened
// in this app (the two older addresses included), anything else is not followed. The text is a notice about a report, shown as sent.
const PUSH_BASES = ["https://osap.axiom-intelligence-systems.com/", "https://01shane89-jpg.github.io/AXIOM-APSAP/", "https://axiom-osap.netlify.app/"];
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { b: e.data ? e.data.text() : "" }; }
  let u = String(d.u || "./");
  const base = PUSH_BASES.find((b) => u.startsWith(b));
  u = base ? "./" + u.slice(base.length) : /^\.?\/?[?#]/.test(u) ? u : "./";
  const title = String(d.t || "OSAP alert").slice(0, 120);
  const body = String(d.b || "").slice(0, 700), at = Date.now();
  e.waitUntil(Promise.all([keepAlert({ t: title, b: body, u, at }), self.registration.showNotification(title, { body, tag: d.g ? "osap-" + String(d.g).slice(0, 60) : undefined,
    renotify: !!d.g, requireInteraction: !!d.f, icon: "assets/icons/icon-192.png", badge: "assets/icons/icon-192.png", data: { url: u, at } })]));
});
// What a push said is kept until OSAP opens, when My alerts takes it (index.html hitsDrain). Only where the page made the "osap-alerts"
// cache: it does so once push is set up here, and locking saved work drops it (assets/osap-vault.js), so a locked device keeps nothing.
// Never holds up or stops the notification.
const ALERTS = "osap-alerts", ALERTS_MAX = 60;
async function keepAlert(a) {
  try {
    if (!(await caches.has(ALERTS))) return;
    const c = await caches.open(ALERTS);
    await c.put(home("osap-alert/" + a.at + "-" + Math.random().toString(36).slice(2, 8)), new Response(JSON.stringify(a), { headers: { "content-type": "application/json" } }));
    const ks = await c.keys();
    await Promise.all(ks.slice(0, Math.max(0, ks.length - ALERTS_MAX)).map((k) => c.delete(k)));
    (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).forEach((w) => w.postMessage({ osapAlert: 1 }));
  } catch (x) { /* storage full or blocked: the notification still shows */ }
}
// The browser replaced or ended this device's sign-up for notifications: alerts sent to the old one no longer arrive. Only the
// signed-in page may change the watches on OSAP's server, so say it here; opening OSAP renews the sign-up (assets/osap-push.js).
self.addEventListener("pushsubscriptionchange", (e) => {
  e.waitUntil(self.registration.showNotification("Open OSAP to keep your alerts coming", { body: "This device's sign-up for alerts changed. Opening OSAP renews it.",
    tag: "osap-renew", requireInteraction: true, icon: "assets/icons/icon-192.png", badge: "assets/icons/icon-192.png", data: { url: "./" } }).catch(() => {}));
});
// Watch notifications (shown by the page, or pushed above): a tap opens the alert's story (or team ledger), and an alert with no
// story of its own (a test, a morning brief, "3 more reports") opens My alerts on it: ?walert=<when it came>.
// An iPhone does not reliably follow a notification's address: it can bring the app forward, or open it on its front page, and
// drop the rest (WebKit bug 263687). So the tap is also told to an open window directly, which answers when it has it, and left in
// the "osap-tap" cache for the page to find when it opens or comes forward (index.html tapPick). The address is the last resort.
const TAP = "osap-tap";
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const d = e.notification.data || {}, own = /[?&](wopen|ldopen)=/.test(d.url || "");
  const u = own ? d.url : "./?walert=" + (+d.at || 0) + (/#.*$/.exec(d.url || "") || [""])[0];
  const url = new URL(u, self.registration.scope).href, tap = { u, at: +d.at || 0, n: Date.now() };
  e.waitUntil(Promise.all([keepTap(tap), self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (cs) => {
    const c = cs.find((x) => x.url.startsWith(self.registration.scope) && !/[?&]watchscan=1/.test(x.url));
    if (!c) return self.clients.openWindow(url);
    const w = (await c.focus().catch(() => null)) || c;
    if (await tellTap(w, tap)) return null;
    return Promise.resolve(w.navigate ? w.navigate(url) : Promise.reject(new Error("no navigate"))).catch(() => self.clients.openWindow(url));
  })]).catch(() => {}));
});
// only where alerts are kept at all (see keepAlert): a locked device keeps nothing
async function keepTap(tap) {
  try { if (await caches.has(ALERTS)) await (await caches.open(TAP)).put(home("osap-tap"), new Response(JSON.stringify(tap), { headers: { "content-type": "application/json" } })); } catch (x) { /* blocked: the window is told, or the address opens it */ }
}
// true once the page says it took the tap; a page still loading, signed out or of an older release does not answer
function tellTap(w, tap) {
  return new Promise((done) => {
    const ch = new MessageChannel(); ch.port1.onmessage = () => done(true); setTimeout(() => done(false), 1500);
    try { w.postMessage({ osapTap: tap }, [ch.port2]); } catch (x) { done(false); }
  });
}
