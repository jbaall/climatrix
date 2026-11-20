/* Fetch the raw open data used to build the indicative risk raster.
   Usage: node tools/fetch_open_data.js <outdir>
   - elevation grid (Copernicus DEM GLO-90 via Open-Meteo Elevation API)
   - building footprints centroids + water/wetland areas (OpenStreetMap via Overpass)
   - delegation boundary (OpenStreetMap via Nominatim) */
const fs = require("fs");
const path = require("path");
const out = path.resolve(process.argv[2] || "tools/cache");
fs.mkdirSync(out, { recursive: true });
const UA = { "User-Agent": "Raoued-ClimRisk-thesis/1.0 (educational)" };
const BB = { s: 36.874, n: 36.984, w: 10.113, e: 10.240 };
const STEP = 0.004; // ~400 m (Open-Meteo counts every coordinate as one API call)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function elevation() {
  const lats = [], lons = [];
  for (let la = BB.s; la <= BB.n + 1e-9; la += STEP) lats.push(+la.toFixed(5));
  for (let lo = BB.w; lo <= BB.e + 1e-9; lo += STEP) lons.push(+lo.toFixed(5));
  const pts = [];
  lats.forEach((la) => lons.forEach((lo) => pts.push([la, lo])));
  const elev = [];
  for (let i = 0; i < pts.length; i += 100) {
    const b = pts.slice(i, i + 100);
    const url = "https://api.open-meteo.com/v1/elevation?latitude=" + b.map((p) => p[0]).join(",") + "&longitude=" + b.map((p) => p[1]).join(",");
    for (let k = 0; k < 5; k++) {
      let r = null;
      try { r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) }); } catch (e) { r = null; }
      if (r && r.ok) { elev.push(...(await r.json()).elevation); break; }
      if (k === 4) throw new Error("elevation " + (r ? r.status : "network"));
      await sleep(r && r.status === 429 ? 65000 : 1500 * (k + 1));
    }
    process.stdout.write(".");
    await sleep(11000);
  }
  fs.writeFileSync(path.join(out, "elevation.json"), JSON.stringify({ lats, lons, elev }));
  console.log("\nelevation points:", elev.length);
}
async function overpass() {
  const bbox = `${BB.s},${BB.w},${BB.n},${BB.e}`;
  const q = `[out:json][timeout:120];(way["building"](${bbox}););out center qt;`;
  const r = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: Object.assign({ "Content-Type": "application/x-www-form-urlencoded" }, UA), body: "data=" + encodeURIComponent(q) });
  if (!r.ok) throw new Error("overpass buildings " + r.status);
  const j = await r.json();
  const pts = j.elements.filter((e) => e.center).map((e) => [+e.center.lat.toFixed(5), +e.center.lon.toFixed(5)]);
  fs.writeFileSync(path.join(out, "buildings.json"), JSON.stringify(pts));
  console.log("buildings:", pts.length);
  const q2 = `[out:json][timeout:120];(way["natural"~"water|wetland"](${bbox});relation["natural"~"water|wetland"](${bbox});way["landuse"~"farmland|orchard|meadow|grass|forest"](${bbox});way["leisure"="park"](${bbox}););out geom qt;`;
  const r2 = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: Object.assign({ "Content-Type": "application/x-www-form-urlencoded" }, UA), body: "data=" + encodeURIComponent(q2) });
  if (!r2.ok) throw new Error("overpass landcover " + r2.status);
  const j2 = await r2.json();
  const polys = [];
  j2.elements.forEach((e) => {
    const t = e.tags || {};
    const kind = /water|wetland/.test(t.natural || "") ? "water" : "green";
    const rings = e.type === "way" ? [e.geometry] : (e.members || []).filter((m) => m.role === "outer" && m.geometry).map((m) => m.geometry);
    rings.forEach((g) => { if (g && g.length > 3) polys.push({ kind, ring: g.map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5)]) }); });
  });
  fs.writeFileSync(path.join(out, "landcover.json"), JSON.stringify(polys));
  console.log("landcover polygons:", polys.length);
}
async function boundary() {
  const r = await fetch("https://nominatim.openstreetmap.org/lookup?osm_ids=R7152800&format=json&polygon_geojson=1", { headers: UA });
  const j = await r.json();
  fs.writeFileSync(path.join(out, "delegation.json"), JSON.stringify(j[0].geojson));
  console.log("delegation boundary:", j[0].geojson.type);
}
(async () => { await boundary(); await elevation(); await overpass(); })().catch((e) => { console.error(e); process.exit(1); });
