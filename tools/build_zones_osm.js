/* Rebuild data/zones.geojson with administrative (imada) boundaries from OpenStreetMap.
   Usage: node tools/build_zones_osm.js [nominatim_lookup.json]
   Without a lookup file, refresh the reference-map geometry and labels while retaining current OSM boundaries.
   The lookup file comes from:
   https://nominatim.openstreetmap.org/lookup?osm_ids=R7114550,R7114551,R7114552,R7114553,R7114555,R7114556&format=json&polygon_geojson=1&namedetails=1
   Mock risk classes and indicators are kept from the existing file; they do not come from OSM. */
const fs = require("fs");
const path = require("path");
const src = process.argv[2] ? JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), "utf8")) : null;
const file = path.join(__dirname, "..", "data", "zones.geojson");
const fc = JSON.parse(fs.readFileSync(file, "utf8"));

// project zone code -> OSM relation id (imada)
const MAP = {
  enk: 7114553, // Enkhilet (النخيلات)
  jaa: 7114556, // Jaafar (جعفر)
  pla: 7114555, // Raoued (رواد) — coastal imada
  sid: 7114551, // Sidi Amor Bou Khtioua (سيدي عمر بو خطيوة)
  hes: 7114552, // El Medina El Fadhla (المدينة الفاضلة)
  bor: 7114550  // Borj El Touil (برج الطويل)
};
const DISPLAY_NAMES = {
  enk: "Enkhilet",
  jaa: "Jaafar",
  pla: "Raoued",
  sid: "Sidi Amor Bou Khtioua",
  hes: "El Medina El Fadhla",
  bor: "Borj El Touil",
  seb: "Sebkha"
};
const LABEL_POINTS = {
  enk: [10.1949906, 36.8906391],
  jaa: [10.1875448, 36.9070094],
  pla: [10.1993680, 36.9551389],
  sid: [10.1583838, 36.9615002],
  hes: [10.1631689, 36.8983613],
  bor: [10.1428485, 36.9270299],
  seb: [10.2301812, 36.9286423]
};
// Eastern and southern perimeter traced from the supplied reference map.
const SEBKHA_OUTER_LINE = [
  [10.2403307, 36.9504062],
  [10.2515101, 36.9429722],
  [10.2498364, 36.9398595],
  [10.2521968, 36.9376985],
  [10.2545786, 36.9295857],
  [10.2588058, 36.9264724],
  [10.2603292, 36.9237621],
  [10.2618527, 36.9241738],
  [10.2654147, 36.9202455],
  [10.2693200, 36.9174063],
  [10.2723670, 36.9121308],
  [10.2774525, 36.9067177],
  [10.2754140, 36.9054995],
  [10.2754140, 36.9046930],
  [10.2781177, 36.9032002],
  [10.2794695, 36.9041525],
  [10.2835464, 36.9032002],
  [10.2843833, 36.9014415],
  [10.2828598, 36.9000945],
  [10.2828598, 36.8986016],
  [10.2843833, 36.8976578],
  [10.2828813, 36.8940026],
  [10.2727103, 36.8890001],
  [10.2647495, 36.8873783],
  [10.2598357, 36.8877816],
  [10.2547717, 36.8868377],
  [10.2459526, 36.8880562],
  [10.2117491, 36.9055166],
  [10.2070069, 36.9049761],
  [10.2070069, 36.9060571],
  [10.2032733, 36.9084935],
  [10.2041316, 36.9099776],
  [10.2012563, 36.9105180],
  [10.1997328, 36.9121479],
  [10.1978660, 36.9120107],
  [10.1965141, 36.9140352],
  [10.1927805, 36.9118734]
];
const SEBKHA_JUNCTION = [10.1781061, 36.9394521];
const byId = new Map((src || []).map((r) => [Number(r.osm_id), r]));

function coordinateDistance(a, b) {
  const radians = (a[1] + b[1]) * Math.PI / 360;
  return Math.hypot((a[0] - b[0]) * Math.cos(radians), a[1] - b[1]);
}
function boundaryArc(feature, start, end) {
  const polygons = feature.geometry.type === "Polygon"
    ? [feature.geometry.coordinates]
    : feature.geometry.coordinates;
  const rings = polygons.map((polygon) => polygon[0]).filter((ring) => ring && ring.length > 1);
  const candidates = rings.map((ring) => {
    const points = ring.slice(0, -1);
    const nearest = (target) => points.reduce((best, point, index) =>
      coordinateDistance(point, target) < coordinateDistance(points[best], target) ? index : best, 0);
    const from = nearest(start), to = nearest(end);
    const walk = (step) => {
      const path = [points[from]];
      for (let index = from; index !== to;) {
        index = (index + step + points.length) % points.length;
        path.push(points[index]);
      }
      return path;
    };
    const length = (points) => points.slice(1).reduce((sum, point, index) =>
      sum + coordinateDistance(points[index], point), 0);
    const forward = walk(1), backward = walk(-1);
    return {
      endpointDistance: coordinateDistance(points[from], start) + coordinateDistance(points[to], end),
      path: length(forward) <= length(backward) ? forward : backward
    };
  });
  if (!candidates.length) throw new Error("Missing boundary ring for " + feature.properties.nom_zone);
  candidates.sort((a, b) => a.endpointDistance - b.endpointDistance);
  return candidates[0].path;
}

fc.features.forEach((f) => {
  const code = f.properties.code_zone;
  if (src && code !== "seb") {
    const r = byId.get(MAP[code]);
    if (!r) { console.warn("missing OSM sector for", code); return; }
    f.geometry = { type: r.geojson.type, coordinates: r.geojson.coordinates };
    f.properties.osm_relation = Number(r.osm_id);
    f.properties.osm_nom = (r.namedetails && (r.namedetails["name:fr"] || r.namedetails["name:en"])) || "";
    f.properties.osm_nom_ar = (r.namedetails && r.namedetails.name) || "";
    console.log(code, "<-", DISPLAY_NAMES[code], f.geometry.type);
  }
  if (DISPLAY_NAMES[code]) f.properties.nom_zone = DISPLAY_NAMES[code];
  if (LABEL_POINTS[code]) {
    f.properties.lon = LABEL_POINTS[code][0];
    f.properties.lat = LABEL_POINTS[code][1];
  }
});

const jaafar = fc.features.find((f) => f.properties.code_zone === "jaa");
const raoued = fc.features.find((f) => f.properties.code_zone === "pla");
const sebkha = fc.features.find((f) => f.properties.code_zone === "seb");
if (!jaafar || !raoued || !sebkha) throw new Error("Jaafar, Raoued, and Sebkha features are required");
const outerRing = SEBKHA_OUTER_LINE
  .concat(boundaryArc(jaafar, SEBKHA_OUTER_LINE[SEBKHA_OUTER_LINE.length - 1], SEBKHA_JUNCTION).slice(1))
  .concat(boundaryArc(raoued, SEBKHA_JUNCTION, SEBKHA_OUTER_LINE[0]).slice(1));
outerRing.push(outerRing[0]);
sebkha.geometry = { type: "Polygon", coordinates: [outerRing] };
sebkha.properties.boundary_source = "Carte de référence fournie le 29/11/2026, géoréférencée sur le fond OpenStreetMap";
sebkha.properties.water_osm_way = 49730150;
delete sebkha.properties.osm_relation;
delete sebkha.properties.osm_nom;
delete sebkha.properties.osm_nom_ar;

fc.meta = Object.assign({}, fc.meta, {
  status: "seed",
  geometry_source: "Limites des secteurs terrestres: relations OpenStreetMap (© contributeurs OpenStreetMap, ODbL). Emprise extérieure de Sebkha: carte de référence fournie, géoréférencée sur le fond OSM.",
  note: "Les six secteurs terrestres suivent leurs relations OSM; l’emprise extérieure de Sebkha suit la carte de référence du 29/11/2026. Le plan d’eau OSM way/49730150 reste une couche distincte dans data/sebkha-ariana.geojson. Les classes de risque et indicateurs sont provisoires; remplacez-les par l’export QGIS validé avant de passer meta.status à final."
});
fs.writeFileSync(file, JSON.stringify(fc, null, 1) + "\n", "utf8");
console.log("written", file);
