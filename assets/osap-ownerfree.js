/* AXIOM OSAP: free sources on the owner's account (owner 16 Dec 2026: "Add all the free data feeds to my unsold locked account";
   docs/LOCKED_FEATURES.md, tools/locked.mjs "ownerfree"). The paid version (assets/osap-sold.js, window.OSAP_SOLD = true) leaves
   out the free services whose terms do not cover a paid product. The owner's own account is not sold or for sale, so on it they
   come back: netlify/edge-functions/osap-locked.js sends this file to the owner's account alone (404 for everyone else, named
   access and staff included), and the service worker never saves it, so it does not outlive signing out.
   What it changes: the app's free-host switch (OSAP_SOLD) reads false, so the owner's browser asks the free map, imagery,
   topo and road-routing hosts again (OpenStreetMap tiles, EOX Sentinel-2 cloudless, OpenTopoMap, FOSSGIS OSRM and Valhalla,
   Esri's public servers, Planetary Computer Landsat, Esri Wayback, OpenSeaMap, Esri land cover). It does not change:
   - Open-Meteo: the relay to the site's commercial key installed by osap-sold.js stays, which is the better licence anyway.
   - Ships (Open Waters AIS): left as in the paid version; that provider's permission is being asked separately.
   - Anything decided on the server: the relays and the data gate check the owner themselves (isOwner), never this flag. */
window.OSAP_OWNER_FREE = true;
window.OSAP_SOLD = false;
