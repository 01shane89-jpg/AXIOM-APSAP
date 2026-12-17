// Sentinel-1 scenes for OSAP's radar checks: search, and reading a box of terrain-corrected backscatter. Shared plumbing (16 Dec
// 2026): dark ships from radar (tools/s1_ships.mjs, locked "darkships") and aircraft smears on cloudy passes (satplanes) build on it.
// Plain ES module with no Node-only parts: every network call goes through the `fetch` passed in, decompression uses the
// standard DecompressionStream, so the same code runs in a GitHub job and in the analyst's browser window.
//
// Source: Microsoft Planetary Computer (anonymous, free; short-lived read token from its SAS API, never stored).
//   - sentinel-1-rtc: radiometrically terrain-corrected gamma0 (linear power), 10 m, UTM, cloud-optimised GeoTIFF (float32,
//     deflate, floating-point predictor, 512 px tiles, overviews at 20/40/80 m...). Licence CC BY 4.0, processing by Catalyst,
//     from ESA Copernicus Sentinel-1 GRD ("Contains modified Copernicus Sentinel data [year]").
//   - sentinel-1-grd: the same passes in radar geometry; scene() also gives its annotation XML link, where each image line's
//     azimuth time is (rowTimes() reads it: the aircraft side needs the exact time of a row).
// Scene record: { id (RTC item id), grd (GRD item id), sat, start, end (ISO), dir ("ascending"|"descending"), relOrbit, absOrbit,
//   footprint (GeoJSON geometry), epsg, transform [a,b,c,d,e,f] (full resolution, metres), shape [rows, cols], href { vv, vh } }.
export const S1 = {
  stac: "https://planetarycomputer.microsoft.com/api/stac/v1",
  token: "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-rtc",
  tokenGrd: "https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-1-grd",
  lic: "CC BY 4.0 (Sentinel-1 RTC by Catalyst on Microsoft Planetary Computer; contains modified Copernicus Sentinel data)",
  credit: "Radar: contains modified Copernicus Sentinel data, RTC by Catalyst via Microsoft Planetary Computer (CC BY 4.0)",
  link: "https://planetarycomputer.microsoft.com/dataset/sentinel-1-rtc",
};
const MAX_TIFF_HEADER = 1 << 20;

async function getJson(fetchFn, url, init) {
  const r = await fetchFn(url, init);
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url.replace(/\?.*$/, ""));
  return r.json();
}

/** read tokens are cached per endpoint for 30 minutes (they last about an hour) */
const tokens = new Map();
export async function sas(fetchFn, url = S1.token) {
  const t = tokens.get(url);
  if (t && Date.now() - t.at < 30 * 60e3) return t.token;
  const j = await getJson(fetchFn, url);
  if (!j || typeof j.token !== "string") throw new Error("no read token");
  tokens.set(url, { token: j.token, at: Date.now() });
  return j.token;
}

function toScene(f) {
  const p = f.properties || {}, a = f.assets || {};
  return { id: f.id, grd: String(f.id).replace(/_rtc$/, ""), sat: String(f.id).slice(0, 3), start: p.start_datetime || p.datetime, end: p.end_datetime || p.datetime,
    dir: p["sat:orbit_state"], relOrbit: p["sat:relative_orbit"], absOrbit: p["sat:absolute_orbit"], footprint: f.geometry,
    epsg: +(String(p["proj:code"] || p["proj:epsg"] || "").replace(/^EPSG:/, "")) || null, transform: (p["proj:transform"] || []).slice(0, 6), shape: p["proj:shape"],
    href: { vv: a.vv && a.vv.href, vh: a.vh && a.vh.href } };
}

/** IW passes over bbox [minLon, minLat, maxLon, maxLat] between from and to (ISO), newest first (at most `limit`) */
export async function search(fetchFn, bbox, from, to, limit = 50) {
  const body = { collections: ["sentinel-1-rtc"], bbox, datetime: from + "/" + to, limit: Math.min(limit, 100), sortby: [{ field: "datetime", direction: "desc" }],
    query: { "sar:instrument_mode": { eq: "IW" } } };
  const j = await getJson(fetchFn, S1.stac + "/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (j.features || []).map(toScene).filter((s) => s.epsg && s.transform.length === 6 && s.href.vh);
}

// ---------- UTM (WGS 84) both ways: Krüger series, sub-millimetre inside a zone ----------
const A = 6378137, F = 1 / 298.257223563, K0 = 0.9996, N_ = F / (2 - F), A_ = (A / (1 + N_)) * (1 + N_ * N_ / 4 + N_ ** 4 / 64);
const al = [N_ / 2 - (2 / 3) * N_ ** 2 + (5 / 16) * N_ ** 3, (13 / 48) * N_ ** 2 - (3 / 5) * N_ ** 3, (61 / 240) * N_ ** 3];
const be = [N_ / 2 - (2 / 3) * N_ ** 2 + (37 / 96) * N_ ** 3, (1 / 48) * N_ ** 2 + (1 / 15) * N_ ** 3, (17 / 480) * N_ ** 3];
const de = [2 * N_ - (2 / 3) * N_ ** 2 - 2 * N_ ** 3, (7 / 3) * N_ ** 2 - (8 / 5) * N_ ** 3, (56 / 15) * N_ ** 3];
const zoneOf = (epsg) => { const z = epsg % 100, s = Math.floor(epsg / 100); if (!(s === 326 || s === 327) || z < 1 || z > 60) throw new Error("not a UTM code: " + epsg); return { z, south: s === 327 }; };
export function toUtm(epsg, lat, lon) {
  const { z, south } = zoneOf(epsg), r = Math.PI / 180, l0 = (z * 6 - 183) * r, phi = lat * r, lam = lon * r - l0, e = Math.sqrt(F * (2 - F));
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi))), xi = Math.atan2(t, Math.cos(lam)), eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let x = eta, y = xi;
  for (let j = 1; j <= 3; j++) { x += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); y += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); }
  return [500000 + K0 * A_ * x, (south ? 10000000 : 0) + K0 * A_ * y];
}
export function fromUtm(epsg, e, n) {
  const { z, south } = zoneOf(epsg), xi = (n - (south ? 10000000 : 0)) / (K0 * A_), eta = (e - 500000) / (K0 * A_);
  let x = xi, y = eta;
  for (let j = 1; j <= 3; j++) { x -= be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); y -= be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
  const chi = Math.asin(Math.sin(x) / Math.cosh(y));
  let phi = chi; for (let j = 1; j <= 3; j++) phi += de[j - 1] * Math.sin(2 * j * chi);
  return [(phi * 180) / Math.PI, z * 6 - 183 + (Math.atan2(Math.sinh(y), Math.cos(x)) * 180) / Math.PI];
}

// ---------- cloud-optimised GeoTIFF: header, overviews, tiles ----------
async function range(fetchFn, url, a, b) {
  const r = await fetchFn(url, { headers: { range: "bytes=" + a + "-" + (b - 1) } });
  if (!(r.status === 206 || r.status === 200)) throw new Error("HTTP " + r.status + " reading the image");
  const buf = new Uint8Array(await r.arrayBuffer());
  return r.status === 200 ? buf.subarray(a, b) : buf;
}
/** parses a classic little/big-endian tiled TIFF's image directories (full image and overviews) */
export async function tiffInfo(fetchFn, url) {
  let head = await range(fetchFn, url, 0, 65536);
  const le = head[0] === 0x49, dv = () => new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (dv().getUint16(2, le) !== 42) throw new Error("not a classic TIFF (BigTIFF not handled)");
  const need = async (end) => { if (end > head.length) { if (end > MAX_TIFF_HEADER) throw new Error("TIFF header too large"); head = await range(fetchFn, url, 0, Math.max(end, head.length * 2)); } };
  const SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8, 16: 8 };
  const levels = [];
  let off = dv().getUint32(4, le);
  while (off && levels.length < 16) {
    await need(off + 2); const n = dv().getUint16(off, le); await need(off + 2 + n * 12 + 4);
    const tags = {};
    for (let i = 0; i < n; i++) {
      const p = off + 2 + i * 12, tag = dv().getUint16(p, le), typ = dv().getUint16(p + 2, le), cnt = dv().getUint32(p + 4, le), sz = (SZ[typ] || 1) * cnt;
      let at = p + 8; if (sz > 4) { at = dv().getUint32(p + 8, le); await need(at + sz); }
      const rd = (k) => (typ === 3 ? dv().getUint16(at + 2 * k, le) : typ === 4 ? dv().getUint32(at + 4 * k, le) : typ === 2 || typ === 1 ? head[at + k] : typ === 12 ? dv().getFloat64(at + 8 * k, le) : dv().getUint32(at + 4 * k, le));
      tags[tag] = typ === 2 ? String.fromCharCode(...Array.from({ length: cnt }, (_, k) => rd(k))).replace(/\0+$/, "") : cnt === 1 ? rd(0) : Array.from({ length: cnt }, (_, k) => rd(k));
    }
    const arr = (x) => (Array.isArray(x) ? x : [x]);
    levels.push({ w: tags[256], h: tags[257], tw: tags[322], th: tags[323], comp: tags[259] || 1, pred: tags[317] || 1, bps: tags[258], fmt: tags[339] || 1,
      offs: arr(tags[324]), cnts: arr(tags[325]), nodata: tags[42113] != null ? +tags[42113] : null });
    off = dv().getUint32(off + 2 + n * 12, le);
  }
  if (!levels.length || !levels[0].tw) throw new Error("not a tiled TIFF");
  for (const l of levels) if (l.bps !== 32 || l.fmt !== 3 || !(l.comp === 8 || l.comp === 32946 || l.comp === 1)) throw new Error("only float32, deflate or uncompressed images are read");
  return { url, le, levels };
}

async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** one tile to Float32Array (tw*th), undoing the floating-point predictor (TIFF Technical Note 3: byte planes, most significant first) */
async function tile(fetchFn, info, L, k) {
  const o = L.offs[k], c = L.cnts[k];
  if (!c) return null; // sparse: no data in this tile
  let b = await range(fetchFn, info.url, o, o + c);
  if (L.comp !== 1) b = await inflate(b);
  const n = L.tw * L.th, out = new Float32Array(n), dv = new DataView(out.buffer);
  if (L.pred === 3) {
    const rowB = L.tw * 4;
    for (let y = 0; y < L.th; y++) {
      const r0 = y * rowB;
      for (let i = 1; i < rowB; i++) b[r0 + i] = (b[r0 + i] + b[r0 + i - 1]) & 255;
      for (let x = 0; x < L.tw; x++) {
        // planes are most significant byte first: rebuild a big-endian float
        const q = y * L.tw + x;
        dv.setUint8(q * 4, b[r0 + x]); dv.setUint8(q * 4 + 1, b[r0 + L.tw + x]); dv.setUint8(q * 4 + 2, b[r0 + 2 * L.tw + x]); dv.setUint8(q * 4 + 3, b[r0 + 3 * L.tw + x]);
        out[q] = dv.getFloat32(q * 4, false);
      }
    }
  } else {
    const src = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let q = 0; q < n; q++) out[q] = src.getFloat32(q * 4, info.le);
  }
  return out;
}

/**
 * Reads the pixels of scene polarisation `pol` ("vh"|"vv") covering bbox [minLon, minLat, maxLon, maxLat] at overview `level`
 * (0 = 10 m, 1 = 20 m, 2 = 40 m). Returns { data: Float32Array (NaN = no data), w, h, x0, y0 (UTM of the top-left corner), px (metres),
 * epsg, level, toLatLon(col,row), toPixel(lat,lon) }. maxPx caps the window (default 16 M pixels) so a browser stays responsive.
 */
export async function readBox(fetchFn, scene, pol, bbox, level = 1, maxPx = 16e6) {
  const tok = await sas(fetchFn), url = scene.href[pol] + (scene.href[pol].includes("?") ? "&" : "?") + tok;
  const info = await tiffInfo(fetchFn, url), L = info.levels[Math.min(level, info.levels.length - 1)];
  const T = scene.transform, f = info.levels[0].w / L.w, px = T[0] * f, X0 = T[2], Y0 = T[5];
  const cs = [[bbox[1], bbox[0]], [bbox[1], bbox[2]], [bbox[3], bbox[0]], [bbox[3], bbox[2]]].map(([la, lo]) => toUtm(scene.epsg, la, lo));
  const ex = cs.map((c) => c[0]), ny = cs.map((c) => c[1]);
  const c0 = Math.max(0, Math.floor((Math.min(...ex) - X0) / px)), c1 = Math.min(L.w, Math.ceil((Math.max(...ex) - X0) / px));
  const r0 = Math.max(0, Math.floor((Y0 - Math.max(...ny)) / px)), r1 = Math.min(L.h, Math.ceil((Y0 - Math.min(...ny)) / px));
  const w = c1 - c0, h = r1 - r0;
  if (w <= 0 || h <= 0) throw new Error("the box is outside this scene");
  if (w * h > maxPx) throw new Error("box too large at this level (" + w + " x " + h + " px): pick a smaller box or a coarser level");
  const data = new Float32Array(w * h).fill(NaN), tx0 = Math.floor(c0 / L.tw), tx1 = Math.floor((c1 - 1) / L.tw), ty0 = Math.floor(r0 / L.th), ty1 = Math.floor((r1 - 1) / L.th), across = Math.ceil(L.w / L.tw);
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push([tx, ty]);
  const work = async () => {
    for (let j; (j = jobs.shift());) {
      const [tx, ty] = j, t = await tile(fetchFn, info, L, ty * across + tx);
      if (!t) continue;
      for (let y = Math.max(r0, ty * L.th); y < Math.min(r1, (ty + 1) * L.th); y++) for (let x = Math.max(c0, tx * L.tw); x < Math.min(c1, (tx + 1) * L.tw); x++) {
        const v = t[(y - ty * L.th) * L.tw + (x - tx * L.tw)];
        data[(y - r0) * w + (x - c0)] = v === L.nodata || !(v > 0) ? NaN : v;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  const x0 = X0 + c0 * px, y0 = Y0 - r0 * px;
  return { data, w, h, x0, y0, px, epsg: scene.epsg, level, pol,
    toLatLon: (c, r) => fromUtm(scene.epsg, x0 + (c + 0.5) * px, y0 - (r + 0.5) * px),
    toPixel: (la, lo) => { const u = toUtm(scene.epsg, la, lo); return [(u[0] - x0) / px - 0.5, (y0 - u[1]) / px - 0.5]; } };
}

/**
 * Azimuth time of image lines for the GRD scene behind `scene` (aircraft matching needs the exact time a row was imaged):
 * reads the GRD item's product annotation and returns its geolocation grid as [{ line, pixel, time (ms), lat, lon }].
 * A pixel's time is then interpolated between the grid points around it (lines are evenly spaced in time).
 */
export async function rowTimes(fetchFn, scene, pol = "vh") {
  const j = await getJson(fetchFn, S1.stac + "/collections/sentinel-1-grd/items/" + encodeURIComponent(scene.grd));
  const a = j.assets && j.assets["schema-product-" + pol];
  if (!a) throw new Error("no annotation for " + pol);
  const r = await fetchFn(a.href + "?" + (await sas(fetchFn, S1.tokenGrd)));
  if (!r.ok) throw new Error("HTTP " + r.status + " reading the annotation");
  const x = await r.text(), out = [];
  for (const m of x.matchAll(/<geolocationGridPoint>([\s\S]*?)<\/geolocationGridPoint>/g)) {
    const g = (k) => (m[1].match(new RegExp("<" + k + ">([^<]*)</" + k + ">")) || [])[1];
    out.push({ line: +g("line"), pixel: +g("pixel"), time: Date.parse(g("azimuthTime") + "Z"), lat: +g("latitude"), lon: +g("longitude") });
  }
  return out;
}
