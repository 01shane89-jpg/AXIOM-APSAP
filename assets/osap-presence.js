/* AXIOM OSAP · Chinese, Russian and Iranian presence: the locked key (tools/locked.mjs "presence"; owner 20 Dec 2026, "also add
   the chinese, russian and iran presence data layer to the locked features").
   - The Netlify edge function (netlify/edge-functions/osap-locked.js) sends this file to the owner only; everyone else gets 404,
     so window.OSAP_PRESENCE stays unset and index.html does not offer the Chinese, Russian or Iranian presence data sets, the
     presence overlay or the Philippines' automatic presence pins.
   - The data (data/cnpresence, data/rupresence, data/irpresence) is sealed for the owner key by its jobs and opened only by
     netlify/edge-functions/osap-data.js for the owner, so this file grants nothing on its own: it only lets the page show what
     the server will already answer.
   - The display code itself stays in index.html (window.OSAP_PR, showPresence, showActorPresence). */
window.OSAP_PRESENCE = true;
