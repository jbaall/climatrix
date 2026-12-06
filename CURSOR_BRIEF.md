# CURSOR_BRIEF — Climatrix (Raoued)

Start AI chats with `@CURSOR_BRIEF.md`. Work one task at a time; edit only what the task needs.

## 1. Product

**Climatrix**: a French-language WebGIS + Spatial Decision Support System for the Commune de Raoued (Ariana, Tunisia), the practical part of a geomatics master's thesis. It combines per-zone flood and urban-heat-island (ICU) susceptibility (classes 1–5) with live Open-Meteo forecasts to produce alerts for four display profiles: Citoyen, Municipalité, Protection Civile, Société Civile. Interface in French, English and Arabic (RTL).

Zones (reference-map names): Enkhilet, Jaafar, Raoued, Sidi Amor Bou Khtioua, Sebkha, El Medina El Fadhla, Borj El Touil. Weather point 36.9569 N, 10.1915 E (Africa/Tunis).

Live: <https://climatrix-rho.vercel.app> (Vercel project `climatrix`, auto-deploys from GitHub `main`).

## 2. Stack and files

```text
index.html, styles.css, app.js   static front end (no build step; app.js is one classic script with globals)
config.js                        window.RCR_CONFIG: coordinates, endpoints, public Supabase + VAPID keys
engine.js                        alert engine (UMD: browser + Node) — scores, levels, messages, GeoJSON validation
data/zones.geojson               zone polygons + risk classes/indicators (meta.status = seed | open-data | final)
data/tiles/{flood,heat,multi}    XYZ PNG risk tiles built by tools/build_risk_raster.js
api/simulation-alert.js          simulation e-mails + Web Push (admins only)
api/monitor.js                   automatic real-weather alerts (pg_cron every 30 min + daily Vercel Cron)
api/history-report.js            moderated shared history (submit / list / review)
api/push-subscription.js         device push subscriptions
sw.js                            service worker (offline shell, push notifications)
supabase.sql                     tables + RLS (run in the Supabase SQL editor)
tools/                           open-data pipeline (fetch_open_data, fetch_indicators, build_risk_raster)
vendor/                          Leaflet, Chart.js, supabase-js 2.49.1 (served locally)
```

Back end: Vercel serverless functions, Supabase (Auth with confirmed e-mail, Postgres, pg_cron), Gmail SMTP for all e-mail.

## 3. Data contract — `data/zones.geojson`

FeatureCollection, WGS84, `Polygon`/`MultiPolygon`. `meta.status`: `seed` (placeholder), `open-data` (computed from OSM + Copernicus DEM, indicative), `final` (validated GIS results).

| property | type | meaning |
| --- | --- | --- |
| `nom_zone` / `code_zone` | string | must match a zone above (aliases accepted) |
| `risque_inondation`, `risque_icu` | int 1–5 | flood / ICU class |
| `routes_exposees_km`, `enjeux_sensibles`, `residentiel_pct` | number | exposure indicators |
| `typologie_urbaine`, `diagnostic` | string | text for the zone sheet |
| `lon`, `lat` | number | label / GPS anchor |

`engine.js` `ZBASE` mirrors these values as an offline fallback; re-sync it when the file changes.

## 4. Business rules (thesis — do not change without the owner)

- Flood score = flood class × rain coefficient on the **24 h forecast total**: <2 mm → 0, <10 → 1, 10–25 → 2, 25–45 → 3, >45 → 4.
- Heat score = ICU class × temperature coefficient on the **24 h forecast max**: <30 °C → 0, <34 → 1, 34–38 → 2, 39–42 → 3, >42 → 4; ICU class 5 gets +2.5 °C.
- Levels: ≥ 12 Alerte Rouge, ≥ 8 Alerte Orange, ≥ 6 Vigilance Jaune, else Normal.
- IMR = 0.55 × flood + 0.45 × ICU; IMR ≥ 4 → P1, ≥ 3 → P2.
- Simulated values must always be visibly marked as simulation (banner, `[SIMULATION]` prefixes).

## 5. Rules for changes

- Plain JS, no frameworks; new dependencies only when a task needs them.
- UI text through `t()` keys in `i18n/{fr,en,ar}.json`; code and comments in English.
- Never put user or data strings into `innerHTML` without `esc()`; prefer `el(..., { textContent })`.
- Secrets live only in Vercel environment variables, never in `config.js` or the repo.
- `npm test` must pass; add tests for server functions you change.
