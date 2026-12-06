/* Build an INDICATIVE risk raster for the Raoued delegation from open data and write web-map tiles.
   Usage: node tools/build_risk_raster.js [cacheDir]   (run tools/fetch_open_data.js first)
   Output: data/tiles/{flood,heat,multi}/{z}/{x}/{y}.png  (z 10–16) + data/tiles/meta.json

   Method (documented so it can be cited — it is a proxy, NOT the thesis AHP result):
   - Flood susceptibility = 0.50·low elevation (Copernicus DEM GLO-90, rank) + 0.30·proximity to water/wetland
     (OSM natural=water|wetland: Sebkha Ariana, Chott) + 0.20·built-up density (imperviousness proxy, OSM buildings).
   - Heat (UHI) intensity = 0.70·built-up density (OSM buildings, ~300 m kernel) + 0.30·lack of vegetation
     (OSM farmland/orchard/meadow/grass/forest/park).
   - Multi-risk = 0.55·flood + 0.45·heat (same weights as the IMR).
   Every factor is converted to a percentile rank inside the delegation, then the result is ranked again:
   the colour therefore shows RELATIVE susceptibility in 5 quantile classes (1 = lowest 20 %, 5 = highest 20 %). */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const cacheArg = process.argv.slice(2).find((a) => !a.startsWith("--"));
const cache = path.resolve(cacheArg || path.join(__dirname, "cache"));
const OUT = path.join(__dirname, "..", "data", "tiles");
const read = (f) => JSON.parse(fs.readFileSync(path.join(cache, f), "utf8"));

const BB = { s: 36.874, n: 36.984, w: 10.113, e: 10.240 };
const D = 0.0008; // analysis cell ≈ 70–90 m
const NX = Math.ceil((BB.e - BB.w) / D) + 1, NY = Math.ceil((BB.n - BB.s) / D) + 1;
const idx = (i, j) => j * NX + i;
const cellLL = (i, j) => [BB.s + j * D, BB.w + i * D];

/* ---------- geometry helpers ---------- */
function inRing(lat, lon, ring) { // ring: [[lat,lon],...]
  let c = false;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [ya, xa] = ring[a], [yb, xb] = ring[b];
    if ((ya > lat) !== (yb > lat) && lon < (xb - xa) * (lat - ya) / (yb - ya) + xa) c = !c;
  }
  return c;
}
const gjRings = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map((poly) => poly.map((r) => r.map((p) => [p[1], p[0]])));
function inGeo(lat, lon, polys) {
  return polys.some((poly) => inRing(lat, lon, poly[0]) && !poly.slice(1).some((h) => inRing(lat, lon, h)));
}
function rasterize(rings) { // binary grid of cells whose centre is inside any ring
  const g = new Uint8Array(NX * NY);
  rings.forEach((ring) => {
    let s = 90, n = -90, w = 180, e = -180;
    ring.forEach(([la, lo]) => { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); });
    const i0 = Math.max(0, Math.floor((w - BB.w) / D)), i1 = Math.min(NX - 1, Math.ceil((e - BB.w) / D));
    const j0 = Math.max(0, Math.floor((s - BB.s) / D)), j1 = Math.min(NY - 1, Math.ceil((n - BB.s) / D));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const [la, lo] = cellLL(i, j); if (inRing(la, lo, ring)) g[idx(i, j)] = 1; }
  });
  return g;
}
function blur(src, r) { // separable box blur ×2 ≈ gaussian
  let a = Float32Array.from(src), b = new Float32Array(a.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const x = i + k; if (x >= 0 && x < NX) { s += a[idx(x, j)]; n++; } } b[idx(i, j)] = s / n; }
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const y = j + k; if (y >= 0 && y < NY) { s += b[idx(i, y)]; n++; } } a[idx(i, j)] = s / n; }
  }
  return a;
}
function distance(bin) { // chamfer distance (cells) to nearest 1
  const INF = 1e9, d = new Float32Array(NX * NY).map((_, k) => (bin[k] ? 0 : INF));
  const r2 = Math.SQRT2;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    let v = d[idx(i, j)];
    if (i > 0) v = Math.min(v, d[idx(i - 1, j)] + 1);
    if (j > 0) { v = Math.min(v, d[idx(i, j - 1)] + 1); if (i > 0) v = Math.min(v, d[idx(i - 1, j - 1)] + r2); if (i < NX - 1) v = Math.min(v, d[idx(i + 1, j - 1)] + r2); }
    d[idx(i, j)] = v;
  }
  for (let j = NY - 1; j >= 0; j--) for (let i = NX - 1; i >= 0; i--) {
    let v = d[idx(i, j)];
    if (i < NX - 1) v = Math.min(v, d[idx(i + 1, j)] + 1);
    if (j < NY - 1) { v = Math.min(v, d[idx(i, j + 1)] + 1); if (i < NX - 1) v = Math.min(v, d[idx(i + 1, j + 1)] + r2); if (i > 0) v = Math.min(v, d[idx(i - 1, j + 1)] + r2); }
    d[idx(i, j)] = v;
  }
  return d;
}
function rank(grid, mask) { // percentile rank (0..1) inside mask
  const vals = []; for (let k = 0; k < grid.length; k++) if (mask[k]) vals.push(grid[k]);
  vals.sort((a, b) => a - b);
  const out = new Float32Array(grid.length);
  for (let k = 0; k < grid.length; k++) {
    if (!mask[k]) continue;
    let lo = 0, hi = vals.length; const v = grid[k];
    while (lo < hi) { const m = (lo + hi) >> 1; if (vals[m] < v) lo = m + 1; else hi = m; }
    let hi2 = lo; while (hi2 < vals.length && vals[hi2] === v) hi2++;
    out[k] = ((lo + hi2) / 2) / vals.length;
  }
  return out;
}

/* ---------- inputs ---------- */
const deleg = gjRings(read("delegation.json"));
const mask = new Uint8Array(NX * NY);
for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const [la, lo] = cellLL(i, j); if (inGeo(la, lo, deleg)) mask[idx(i, j)] = 1; }

const E = read("elevation.json");
const elevAt = (la, lo) => { // bilinear on the DEM sample grid
  const fy = (la - E.lats[0]) / (E.lats[1] - E.lats[0]), fx = (lo - E.lons[0]) / (E.lons[1] - E.lons[0]);
  const y0 = Math.max(0, Math.min(E.lats.length - 2, Math.floor(fy))), x0 = Math.max(0, Math.min(E.lons.length - 2, Math.floor(fx)));
  const ty = Math.min(1, Math.max(0, fy - y0)), tx = Math.min(1, Math.max(0, fx - x0));
  const g = (y, x) => E.elev[y * E.lons.length + x];
  return (g(y0, x0) * (1 - tx) + g(y0, x0 + 1) * tx) * (1 - ty) + (g(y0 + 1, x0) * (1 - tx) + g(y0 + 1, x0 + 1) * tx) * ty;
};
const elev = new Float32Array(NX * NY);
for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) elev[idx(i, j)] = elevAt(...cellLL(i, j));

const bld = new Float32Array(NX * NY);
read("buildings.json").forEach(([la, lo]) => { const i = Math.round((lo - BB.w) / D), j = Math.round((la - BB.s) / D); if (i >= 0 && i < NX && j >= 0 && j < NY) bld[idx(i, j)]++; });
const density = blur(bld, 2);
const LCV = read("landcover.json");
const water = rasterize(LCV.filter((p) => p.kind === "water").map((p) => p.ring));
const green = blur(rasterize(LCV.filter((p) => p.kind === "green").map((p) => p.ring)), 2);
const wdist = distance(water);

/* ---------- model ---------- */
const lowElev = rank(elev.map((v) => -v), mask);
const nearWater = rank(wdist.map((v) => -v), mask);
const built = rank(density, mask);
const noVeg = rank(green.map((v) => -v), mask);
const floodRaw = new Float32Array(NX * NY), heatRaw = new Float32Array(NX * NY);
for (let k = 0; k < NX * NY; k++) {
  if (!mask[k]) continue;
  floodRaw[k] = 0.5 * lowElev[k] + 0.3 * nearWater[k] + 0.2 * built[k];
  heatRaw[k] = 0.7 * built[k] + 0.3 * noVeg[k];
}
const flood = rank(blur(floodRaw, 1), mask), heat = rank(blur(heatRaw, 1), mask);
const multi = rank(flood.map((v, k) => 0.55 * v + 0.45 * heat[k]), mask);

/* ---------- per-zone summary (for comparison with the thesis classes) ---------- */
const zones = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "zones.geojson"), "utf8"));
const summary = zones.features.map((f) => {
  const polys = gjRings(f.geometry); let n = 0, fs_ = 0, hs = 0;
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const k = idx(i, j); if (!mask[k]) continue; const [la, lo] = cellLL(i, j); if (inGeo(la, lo, polys)) { n++; fs_ += flood[k]; hs += heat[k]; } }
  const cls = (v) => Math.min(5, 1 + Math.floor(v * 5));
  return { zone: f.properties.nom_zone, cells: n, flood_raster_class: n ? cls(fs_ / n) : null, heat_raster_class: n ? cls(hs / n) : null, flood_thesis: f.properties.risque_inondation, heat_thesis: f.properties.risque_icu };
});
console.table(summary);

/* ---------- per-zone exposure indicators (OpenStreetMap) ----------
   Requires tools/cache/indicators.json (node tools/fetch_indicators.js).
   - risque_inondation / risque_icu: class of the zone's mean percentile (above); Sebkha (open water/wetland,
     outside the delegation mask) is set by rule: flood 5 (accumulation zone), heat 1 (cooling water body).
   - routes_exposees_km: length of OSM roads inside the zone that cross flood-susceptibility classes 4–5
     (all roads in Sebkha).
   - enjeux_sensibles: OSM schools, kindergartens, colleges, universities, hospitals, clinics, doctors,
     nursing homes and social facilities inside the zone.
   - residentiel_pct: share of the zone's cells that are residential land use (OSM) or contain buildings (OSM).
   With --write-zones, these values are written into data/zones.geojson and meta.status becomes "open-data". */
const indPath = path.join(cache, "indicators.json");
if (fs.existsSync(indPath)) {
  const IND = read("indicators.json");
  const floodClass = (k) => Math.min(5, 1 + Math.floor(flood[k] * 5));
  const cellOf = (la, lo) => {
    const i = Math.round((lo - BB.w) / D), j = Math.round((la - BB.s) / D);
    return i >= 0 && i < NX && j >= 0 && j < NY ? idx(i, j) : -1;
  };
  const km = (a, b) => {
    const R = 6371, rad = Math.PI / 180;
    const dLa = (b[0] - a[0]) * rad, dLo = (b[1] - a[1]) * rad;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const resGrid = rasterize(IND.residential);
  const segments = [];
  IND.roads.forEach((line) => {
    for (let s = 1; s < line.length; s++) {
      const a = line[s - 1], b = line[s];
      segments.push({ mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], len: km(a, b) });
    }
  });
  const indicators = zones.features.map((f) => {
    const id = f.properties.code_zone;
    const polys = gjRings(f.geometry);
    const flat = polys.flat(2);
    const box = flat.reduce((m, [la, lo]) => ({ s: Math.min(m.s, la), n: Math.max(m.n, la), w: Math.min(m.w, lo), e: Math.max(m.e, lo) }), { s: 90, n: -90, w: 180, e: -180 });
    const inZone = (la, lo) => la >= box.s && la <= box.n && lo >= box.w && lo <= box.e && inGeo(la, lo, polys);
    let exposed = 0;
    segments.forEach(({ mid, len }) => {
      if (!inZone(mid[0], mid[1])) return;
      const k = cellOf(mid[0], mid[1]);
      if (id === "seb" || (k >= 0 && mask[k] && floodClass(k) >= 4)) exposed += len;
    });
    const sites = IND.sites.filter((p) => inZone(p.lat, p.lon)).length;
    let cells = 0, res = 0;
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const [la, lo] = cellLL(i, j);
      if (!inZone(la, lo)) continue;
      cells++;
      if (resGrid[idx(i, j)] || bld[idx(i, j)] > 0) res++;
    }
    const s = summary.find((x) => x.zone === f.properties.nom_zone) || {};
    return {
      id,
      zone: f.properties.nom_zone,
      flood: id === "seb" ? 5 : s.flood_raster_class,
      heat: id === "seb" ? 1 : s.heat_raster_class,
      roads_km: Math.round(exposed * 10) / 10,
      sites,
      residential_pct: id === "seb" ? 0 : (cells ? Math.round(100 * res / cells) : 0)
    };
  });
  console.table(indicators);
  if (process.argv.includes("--write-zones")) {
    const file = path.join(__dirname, "..", "data", "zones.geojson");
    const fc = JSON.parse(fs.readFileSync(file, "utf8"));
    fc.features.forEach((f) => {
      const v = indicators.find((x) => x.id === f.properties.code_zone);
      if (!v || v.flood == null || v.heat == null) return;
      Object.assign(f.properties, {
        risque_inondation: v.flood,
        risque_icu: v.heat,
        routes_exposees_km: v.roads_km,
        enjeux_sensibles: v.sites,
        residentiel_pct: v.residential_pct
      });
    });
    fc.meta = Object.assign({}, fc.meta, {
      status: "open-data",
      note: "Classes de risque et indicateurs calculés à partir de données ouvertes (" + new Date().toISOString().slice(0, 10) + ") avec tools/build_risk_raster.js : indicatifs, non validés sur le terrain. Remplacez-les par des résultats SIG validés puis passez meta.status à final.",
      method: "Inondation = 0,50·altitude basse (Copernicus DEM GLO-90) + 0,30·proximité eau/zones humides (OSM) + 0,20·densité bâtie (OSM) ; ICU = 0,70·densité bâtie + 0,30·absence de végétation (OSM) ; classes = quintiles dans la délégation, moyenne par zone. Sebkha (plan d’eau) : inondation 5, ICU 1 par règle. Routes exposées = routes OSM en classes d’inondation 4–5 ; enjeux sensibles = écoles, crèches, établissements de santé et sociaux OSM ; part résidentielle = cellules ~80 m en usage résidentiel ou bâties (OSM).",
      data_sources: "© contributeurs OpenStreetMap (ODbL) ; Copernicus DEM GLO-90 via Open-Meteo Elevation API."
    });
    fs.writeFileSync(file, JSON.stringify(fc, null, 2) + "\n");
    console.log("zones.geojson updated (meta.status = open-data)");
  }
}

/* ---------- PNG tiles ---------- */
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
const RAMP = [[16, 185, 129], [132, 204, 22], [250, 204, 21], [249, 115, 22], [239, 68, 68]];
function color(v) { // v in 0..1 → smooth ramp through the 5 class colours
  const x = Math.max(0, Math.min(0.9999, v)) * 4, a = Math.floor(x), t = x - a, c0 = RAMP[a], c1 = RAMP[Math.min(4, a + 1)];
  return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
}
function sample(grid, la, lo) { // bilinear, returns null outside mask
  const fx = (lo - BB.w) / D, fy = (la - BB.s) / D, i = Math.floor(fx), j = Math.floor(fy);
  if (i < 0 || j < 0 || i >= NX - 1 || j >= NY - 1) return null;
  const tx = fx - i, ty = fy - j; let s = 0, wsum = 0;
  [[i, j, (1 - tx) * (1 - ty)], [i + 1, j, tx * (1 - ty)], [i, j + 1, (1 - tx) * ty], [i + 1, j + 1, tx * ty]].forEach(([a, b, w]) => { const k = idx(a, b); if (mask[k]) { s += grid[k] * w; wsum += w; } });
  return wsum > 0.35 ? s / wsum : null;
}
const lon2x = (lo, z) => (lo + 180) / 360 * 2 ** z;
const lat2y = (la, z) => (1 - Math.log(Math.tan(la * Math.PI / 180) + 1 / Math.cos(la * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
const x2lon = (x, z) => x / 2 ** z * 360 - 180;
const y2lat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const LAYERS = { flood, heat, multi };
let files = 0, bytes = 0;
fs.rmSync(OUT, { recursive: true, force: true });
for (const [name, grid] of Object.entries(LAYERS)) {
  for (let z = 10; z <= 16; z++) {
    const x0 = Math.floor(lon2x(BB.w, z)), x1 = Math.floor(lon2x(BB.e, z)), y0 = Math.floor(lat2y(BB.n, z)), y1 = Math.floor(lat2y(BB.s, z));
    for (let tx = x0; tx <= x1; tx++) for (let ty = y0; ty <= y1; ty++) {
      const buf = Buffer.alloc(256 * 256 * 4);
      for (let py = 0; py < 256; py++) {
        const la = y2lat(ty + (py + 0.5) / 256, z);
        for (let px = 0; px < 256; px++) {
          const v = sample(grid, la, x2lon(tx + (px + 0.5) / 256, z));
          if (v == null) continue;
          const c = color(v), o = (py * 256 + px) * 4;
          buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; buf[o + 3] = 235;
        }
      }
      const dir = path.join(OUT, name, String(z), String(tx));
      fs.mkdirSync(dir, { recursive: true });
      const data = png(256, 256, buf);
      fs.writeFileSync(path.join(dir, ty + ".png"), data);
      files++; bytes += data.length;
    }
  }
  console.log("layer", name, "done");
}
fs.writeFileSync(path.join(OUT, "meta.json"), JSON.stringify({
  generated: new Date().toISOString(), bounds: BB, minZoom: 10, maxNativeZoom: 16,
  status: "indicatif",
  method: "Proxy open data (pas le résultat AHP du mémoire) : inondation = 0,50·altitude basse (Copernicus DEM GLO-90) + 0,30·proximité eau/zones humides (OSM) + 0,20·densité bâtie (OSM) ; ICU = 0,70·densité bâtie + 0,30·absence de végétation (OSM) ; multi = 0,55·inondation + 0,45·ICU. Rangs percentiles dans la délégation → 5 classes quantiles.",
  sources: ["Copernicus DEM GLO-90 via Open-Meteo Elevation API", "© contributeurs OpenStreetMap (ODbL) via Overpass/Nominatim"],
  zones: summary
}, null, 1));
console.log("tiles:", files, "size:", (bytes / 1024 / 1024).toFixed(2), "MB");
