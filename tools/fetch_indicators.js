/* Fetch the OpenStreetMap layers used for the per-zone exposure indicators.
   Usage: node tools/fetch_indicators.js [outdir]   (default tools/cache)
   Output: indicators.json = { roads: [[[lat,lon],...],...], sites: [{kind,name,lat,lon}], residential: [[[lat,lon],...],...] }
   Source: © OpenStreetMap contributors (ODbL), via the Overpass API. */
const fs = require("fs");
const path = require("path");
const out = path.resolve(process.argv[2] || path.join(__dirname, "cache"));
fs.mkdirSync(out, { recursive: true });
const BB = { s: 36.874, n: 36.984, w: 10.113, e: 10.240 };
const bbox = `${BB.s},${BB.w},${BB.n},${BB.e}`;
const ROADS = "motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link";
const SITES = "school|kindergarten|college|university|hospital|clinic|doctors|nursing_home|social_facility";
const QUERIES = {
  roads: `[out:json][timeout:240];way["highway"~"^(${ROADS})$"](${bbox});out geom qt;`,
  residential: `[out:json][timeout:240];way["landuse"="residential"](${bbox});out geom qt;`,
  sites: `[out:json][timeout:240];nwr["amenity"~"^(${SITES})$"](${bbox});out center qt;`
};
const ENDPOINTS = ["https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function overpass(name, query) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch(ENDPOINTS[(attempt - 1) % ENDPOINTS.length], {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Climatrix-thesis/1.0 (educational)" },
        body: "data=" + encodeURIComponent(query),
        signal: AbortSignal.timeout(300000)
      });
      const type = r.headers.get("content-type") || "";
      if (!r.ok || !type.includes("json")) throw new Error("HTTP " + r.status + " " + type);
      const json = await r.json();
      console.log(name + ":", (json.elements || []).length, "elements");
      return json.elements || [];
    } catch (e) {
      console.warn(name, "attempt", attempt, "failed:", e.message);
      await sleep(20000 * attempt);
    }
  }
  throw new Error("Overpass failed for " + name);
}

async function main() {
  const roads = (await overpass("roads", QUERIES.roads))
    .filter((el) => el.type === "way" && Array.isArray(el.geometry))
    .map((el) => el.geometry.map((p) => [+p.lat.toFixed(6), +p.lon.toFixed(6)]));
  const residential = (await overpass("residential", QUERIES.residential))
    .filter((el) => el.type === "way" && Array.isArray(el.geometry) && el.geometry.length >= 4)
    .map((el) => el.geometry.map((p) => [+p.lat.toFixed(6), +p.lon.toFixed(6)]));
  const sites = (await overpass("sites", QUERIES.sites)).map((el) => {
    const c = el.type === "node" ? el : el.center;
    const tags = el.tags || {};
    return c && Number.isFinite(c.lat) ? { kind: tags.amenity, name: tags.name || "", lat: +c.lat.toFixed(6), lon: +c.lon.toFixed(6) } : null;
  }).filter(Boolean);
  fs.writeFileSync(path.join(out, "indicators.json"), JSON.stringify({ fetched: new Date().toISOString(), roads, sites, residential }));
  console.log("roads:", roads.length, "sites:", sites.length, "residential areas:", residential.length);
}
main().catch((e) => { console.error(e); process.exit(1); });
