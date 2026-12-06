const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const E = require("./engine.js");

const enk = E.ZBASE.find((z) => z.id === "enk");
const jaa = E.ZBASE.find((z) => z.id === "jaa");

test("rain 0 stays Normal", () => {
  const g = E.score(enk, 0, 20);
  assert.equal(E.cr(0), 0);
  assert.equal(g.fs, 0);
  assert.equal(g.lv, "Normal");
  assert.equal(g.h, "Inondation");
});

test("60 mm and flood class 5 is Alerte Rouge at 20", () => {
  const g = E.score({ f: 5, u: 1 }, 60, 20);
  assert.equal(g.fs, 20);
  assert.equal(g.lv, "Alerte Rouge");
  assert.equal(g.h, "Inondation");
});

test("12 mm and flood class 4 is Alerte Orange at 8", () => {
  const z = { f: 4, u: 1 };
  const g = E.score(z, 12, 20);
  assert.equal(E.cr(12), 2);
  assert.equal(g.fs, 8);
  assert.equal(g.lv, "Alerte Orange");
});

test("44 °C and UHI 5 is Alerte Rouge via +2.5 °C", () => {
  const g = E.score({ f: 1, u: 5 }, 0, 44);
  assert.equal(g.te, 46.5);
  assert.equal(E.ct(46.5), 4);
  assert.equal(g.hs, 20);
  assert.equal(g.lv, "Alerte Rouge");
  assert.equal(g.h, "Chaleur");
});

test("map layer alert levels become Normal when weather scores are Normal", () => {
  assert.equal(E.layerLevel(enk, "f", 0, 20), "Normal");
  assert.equal(E.layerLevel(enk, "u", 0, 20), "Normal");
  assert.equal(E.layerLevel(enk, "m", 0, 20), "Normal");
});

test("map layer alert levels respond only to their selected hazard", () => {
  assert.equal(E.layerLevel(enk, "f", 60, 20), "Alerte Rouge");
  assert.equal(E.layerLevel(enk, "u", 60, 20), "Normal");
  assert.equal(E.layerLevel(jaa, "u", 0, 44), "Alerte Rouge");
  assert.equal(E.layerLevel(jaa, "f", 0, 44), "Normal");
});

test("rain boundaries 9.99 / 10 / 25 / 45 mm", () => {
  assert.equal(E.cr(9.99), 1);
  assert.equal(E.cr(10), 2);
  assert.equal(E.cr(25), 3);
  assert.equal(E.cr(45), 3);
  assert.equal(E.cr(45.01), 4);
  assert.equal(E.cr(1.99), 0);
  assert.equal(E.cr(2), 1);
});

test("temperature boundaries 33.9 / 34 / 38 / 39 / 42 / 42.1 °C", () => {
  assert.equal(E.ct(33.9), 1);
  assert.equal(E.ct(34), 2);
  assert.equal(E.ct(38), 2);
  assert.equal(E.ct(39), 3);
  assert.equal(E.ct(42), 3);
  assert.equal(E.ct(42.1), 4);
  assert.equal(E.ct(29.9), 0);
  assert.equal(E.ct(30), 1);
});

test("level cuts at 6, 8 and 12", () => {
  assert.equal(E.level(5), "Normal");
  assert.equal(E.level(6), "Vigilance Jaune");
  assert.equal(E.level(7), "Vigilance Jaune");
  assert.equal(E.level(8), "Alerte Orange");
  assert.equal(E.level(11), "Alerte Orange");
  assert.equal(E.level(12), "Alerte Rouge");
});

test("citizen action is capitalised", () => {
  const msg = E.alertMessage({ role: "CITOYEN", citizenId: "enk", rain: 60, temp: 20, weatherOk: true });
  assert.match(msg.text, /^\[ALERTE ROUGE — ENKHILET\] INONDATION/);
  assert.match(msg.text, /Évitez sous-sols/);
  assert.equal(msg.lv, "Alerte Rouge");
});

test("municipal message matches the French template", () => {
  const msg = E.alertMessage({ role: "MUNICIPALITE", rain: 60, temp: 20, weatherOk: true });
  assert.equal(
    msg.text,
    "[ALERTE ROUGE — INONDATION] cumul 60 mm. Priorité d’intervention : Raoued. Zones critiques : Raoued & Sebkha. Actions : Déployer équipes voirie, curage d’urgence des exutoires Sebkha, activer la cellule communale."
  );
});

test("simulation ranking lists every zone from highest to lowest risk", () => {
  const result = E.alertMessage({ role: "MUNICIPALITE", rain: 60, temp: 20, weatherOk: true });
  assert.deepEqual(result.rankedZones.map((zone) => zone.name), [
    "Raoued",
    "Sebkha",
    "Enkhilet",
    "Jaafar",
    "Sidi Amor Bou Khtioua",
    "Borj El Touil",
    "El Medina El Fadhla"
  ]);
  assert.deepEqual(result.rankedZones.map((zone) => zone.score), [20, 20, 16, 16, 12, 8, 8]);
});

test("simulation ranking uses susceptibility to break equal dynamic scores", () => {
  const result = E.alertMessage({
    role: "MUNICIPALITE",
    rain: 60,
    temp: 20,
    weatherOk: true,
    zones: [
      { id: "lower", n: "Lower", ll: [10, 36], f: 5, u: 1, imr: 3 },
      { id: "higher", n: "Higher", ll: [10.1, 36.1], f: 5, u: 5, imr: 5 }
    ]
  });
  assert.deepEqual(result.rankedZones.map((zone) => zone.name), ["Higher", "Lower"]);
});

test("fr.json alert catalog matches the built-in French copy", () => {
  const fr = JSON.parse(fs.readFileSync(path.join(__dirname, "i18n", "fr.json"), "utf8"));
  const cases = [
    { role: "MUNICIPALITE", rain: 60, temp: 20, weatherOk: true },
    { role: "CITOYEN", citizenId: "jaa", rain: 0, temp: 44, weatherOk: true },
    { role: "PROTECTION_CIVILE", rain: 0, temp: 20, weatherOk: true }
  ];
  for (const c of cases) {
    assert.equal(E.alertMessage(c).text, E.alertMessage(Object.assign({ i18n: fr.alert }, c)).text);
  }
});

test("forecast window sums rain and takes the max temperature", () => {
  const hourly = {
    time: ["2026-07-01T10", "2026-07-01T11", "2026-07-01T12"],
    temperature_2m: [30, 36, 33],
    precipitation: [1, 2.25, 0]
  };
  const w = E.forecastWindow(hourly, "2026-07-01T11:20");
  assert.equal(w.hr.length, 2);
  assert.equal(w.rain, 2.3);
  assert.equal(w.tmax, 36);
});

test("geojson validation never throws and accepts the seed file", () => {
  assert.doesNotThrow(() => E.validateCollection(null));
  assert.equal(E.validateCollection(null).warnings.length, 1);
  const bad = E.validateCollection({
    type: "FeatureCollection",
    features: [
      null,
      { type: "Feature", properties: { nom_zone: "Nulle part", risque_inondation: 9, risque_icu: 0 }, geometry: { type: "Point", coordinates: [0, 0] } },
      { type: "Feature", properties: { nom_zone: "Enkhilet", risque_inondation: 8, risque_icu: 4 }, geometry: { type: "Polygon", coordinates: [[[10, 36], [10.1, 36], [10.1, 36.1]]] } }
    ]
  });
  assert.ok(bad.warnings.some((w) => w.includes("Zone inconnue")));
  assert.ok(bad.warnings.some((w) => w.includes("hors de 1–5")));
  assert.ok(bad.warnings.some((w) => w.includes("anneau invalide")));
  const fc = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "zones.geojson"), "utf8"));
  const ok = E.validateCollection(fc);
  assert.deepEqual(ok.warnings, []);
  assert.equal(ok.count, 7);
  assert.ok(ok.updates.some((u) => u.id === "seb"));
  const alias = E.validateCollection({
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      properties: { nom_zone: "Nkhilet", risque_inondation: 2, risque_icu: 2 },
      geometry: { type: "Polygon", coordinates: [[[10, 36], [10.1, 36], [10.1, 36.1], [10, 36]]] }
    }]
  });
  assert.equal(alias.updates[0].id, "enk");
});

test("seed zone polygons retain their mapped sources and reference labels", () => {
  const fc = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "zones.geojson"), "utf8"));
  const water = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "sebkha-ariana.geojson"), "utf8"));
  assert.equal(fc.meta.status, "open-data");
  assert.match(fc.meta.data_sources, /OpenStreetMap/);
  assert.match(fc.meta.method, /Copernicus DEM/);
  assert.match(fc.meta.geometry_source, /OpenStreetMap/);
  assert.equal(fc.features.length, 7);
  assert.deepEqual(fc.features.map((feature) => feature.properties.nom_zone), [
    "Enkhilet",
    "Jaafar",
    "Raoued",
    "Sidi Amor Bou Khtioua",
    "El Medina El Fadhla",
    "Borj El Touil",
    "Sebkha"
  ]);
  for (const feature of fc.features) {
    if (feature.properties.code_zone === "seb") {
      assert.equal(feature.properties.water_osm_way, 49730150);
      assert.match(feature.properties.boundary_source, /carte de référence/i);
    } else {
      assert.ok(Number.isInteger(feature.properties.osm_relation));
      assert.ok(feature.properties.osm_nom);
    }
    assert.ok(["Polygon", "MultiPolygon"].includes(feature.geometry.type));
    const polygons = feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
    for (const polygon of polygons) {
      for (const ring of polygon) {
        assert.ok(ring.length >= 4);
        assert.deepEqual(ring[0], ring[ring.length - 1]);
      }
    }
  }
  const sebkha = fc.features.find((feature) => feature.properties.code_zone === "seb");
  const outerRing = sebkha.geometry.coordinates[0];
  const pointInRing = ([x, y], ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  for (const feature of fc.features) {
    const point = [feature.properties.lon, feature.properties.lat];
    const polygons = feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
    assert.ok(polygons.some((polygon) =>
      pointInRing(point, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(point, hole))
    ), feature.properties.nom_zone + " label should be inside its zone");
  }
  const pointInOrNearRing = (point, ring) => {
    const scale = Math.cos(point[1] * Math.PI / 180);
    for (let i = 1; i < ring.length; i++) {
      const a = [ring[i - 1][0] * scale, ring[i - 1][1]];
      const b = [ring[i][0] * scale, ring[i][1]];
      const p = [point[0] * scale, point[1]];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      if (Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)) <= 0.00025) return true;
    }
    return pointInRing(point, ring);
  };
  assert.ok(pointInRing([sebkha.properties.lon, sebkha.properties.lat], outerRing));
  const waterRing = water.features[0].geometry.coordinates[0];
  for (const point of waterRing) assert.ok(pointInOrNearRing(point, outerRing), "the mapped water body stays inside or at the traced boundary");
  const labels = new Map(fc.features.map((feature) => [feature.properties.code_zone, [feature.properties.lon, feature.properties.lat]]));
  for (const zone of E.ZBASE) assert.deepEqual(zone.ll, labels.get(zone.id));
});
