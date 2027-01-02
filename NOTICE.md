# Third-party material and data sources

OSAP itself is not open source: see [LICENSE](LICENSE). The material below belongs to its owners and is used under their own terms. This file does not grant you any right to it; follow each owner's terms.

Terms were checked on 26 September 2026. This is not legal advice.

## Non-commercial (NC) sources

Some feeds are only free for non-commercial use. They are marked `"nc": true` in the feed lists, so they can be removed in one step before any commercial use:

- `tools/news_feeds.json` (news outlets and news searches)
- `tools/deepsouth_feeds.json` (Deep South feeds)
- `tools/conflicts.json` (conflict tab feeds)
- `data/comms/cov` (Comms tab measured coverage from Ookla Open Data; `"nc": true` in its `index.json`, removed by deleting the folder)

## Libraries, fonts and map material

- **Leaflet 1.9.4** (`assets/vendor/leaflet-1.9.4.js`): Copyright (c) 2010-2023 Volodymyr Agafonkin, (c) 2010-2011 CloudMade. BSD 2-Clause licence, reproduced below.
- **MapLibre GL JS 5.24.0** (`assets/vendor/maplibre-gl-5.24.0.js` and `.css`, loaded only when the 3D view is opened): Copyright (c) 2023 MapLibre contributors, (c) 2020 Mapbox (mapbox-gl-js v1.13 and earlier). BSD 3-Clause licence, full text in `assets/vendor/maplibre-gl-LICENSE.txt`.
- **Phosphor Icons 2.1.1** (pictures in the map icons, `assets/osap-symbols.js`, built by `tools/build_symbols.mjs`): Copyright (c) 2023 Phosphor Icons. MIT licence, full text in `assets/vendor/phosphor-icons-LICENSE.txt`.
- **PptxGenJS 4.0.1** (`assets/vendor/pptxgenjs-4.0.1.bundle.js`, loaded only when an intelligence brief is made as PowerPoint): Copyright (c) 2015-2022 Brent Ely. MIT licence. The bundle includes JSZip (Stuart Knightley and contributors), dual-licensed MIT or GPLv3 and used here under MIT. Full text in `assets/vendor/pptxgenjs-LICENSE.txt`.
- **html2canvas 1.4.1** (`assets/vendor/html2canvas-1.4.1.min.js`, loaded only when a report is made into a PDF on the device, as in an app opened from the iPhone or iPad Home Screen): Copyright (c) 2012 Niklas von Hertzen. MIT licence. Full text in `assets/vendor/html2canvas-LICENSE.txt`.
- **PDF.js 6.5.438** (`assets/vendor/pdfjs-6.5.438/`, unmodified files of the published `pdfjs-dist` package, loaded only when a PDF is opened in the document viewer): Copyright Mozilla Foundation and contributors. Apache 2.0 licence, full text in `LICENSE` there. It carries character maps by Adobe (`cmaps/LICENSE`), the Foxit and Liberation fonts (`standard_fonts/LICENSE_FOXIT`, `LICENSE_LIBERATION`), and the JBIG2, OpenJPEG and qcms decoders (licences in `wasm/`). The part that runs scripts inside a PDF is left out.
- **c2pa-web 0.17.5** (`assets/vendor/c2pa-web-0.17.5.js` and `.wasm.gz`, loaded only when a photo's signature is checked in Seen it before?): Copyright 2025 Adobe. MIT licence. The bundle includes highgain (Eli Mensch) and ts-deepmerge (Raice Hannay), both ISC. Full text in `assets/vendor/c2pa-web-LICENSE.txt`. The `.js` is the published package bundled into one file with esbuild; the `.wasm` is the package's own, gzipped.
- **Lists of accepted signers** (unmodified copies of 28 December 2026, used by the same check): the C2PA Trust List and TSA Trust List (`assets/vendor/c2pa-trust-list.pem`, `c2pa-tsa-trust-list.pem`), C2PA, [conformance-public](https://github.com/c2pa-org/conformance-public), CC BY 4.0; and the older interim list, closed on 1 January 2026 (`c2pa-interim-trust-list.pem`), Content Authenticity Initiative, [verify-site](https://github.com/contentauth/verify-site), Apache 2.0.
- **ppu-paddle-ocr 6.12.0** (`assets/vendor/ocr/ppu-paddle-ocr-6.12.0.js`, loaded only when Read the text is pressed in the Photo and video check): Copyright (c) 2025 PT. Perkasa Pilar Utama. MIT licence. The file is the published package bundled into one with esbuild, with its helper ppu-ocv 4.0.1 (same owner, MIT) and the script part of **ONNX Runtime Web 1.31.1**, Copyright (c) Microsoft Corporation, MIT licence; `ort-1.31.1.wasm.gz` is ONNX Runtime's own file, gzipped. Full texts in `assets/vendor/ocr/LICENSE.txt`.
- **PP-OCR letter files** (`assets/vendor/ocr/det-*.onnx`, `rec-*.onnx` and `.txt`, used by the same reader): PP-OCRv5 mobile and PP-OCRv6 tiny by PaddlePaddle ([PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)), Apache 2.0, in the ONNX form published at [ppu-paddle-ocr-models](https://huggingface.co/snowfluke/ppu-paddle-ocr-models). Renamed, otherwise unchanged. Apache 2.0 text in `assets/vendor/ocr/LICENSE.txt`.
- **Font Awesome Free** (Solid icon outlines, from the owner's icon library, in `tools/icon_art.json` and the map icons in `assets/osap-symbols.js`): Font Awesome Free by Fonticons, Inc., https://fontawesome.com. Icons licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/, terms at https://fontawesome.com/license/free). Changed: recolored, resized and set in OSAP's own round and square buttons.
- **milsymbol 3.0.4** (`assets/vendor/milsymbol-3.0.4.js`, draws the NATO symbols of military units): Copyright (c) 2017 Måns Beckman, spatialillusions.com. MIT licence, kept in the file header.
- **mil-std-2525 0.2.8** tables (names for the icon search in `assets/osap-milsym-cat.js`): Copyright (c) Måns Beckman, spatialillusions.com. MIT licence.
- **Maki 8.2.0** (Mapbox) and **Temaki 5.13.0** (rapideditor) map icons (pictures in the map icons, `assets/osap-symbols.js`, and the map point marker palettes, `assets/osap-icons-cat.js`, built by `tools/build_icon_palettes.mjs`): both dedicated to the public domain under CC0-1.0, no attribution required; credited here anyway. The lettered marker badges (ICP, CCP, HLZ and so on) are OSAP's own. No icon is copied from any TAK product.

## Services and data

| Source | Used for | Terms | Licence page |
|---|---|---|---|
| Esri World Light/Dark Gray Canvas basemap | Background map | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://www.esri.com/content/dam/arcgisonline/docs/tou_summary.pdf) |
| Esri World Hillshade | Elevation and LiDAR shading overlay (Layers menu) | Esri terms of use; free non-commercial use, commercial use needs a paid plan or permission | [terms](https://www.esri.com/content/dam/arcgisonline/docs/tou_summary.pdf) |
| GSI Japan hillshade tiles (地理院タイル 陰影起伏図) | Japan LiDAR relief overlay (Layers menu) | Free to use with credit to GSI | [terms](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html) |
| NASA LANCE flood tiles, live through GIBS (VIIRS VCDWD; MODIS MCDWD before 24 Jun 2025) | Flooding now and Thailand flood extent layers | Free to use | [terms](https://www.earthdata.nasa.gov/engage/open-data-services-software-policies) |
| NASA GIBS / Worldview imagery and VIIRS fire tiles | Satellite true colour and fire layers | Free to use | [terms](https://www.earthdata.nasa.gov/engage/open-data-services-software-policies) |
| Natural Earth 1:50m country outlines | Land and borders outside the packaged tiles | Free to use | [terms](https://www.naturalearthdata.com/about/terms-of-use/) |
| OpenStreetMap data (Thai-Cambodian border line, military areas, facilities, via Geofabrik) | Border line, facilities near the border, military areas | Free to use with attribution | [terms](https://www.openstreetmap.org/copyright) |
| Leaflet 1.9.4 | Map engine | Free to use with attribution | [terms](https://github.com/Leaflet/Leaflet/blob/main/LICENSE) |
| MapLibre GL JS 5.24.0 | 3D terrain view engine | Free to use with attribution | [terms](https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt) |
| Terrain Tiles on AWS (Mapzen/Tilezen terrarium; SRTM, GMTED, ETOPO1, NED and others) | Ground height in the 3D view, ground mobility, and line of sight in the Comms coverage check | Free to use with attribution | [terms](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Speedtest by Ookla Global Fixed and Mobile Network Performance Maps (Ookla Open Data, mobile tiles) | Comms tab: measured phone coverage (`data/comms/cov`, built by `tools/build_comms_coverage.py`) | CC BY-NC-SA 4.0: non-commercial (nc), credit Ookla, share derived data alike | [terms](https://github.com/teamookla/ookla-open-data/blob/master/LICENSE) |
| OpenCelliD community cell database (opencellid.org), monthly keyless copy at github.com/NorthveilSystems/treadstone-celldata | Comms tab: coverage by network (`data/comms/cells`, built by `tools/build_comms_cells.py`; places rounded and repeats merged; those files are shared under the same licence) | CC BY-SA 4.0: free to use, even commercially, with credit and share-alike | [terms](https://creativecommons.org/licenses/by-sa/4.0/) |
| FCC Antenna Structure Registration weekly public file (data.fcc.gov) | Comms tab: registered antenna structures in the US (`data/comms/fcc`, built by `tools/build_comms_fcc.py`; contact details left out) | US Government work; the FCC states no licence on the file | [about](https://www.fcc.gov/wireless/systems-utilities/antenna-structure-registration) |
| Mobile phone site lists: Arcep and ANFR, France (data.gouv.fr) | Comms tab: government list of phone sites (`data/comms/sites/fr`, built by `tools/build_comms_sites.py`; arranged by OSAP, antenna details left out) | Licence Ouverte 2.0: free to use, even commercially, with credit and date | [list](https://www.data.gouv.fr/datasets/donnees-sur-les-reseaux-mobiles) |
| Mobile phone site lists: UKE, Poland (dane.gov.pl) | The same, `data/comms/sites/pl` (radio permits) | CC BY 4.0: free to use, even commercially, with credit | [list](https://dane.gov.pl/pl/dataset/1075) |
| Mobile phone site lists: OFCOM, Switzerland (opendata.swiss) | The same, `data/comms/sites/ch` | Open use, source credited | [list](https://opendata.swiss/en/dataset/mobilfunkanlagen) |
| Mobile phone site lists: Cadastre GSM, Luxembourg (data.public.lu) | The same, `data/comms/sites/lu` | CC0 1.0 | [list](https://data.public.lu/en/datasets/authorisations-measurements-cadastre-gsm/) |
| OpenStreetMap data via the Overpass API (overpass-api.de, overpass.private.coffee) | Comms tab: communication masts, radio and TV towers, read live for the map area | Free to use with attribution (ODbL); public Overpass servers ask for fair use | [terms](https://www.openstreetmap.org/copyright) |
| IBM Plex Sans / Condensed / Mono (served from this site, assets/fonts) | Page typography | Free to use | [terms](https://github.com/IBM/plex/blob/master/LICENSE.txt) |
| GitHub Pages hosting and GitHub Actions | Hosts the app; hourly/15-min refresh jobs | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) |
| Google Translate free web endpoint (translate.googleapis.com, client=gtx) | Translating headlines and warnings | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://policies.google.com/terms) |
| MyMemory free anonymous API (Translated) | Translating headlines and warnings | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://mymemory.translated.net/terms-and-conditions) |
| Open-Meteo forecast, air-quality and marine APIs | 7-day forecast, air quality at posts, marine forecast | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://open-meteo.com/en/terms) |
| USGS ShakeMap | Overlays > Earthquakes: how hard the ground shook (areas drawn by OSAP from USGS's intensity grid) | Free to use (U.S. Government work, public domain) | [terms](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits) |
| Plate boundaries PB2002: Bird, P. (2003), doi:10.1029/2001GC000252, GeoJSON by Hugo Ahlenius, Nordpil | Overlays > Earthquakes: plate boundaries and trenches (data/quake/plates.json, joined and thinned) | Free to use, even commercially, with attribution | [ODC-By 1.0](https://opendatacommons.org/licenses/by/1-0/) |
| GEM Global Active Faults Database: Styron, R. and Pagani, M. (2020), doi:10.1177/8755293020944182 | Overlays > Earthquakes: fault lines (data/quake/faults.json, thinned and shortened; that file is shared under the same licence; the credit and licence are on the map, in saved map pictures and in Credits) | Free to use, even commercially, with attribution; share-alike | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| USGS earthquake feed | Earthquakes, alerts | Free to use | [terms](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits) |
| GDACS (EC JRC / UN OCHA) alerts, cyclone tracks, RSS | Disaster alerts, storm past tracks | Terms unclear; treat as non-commercial until permission is given | [terms](https://www.gdacs.org/About/termofuse.aspx) |
| Japan Meteorological Agency (typhoon tracks, quakes, warnings XML) | Typhoon cone, national quakes, Japan/Okinawa warnings | Free to use with attribution | [terms](https://www.jma.go.jp/jma/en/copyright.html) |
| JTWC warnings (US Navy) | Typhoon warning text | Free to use | [terms](https://www.metoc.navy.mil/jtwc/jtwc.html) |
| Bureau of Meteorology warnings XML (Australia) | Australian state weather warnings | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://www.bom.gov.au/copyright) |
| MetService NZ CAP warnings | NZ weather warnings | Free to use with attribution | [terms](https://about.metservice.com/our-data-access-policy) |
| NDMA SACHET CAP feed (India) | India warnings | Terms unclear; treat as non-commercial until permission is given | [terms](https://sachet.ndma.gov.in/) |
| Taiwan NCDR CAP alerts | Taiwan warnings | Free to use with attribution | [terms](https://data.gov.tw/license) |
| Taiwan township boundaries, Ministry of the Interior (`tools/warn_shapes/tw.json`, via taiwan-atlas, MIT) | The area each Taiwan warning covers | Open Government Data License, Taiwan 1.0: attribution | [data.gov.tw 7441](https://data.gov.tw/dataset/7441) |
| Japan Meteorological Agency warning areas (`tools/warn_shapes/jp.json`) | The area each Japan warning covers | Free to use with attribution | [terms](https://www.jma.go.jp/jma/en/copyright.html) |
| Hong Kong Observatory warnings API | Hong Kong warnings | Free to use with attribution | [terms](https://data.gov.hk/en/terms-and-conditions) |
| China National Meteorological Centre alarms | China warnings | Terms unclear; treat as non-commercial until permission is given | [terms](https://www.nmc.cn) |
| MET Malaysia via data.gov.my | Malaysia warnings | Free to use with attribution | [terms](https://data.gov.my/terms-of-use) |
| BMKG earthquake JSON (Indonesia) | National quakes | Free to use with attribution | [terms](https://data.bmkg.go.id/) |
| Thai Meteorological Department earthquake RSS | National quakes | Terms unclear; treat as non-commercial until permission is given | [terms](https://earthquake.tmd.go.th/) |
| ThaiWater / HII (NHC) gauges and rain API | Thailand flood gauges and rain | Terms unclear; treat as non-commercial until permission is given | [terms](https://www.thaiwater.net) |
| GISTDA flood and admin boundary services | Flooded subdistricts, boundaries | Terms unclear; treat as non-commercial until permission is given | [terms](https://gistdaportal.gistda.or.th) |
| NOAA Pacific Tsunami Warning Center bulletins | Tsunami bulletins | Free to use | [terms](https://www.tsunami.gov) |
| Smithsonian Global Volcanism Program weekly report | Volcano reports | Non-commercial only (NC) | [terms](https://volcano.si.edu/gvp_termsofuse.cfm) |
| Wikidata: volcanoes with a Smithsonian number, oil and gas fields | Known places near a heat detection (`data/places/heat-places.json`, built by `tools/build_heat_places.mjs`) | CC0 1.0: free to use, no conditions | [terms](https://www.wikidata.org/wiki/Wikidata:Licensing) |
| NASA EONET events | Open natural events | Free to use | [terms](https://www.earthdata.nasa.gov/engage/open-data-services-software-policies) |
| WHO Disease Outbreak News | Outbreak notices, health records | Non-commercial only (NC) | [terms](https://www.who.int/about/policies/publishing/copyright) |
| CDC travel health notices | Health notices | Free to use | [terms](https://www.cdc.gov/other/agencymaterials.html) |
| UNHCR population statistics API | Displacement figures | Free to use with attribution | [terms](https://www.unhcr.org/refugee-statistics/) |
| IFRC GO emergencies API | Emergencies list | Terms unclear; treat as non-commercial until permission is given | [terms](https://go.ifrc.org/) |
| US State Department travel advisories (API and RSS) | Advisory level, crisis response | Free to use | [terms](https://www.state.gov/copyright-information/) |
| Polymarket public trades and prices | Marks on unusual bets (docs/BETTING_WATCH.md) | Terms unclear for a paid product: the developer pages invite builders, the Terms of Use forbid scraping and passing data to financial firms | [terms](https://polymarket.com/tos) |
| IODA internet outage signals (Georgia Tech) | Outage signals | Terms unclear; treat as non-commercial until permission is given | [terms](https://ioda.inetintel.cc.gatech.edu/) |
| NGA MSI (ASAM, HYDROPAC nav warnings) | Maritime security, nav warnings | Free to use | [terms](https://msi.nga.mil) |
| US MARAD MSCI advisories | Maritime advisories | Free to use | [terms](https://www.maritime.dot.gov) |
| ReCAAP ISC documents | Maritime security documents | Terms unclear; treat as non-commercial until permission is given | [terms](https://www.recaap.org/terms) |
| US OFAC SDN list | Sanctions entries | Free to use | [terms](https://ofac.treasury.gov) |
| UCDP Candidate Events | Conflict events | Free to use with attribution | [terms](https://ucdp.uu.se/downloads/) |
| Copernicus CAMS air quality (via Open-Meteo) | Air quality | Free to use with attribution | [terms](https://atmosphere.copernicus.eu/) |
| 20 national news outlets' RSS feeds (tools/news_feeds.json) | Local news: headline + up to 280 characters of the outlet's summary, translated | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://help.abc.net.au/hc/en-us/articles/360001548096-ABC-Terms-of-Use) |
| Bluesky public API (Reuters, AP, AFP accounts) | Social posts | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://bsky.social/about/support/tos) |
| Telegram public channel previews (t.me/s) | News desk and BMKG channels | Free non-commercial use; commercial use needs a paid plan or permission | [terms](https://telegram.org/tos) |
| Researched records (source/, data/layers/) linking to news articles | All country layers | Free to use |  |
| Wikipedia (cited in some records and hospital coordinates) | Background facts | Free to use with attribution | [terms](https://en.wikipedia.org/wiki/Wikipedia:Copyrights) |
| OurAirports | Airports | Free to use | [terms](https://ourairports.com/data/) |
| WMO Radar Database (WRD), World Meteorological Organization (WMO) | Answer key for possible radar emitters (data/radars/wrd.json, trimmed, contact names removed; that file is shared under the same licence) | Free to use, even commercially, with attribution; share-alike | [CC BY-SA 4.0](https://wrd.mgm.gov.tr/Home/Terms) |
| UN/LOCODE | Seaports | Free to use | [terms](https://unece.org/trade/uncefact/unlocode) |

## Leaflet licence (BSD 2-Clause)

```
Copyright (c) 2010-2023, Volodymyr Agafonkin
Copyright (c) 2010-2011, CloudMade
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are
permitted provided that the following conditions are met:

   1. Redistributions of source code must retain the above copyright notice, this list of
      conditions and the following disclaimer.

   2. Redistributions in binary form must reproduce the above copyright notice, this list
      of conditions and the following disclaimer in the documentation and/or other materials
      provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY
EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE
COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT
OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION)
HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR
TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
