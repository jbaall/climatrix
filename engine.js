/* Raoued-ClimRisk alert engine.
   Browser: window.RCR_ENGINE. Node: module.exports.
   Thresholds are the thesis rules (CURSOR_BRIEF section 5). Do not change them.
   ZBASE mirrors data/zones.geojson (open-data values from tools/build_risk_raster.js) as an offline fallback. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RCR_ENGINE = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const ZBASE = [
    { id: "enk", n: "Enkhilet", ll: [10.1949906, 36.8906391], f: 4, u: 5, km: 38.1, sc: 11, res: 100, typ: "Habitat informel dense", d: "Topographie plate et basse, forte densité d’habitat informel, sols très imperméabilisés, drainage pluvial insuffisant." },
    { id: "jaa", n: "Jaafar", ll: [10.1875448, 36.9070094], f: 4, u: 4, km: 45.1, sc: 4, res: 99, typ: "Noyau urbain dense", d: "Noyau très dense, rues étroites, canopée quasi absente, fort piégeage thermique et ruissellement routier." },
    { id: "pla", n: "Raoued", ll: [10.1993680, 36.9551389], f: 5, u: 3, km: 189.9, sc: 3, res: 56, typ: "Frange littorale", d: "Bande côtière et marge Chott/Sebkha : submersion marine + accumulation pluviale ; la brise marine tempère l’ICU." },
    { id: "sid", n: "Sidi Amor Bou Khtioua", ll: [10.1583838, 36.9615002], f: 3, u: 3, km: 20.7, sc: 0, res: 23, typ: "Dépression de la Sebkha", d: "Dépression en bordure de la Sebkha Ariana, nappe proche de la surface, fort risque de coupure routière." },
    { id: "seb", n: "Sebkha", ll: [10.2301812, 36.9286423], f: 5, u: 1, km: 26.1, sc: 0, res: 0, typ: "Plan d’eau naturel / zone humide", d: "Zone basse à nappe proche de la surface, forte accumulation pluviale et vulnérabilité aux crues." },
    { id: "hes", n: "El Medina El Fadhla", ll: [10.1631689, 36.8983613], f: 2, u: 4, km: 2.4, sc: 1, res: 55, typ: "Transition périurbaine", d: "Expansion résidentielle rapide sur sols sablo-argileux perméables." },
    { id: "bor", n: "Borj El Touil", ll: [10.1428485, 36.9270299], f: 2, u: 2, km: 0, sc: 0, res: 5, typ: "Agricole / relief", d: "Secteur agricole légèrement plus élevé au nord-ouest : infiltration naturelle et rafraîchissement par la végétation." }
  ];
  const ZONE_ALIASES = {
    enk: ["Nkhilet"],
    pla: ["Raoued Plage"],
    sid: ["Sidi Amor Bou Khtiwa", "Sidi Bou Khtiwa", "Sidi Amor", "Sidi Amor / Sebkha"],
    seb: ["Sebkha Ariana", "Ariana Sebkha"],
    hes: ["Hessiane"],
    bor: ["Borj Touil"]
  };

  const FR_ALERT = {
    unavailable: "Données météo indisponibles — alertes non évaluées pour le moment.",
    none: "Aucune alerte active. Conditions normales sur la commune de Raoued.",
    noneCitizen: "Aucune alerte active dans votre zone ({zone}). Conditions normales sur la commune de Raoued.",
    hzHeat: "CHALEUR EXTRÊME",
    hzFlood: "INONDATION",
    municipal: "[{lead} — {hz}] {m}. Priorité d’intervention : {priority}. Zones critiques : {cl}. Actions : {a}",
    pc: "[URGENCE OPÉRATIONNELLE] {hz} — {zone} (classe {cls}/5, {lat} N, {lon} E). {a}",
    sc: "[MOBILISATION SOLIDAIRE] {hz} ({m}) sur {cl}. {a}",
    citizen: "[{lead} — {zoneUp}] {hz} (danger {danger} dans votre zone). {a}",
    cumul: "cumul {rain} mm",
    temp: "{temp} °C",
    rl: ["", "Très Faible", "Faible", "Moyen", "Élevé", "Très Élevé"],
    actions: {
      MUNICIPALITE: {
        I: ["surveillance renforcée des regards et exutoires.", "déployer équipes voirie, curage d’urgence des exutoires Sebkha, activer la cellule communale."],
        C: ["préparer points d’eau et veille sanitaire.", "ouvrir les espaces rafraîchis, activer la cellule communale."]
      },
      PROTECTION_CIVILE: {
        I: ["vérifier axes bas et pompes disponibles.", "pré-positionner pompes haut débit, dévier la circulation, sécuriser les écoles exposées."],
        C: ["renforcer la veille des secours.", "préparer l’évacuation sanitaire, sécuriser les personnes fragiles."]
      },
      SOCIETE_CIVILE: {
        I: ["informer les voisins en zone basse.", "ouvrir des points d’accueil, assister les foyers en zone basse."],
        C: ["sensibiliser en porte-à-porte.", "distribuer de l’eau, maraudes auprès des personnes âgées, ouvrir des espaces climatisés."]
      },
      CITOYEN: {
        I: ["restez attentif aux consignes.", "évitez sous-sols et axes bas vers la Sebkha, coupez l’électricité si l’eau monte. Urgence : 198."],
        C: ["hydratez-vous régulièrement.", "restez à l’ombre, évitez 11 h–17 h, aidez vos voisins fragiles. Urgence : 198."]
      }
    }
  };

  function cr(rain) {
    const r = +rain || 0;
    return r > 45 ? 4 : r >= 25 ? 3 : r >= 10 ? 2 : r >= 2 ? 1 : 0;
  }
  function ct(temp) {
    const t = +temp || 0;
    return t > 42 ? 4 : t >= 39 ? 3 : t >= 34 ? 2 : t >= 30 ? 1 : 0;
  }
  function level(score) {
    const s = +score || 0;
    return s >= 12 ? "Alerte Rouge" : s >= 8 ? "Alerte Orange" : s >= 6 ? "Vigilance Jaune" : "Normal";
  }
  function score(zone, rain24, temp) {
    const f = +zone.f || 0;
    const u = +zone.u || 0;
    const fs = f * cr(rain24);
    const te = (+temp || 0) + (u === 5 ? 2.5 : 0);
    const hs = u * ct(te);
    const h = hs > fs ? "Chaleur" : "Inondation";
    const s = Math.max(fs, hs);
    return { s, h, fs, hs, te, lv: level(s) };
  }
  function layerLevel(zone, layer, rain24, temp) {
    const result = score(zone, rain24, temp);
    const value = layer === "f" ? result.fs : layer === "u" ? result.hs : result.s;
    return level(value);
  }
  function cap(s) {
    s = String(s || "");
    if (!s) return s;
    return s.charAt(0).toLocaleUpperCase("fr-FR") + s.slice(1);
  }
  function fill(tpl, vars) {
    return String(tpl).replace(/\{(\w+)\}/g, function (_, k) {
      return vars[k] == null ? "" : String(vars[k]);
    });
  }
  function pick(primary, fallback) {
    return primary == null || primary === "" ? fallback : primary;
  }

  function alertMessage(ctx) {
    ctx = ctx || {};
    const A = ctx.i18n || FR_ALERT;
    const role = ctx.role || "MUNICIPALITE";
    const rain = +ctx.rain || 0;
    const temp = +ctx.temp || 0;
    const zones = (ctx.zones && ctx.zones.length ? ctx.zones : ZBASE).map(function (z) {
      return { z: z, g: score(z, rain, temp) };
    }).sort(function (a, b) {
      return b.g.s - a.g.s ||
        (+b.z.imr || 0) - (+a.z.imr || 0) ||
        String(a.z.n).localeCompare(String(b.z.n));
    });
    const rankedZones = zones.map(function (item) {
      return { id: item.z.id, name: item.z.n, score: item.g.s, level: item.g.lv };
    });
    if (!ctx.weatherOk) {
      return { text: pick(A.unavailable, FR_ALERT.unavailable), lv: "Normal", h: "Inondation", zoneId: null, rankedZones: [] };
    }
    let z;
    let d;
    if (role === "CITOYEN") {
      z = (ctx.zones || ZBASE).find(function (x) { return x.id === ctx.citizenId; }) || zones[0].z;
      d = score(z, rain, temp);
    } else {
      z = zones[0].z;
      d = zones[0].g;
    }
    const lv = d.lv;
    const heat = d.h === "Chaleur";
    const hz = heat ? pick(A.hzHeat, FR_ALERT.hzHeat) : pick(A.hzFlood, FR_ALERT.hzFlood);
    const m = heat
      ? fill(pick(A.temp, FR_ALERT.temp), { temp: Number(temp).toFixed(0) })
      : fill(pick(A.cumul, FR_ALERT.cumul), { rain: rain });
    const bag = (A.actions && A.actions[role]) || FR_ALERT.actions[role];
    const pair = (bag && bag[heat ? "C" : "I"]) || FR_ALERT.actions[role][heat ? "C" : "I"];
    const a = cap(pair[lv === "Alerte Rouge" ? 1 : 0]);
    const rl = (A.rl && A.rl.length) ? A.rl : FR_ALERT.rl;
    let text;
    if (lv === "Normal") {
      text = role === "CITOYEN"
        ? fill(pick(A.noneCitizen, FR_ALERT.noneCitizen), { zone: z.n })
        : pick(A.none, FR_ALERT.none);
    } else {
      const cl = zones.filter(function (x) { return x.g.lv === lv && x.g.h === d.h; }).slice(0, 2).map(function (x) { return x.z.n; }).join(" & ");
      const vars = {
        lead: (A.leads && A.leads[lv]) || lv.toUpperCase(),
        hz: hz,
        m: m,
        cl: cl,
        priority: z.n,
        a: a,
        zone: z.n,
        zoneUp: String(z.n).toUpperCase(),
        cls: heat ? z.u : z.f,
        lat: z.ll[1],
        lon: z.ll[0],
        danger: rl[heat ? z.u : z.f] || ""
      };
      const key = role === "PROTECTION_CIVILE" ? "pc" : role === "SOCIETE_CIVILE" ? "sc" : role === "CITOYEN" ? "citizen" : "municipal";
      text = fill(pick(A[key], FR_ALERT[key]), vars);
    }
    return { text: text, lv: lv, h: d.h, zoneId: z.id, rankedZones: rankedZones };
  }

  function forecastWindow(hourly, currentIso) {
    const time = (hourly && hourly.time) || [];
    const temps = (hourly && hourly.temperature_2m) || [];
    const rains = (hourly && hourly.precipitation) || [];
    const stamp = String(currentIso || "");
    const found = time.findIndex(function (t) { return t >= stamp.slice(0, 13); });
    const idx = Math.max(0, found);
    const hr = temps.slice(idx, idx + 24).map(function (t, i) { return { t: t, r: rains[idx + i] || 0 }; });
    const rain = Math.round(hr.reduce(function (q, x) { return q + x.r; }, 0) * 10) / 10;
    const tmax = hr.length ? Math.max.apply(null, hr.map(function (x) { return x.t; })) : null;
    return { hr: hr, rain: rain, tmax: tmax };
  }

  function normName(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  }
  function matchZone(feature) {
    const p = (feature && feature.properties) || {};
    const names = [p.nom_zone, p.name, p.NAME, p.nom, p.osm_nom].map(normName).filter(Boolean);
    const c = normName(p.code_zone);
    return ZBASE.find(function (z) {
      const accepted = [z.n].concat(ZONE_ALIASES[z.id] || []).map(normName);
      return names.some(function (name) {
        return accepted.some(function (n) {
          return n === name || n.indexOf(name) === 0 || name.indexOf(n) === 0;
        });
      }) || (c && c === z.id);
    }) || null;
  }
  function geometryIssues(g) {
    if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) return ["géométrie absente ou type non supporté"];
    const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    if (!Array.isArray(polys) || !polys.length) return ["géométrie vide"];
    for (let i = 0; i < polys.length; i++) {
      const poly = polys[i];
      if (!Array.isArray(poly) || !Array.isArray(poly[0]) || poly[0].length < 4) return ["anneau invalide"];
      for (let j = 0; j < poly[0].length; j++) {
        const pt = poly[0][j];
        if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(+pt[0]) || !Number.isFinite(+pt[1])) return ["coordonnées invalides"];
        const lon = +pt[0];
        const lat = +pt[1];
        if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return ["coordonnées hors limites"];
      }
    }
    return [];
  }
  function inRange(v) {
    return Number.isFinite(+v) && +v >= 1 && +v <= 5;
  }

  /* Never throws. Returns warnings plus patches the map can apply. */
  function validateCollection(fc) {
    const warnings = [];
    const updates = [];
    try {
      if (!fc || fc.type !== "FeatureCollection" || !Array.isArray(fc.features)) {
        warnings.push("GeoJSON : une FeatureCollection est attendue.");
        return { warnings: warnings, updates: updates, count: 0 };
      }
      const seen = new Set();
      fc.features.forEach(function (f, i) {
        try {
          const p = (f && f.properties) || {};
          const label = p.nom_zone || p.code_zone || ("feature " + (i + 1));
          const z = f && matchZone(f);
          if (!z) {
            warnings.push("Zone inconnue : " + label);
            return;
          }
          if (seen.has(z.id)) warnings.push("Zone en double : " + z.n);
          seen.add(z.id);
          const patch = { id: z.id };
          let useful = false;
          const fl = p.risque_inondation != null ? p.risque_inondation : (p.flood != null ? p.flood : p.inondation);
          const uh = p.risque_icu != null ? p.risque_icu : (p.uhi != null ? p.uhi : p.icu);
          if (fl == null || fl === "") warnings.push(z.n + " : risque_inondation manquant");
          else if (!inRange(fl)) warnings.push(z.n + " : risque_inondation hors de 1–5");
          else { patch.f = Math.round(+fl); useful = true; }
          if (uh == null || uh === "") warnings.push(z.n + " : risque_icu manquant");
          else if (!inRange(uh)) warnings.push(z.n + " : risque_icu hors de 1–5");
          else { patch.u = Math.round(+uh); useful = true; }
          if (p.routes_exposees_km != null && Number.isFinite(+p.routes_exposees_km)) { patch.km = +p.routes_exposees_km; useful = true; }
          if (p.enjeux_sensibles != null && Number.isFinite(+p.enjeux_sensibles)) { patch.sc = +p.enjeux_sensibles; useful = true; }
          if (p.residentiel_pct != null && Number.isFinite(+p.residentiel_pct)) { patch.res = +p.residentiel_pct; useful = true; }
          if (p.typologie_urbaine) { patch.typ = String(p.typologie_urbaine); useful = true; }
          if (p.diagnostic) { patch.d = String(p.diagnostic); useful = true; }
          if (p.lon != null && p.lat != null && Number.isFinite(+p.lon) && Number.isFinite(+p.lat)) {
            patch.ll = [+p.lon, +p.lat];
            useful = true;
          }
          const issues = geometryIssues(f && f.geometry);
          if (issues.length) warnings.push(z.n + " : " + issues.join(", "));
          else {
            const g = f.geometry;
            patch.polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
            useful = true;
          }
          if (useful) updates.push(patch);
        } catch (err) {
          warnings.push("Feature " + (i + 1) + " ignorée.");
        }
      });
    } catch (err) {
      warnings.push("Lecture GeoJSON interrompue.");
    }
    return { warnings: warnings, updates: updates, count: updates.length };
  }

  function zonesFromCollection(fc) {
    const zones = ZBASE.map(function (z) { return Object.assign({}, z, { ll: z.ll.slice() }); });
    if (!fc) return zones;
    validateCollection(fc).updates.forEach(function (u) {
      const z = zones.find(function (x) { return x.id === u.id; });
      if (!z) return;
      ["f", "u", "km", "sc", "res", "typ", "d"].forEach(function (k) { if (u[k] != null) z[k] = u[k]; });
      if (u.ll) z.ll = u.ll.slice();
    });
    return zones;
  }

  return {
    ZBASE: ZBASE,
    FR_ALERT: FR_ALERT,
    cr: cr,
    ct: ct,
    level: level,
    score: score,
    layerLevel: layerLevel,
    cap: cap,
    alertMessage: alertMessage,
    forecastWindow: forecastWindow,
    validateCollection: validateCollection,
    zonesFromCollection: zonesFromCollection
  };
});
