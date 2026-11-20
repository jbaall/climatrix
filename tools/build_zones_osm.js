/* Rebuild data/zones.geojson with real administrative (imada) boundaries from OpenStreetMap.
   Usage: node tools/build_zones_osm.js <nominatim_lookup.json>
   The lookup file comes from:
   https://nominatim.openstreetmap.org/lookup?osm_ids=R7114550,R7114551,R7114552,R7114553,R7114554,R7114555,R7114556&format=json&polygon_geojson=1&namedetails=1
   Mock risk classes and indicators are kept from the existing file; they do not come from OSM. */
const fs = require("fs");
const path = require("path");
const src = JSON.parse(fs.readFileSync(path.resolve(process.argv[2]), "utf8"));
const file = path.join(__dirname, "..", "data", "zones.geojson");
const fc = JSON.parse(fs.readFileSync(file, "utf8"));

// project zone code -> OSM relation id (imada)
const MAP = {
  enk: 7114553, // Nkhilet (النخيلات)
  jaa: 7114556, // Jaafar (جعفر)
  pla: 7114555, // Raoued (رواد) — coastal imada
  sid: 7114551, // Sidi Amor Bou Khtiwa (سيدي عمر بو خطيوة)
  gha: 7114554, // El Ghazela (الغزالة)
  hes: 7114552, // El Medina El Fadhla (المدينة الفاضلة) — no "Hessiane" imada in OSM; closest remaining sector, TO CONFIRM
  bor: 7114550  // Borj Touil (برج الطويل)
};
const byId = new Map(src.map((r) => [Number(r.osm_id), r]));
fc.features.forEach((f) => {
  const code = f.properties.code_zone;
  const r = byId.get(MAP[code]);
  if (!r) { console.warn("missing OSM sector for", code); return; }
  f.geometry = { type: r.geojson.type, coordinates: r.geojson.coordinates };
  f.properties.lon = +(+r.lon).toFixed(5);
  f.properties.lat = +(+r.lat).toFixed(5);
  f.properties.osm_relation = Number(r.osm_id);
  f.properties.osm_nom = (r.namedetails && (r.namedetails["name:fr"] || r.namedetails["name:en"])) || "";
  f.properties.osm_nom_ar = (r.namedetails && r.namedetails.name) || "";
  console.log(code, "<-", f.properties.osm_nom, f.geometry.type);
});
fc.meta = Object.assign({}, fc.meta, {
  status: "seed",
  geometry_source: "OpenStreetMap — limites administratives des imadas de la délégation de Raoued (© contributeurs OpenStreetMap, ODbL)",
  note: "Limites administratives d’imadas réelles issues d’OSM. Les noms affichés sont des alias de projet : Enkhilet → Nkhilet, Raoued Plage → Raoued, Sidi Amor / Sebkha → Sidi Bou Khtiwa, Cité El Ghazala → El Ghazela, Hessiane → El Medina El Fadhla (correspondance à confirmer). Les classes de risque et indicateurs sont des données de démonstration provisoires : remplacez-les par l’export QGIS validé avant de passer meta.status à \"final\"."
});
fs.writeFileSync(file, JSON.stringify(fc, null, 1) + "\n", "utf8");
console.log("written", file);
