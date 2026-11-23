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
  const g = E.score(enk, 60, 20);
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
  const g = E.score(jaa, 0, 44);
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
    "[ALERTE ROUGE — INONDATION] cumul 60 mm. Priorité d’intervention : Enkhilet. Zones critiques : Enkhilet & Raoued Plage. Actions : Déployer équipes voirie, curage d’urgence des exutoires Sebkha, activer la cellule communale."
  );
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
  assert.equal(ok.count, 8);
  assert.ok(ok.updates.some((u) => u.id === "seb"));
});

test("seed zone polygons retain their OpenStreetMap administrative sources", () => {
  const fc = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "zones.geojson"), "utf8"));
  assert.equal(fc.meta.status, "seed");
  assert.match(fc.meta.geometry_source, /OpenStreetMap/);
  assert.equal(fc.features.length, 8);
  for (const feature of fc.features) {
    assert.ok(Number.isInteger(feature.properties.osm_relation));
    assert.ok(feature.properties.osm_nom);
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
});
