# CURSOR_BRIEF — Raoued-ClimRisk (finish the website)

Put this file in the project root and start every Cursor chat with `@CURSOR_BRIEF.md`.
Work **one task at a time** (section 7). Do not ask Cursor to "rewrite the app": it will burn your free requests and break working code.

---

## 0. Tips for the Cursor free plan
- One task = one new chat. Reference only the files/functions needed (`@app.js`, then name the function).
- Always say: "Edit only the functions named. Do not reformat or rewrite the rest of the file. Show me a diff."
- Use Tab completion for small edits, the agent only for the tasks below.
- Save the rules in section 9 as `.cursor/rules/raoued.mdc` (create the folder) so you do not repeat them.
- After each task: run the checklist in section 8, then commit to git. If a result is bad, `git restore` instead of asking the AI to "fix its fix".

---

## 1. What the product is
**Raoued-ClimRisk**: a French-language WebGIS + Spatial Decision Support System (SDSS) for the **Commune de Raoued** (Gouvernorat de l'Ariana, Tunisia). It is the practical part of a geomatics master's thesis.

It combines static spatial susceptibility (5-class **flood risk** and **urban heat island (UHI/ICU)** maps, per zone) with **live weather** to produce alerts for 4 user profiles: *Citoyen, Municipalité, Protection Civile/Police, Société Civile*, plus an adaptation catalogue, an alert history, and a municipal decision dashboard.

Seven zones (names are the keys used everywhere): Enkhilet, Jaafar, Raoued Plage, Sidi Amor / Sebkha, Cité El Ghazala, Hessiane, Borj Touil.

Weather point: lat 36.9569, lon 10.1915. Timezone Africa/Tunis.

## 2. Current state

### Stack and files (static site, no build step, no database)
```
index.html               markup for all 6 views + panels (French)
styles.css               claymorphic design system, themes (light/dark/crisis), responsive
app.js                   ALL logic (single classic script, globals)
config.js                window.RCR_CONFIG (Google key, coordinates, refresh minutes, alert endpoint)
data/zones.geojson       zone polygons + levels (seed data, meta.status = "seed")
netlify/functions/alert.js   server-side Telegram send (env: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ALERT_KEY)
netlify.toml, README.md
```
Serve over HTTP (`npx serve .`), never `file://` (the app `fetch`es `data/zones.geojson`).

### Views (tabs): `#v-home` Accueil, `#v-map` Carte Interactive, `#v-met` Météo & Alertes, `#v-his` Historique, `#v-ada` Adaptation, `#v-sds` Tableau de bord SDSS.
Panels: `#drawer` (zone sheet), `#crisis` (crisis simulator + phone preview + Telegram), `#mod` (modal), `#tip` (map tooltip), `#toast`, `#simb` (simulation banner).

### What works (verified)
A headless-browser smoke test (no internet) showed: the page loads with **no JavaScript errors**, all 6 tabs switch, the "weather unavailable" state and the "map not configured" notice both display, and the crisis simulator produces the correct red-alert message for a 60 mm storm.

### What has NOT been verified (assume it may be broken)
- **The Google Maps code path has never run with a real API key.** Polygons, labels, custom overlays (`HM`), `fitBounds` with padding, hover tooltip, layer switching: all untested.
- Live Open-Meteo fetch (the test sandbox had no internet).
- Telegram function (never deployed).
- Mobile layout (never viewed on a phone).
- Arabic/RTL rendering.

### Data reality check (important)
- `data/zones.geojson` uses actual OpenStreetMap administrative imada boundaries (source relation IDs are in each feature). The project labels include aliases: Enkhilet → Nkhilet; Raoued Plage → Raoued; Sidi Amor / Sebkha → Sidi Bou Khtiwa; Cité El Ghazala → El Ghazela; Hessiane → El Medina El Fadhla (confirm this last mapping). These are real administrative boundaries, but may not match study-specific neighborhood boundaries. Risk classes and indicators remain mock/provisional.
- `routes_exposees_km`, `enjeux_sensibles`, `residentiel_pct` are **placeholder numbers**. The budget formula `IMR × 120 k TND` is a placeholder too.
- The owner will replace the file with a QGIS export. The app must keep working with it (see contract, section 4).

---

## 3. Code map (app.js) — names to use in prompts

**Globals/helpers:** `$`, `$$`, `esc()` (HTML escape, use on ALL user/data text put in innerHTML), `fd()` (YYYY-MM-DD → DD/MM/YYYY), `fr()` (decimal comma), `toast()`, `bd()` (badge HTML).
**State:** `S` (view level `S.lvl` = `"tn"` national | `"rd"` commune; `S.l` layer `f|u|m|e`; `S.op` opacity; `S.sel` selected zone id; `S.role`; `S.cz` citizen zone; `S.rain` = 24 h cumulative mm; `S.temp`; `S.wind`; `S.dir`; `S.hr` hourly array; `S.live` (true = real weather, false = simulation); `S.ok` (weather available); `S.base`/`S.hrL` (last real reading, to return from simulation); `S.msg` (text of the alert shown on the phone)).
**Zones:** `Z` array. Fields: `id, n, ll[lon,lat], f (flood 1–5), u (UHI 1–5), km, sc, res, typ, d, imr, mf[], mu[]` (adaptation lists) + geometry `poly` (local projection), `ct`, `cc [lat,lng]`, `rings` (`[[ring],…]`, ring = `[[lat,lng],…]`), `pgs` (Google polygons), `lab` (label marker).
**Alert engine:** `cr(rain)`, `ct(temp)`, `dang(z)` → `{s, h, fs, hs, lv}`; `notif()` builds the per-role message (`AC` templates); `sync()` re-renders everything after any state change.
**Map (Google):** `loadGoogle()`, `initMap()`, `defHM()` (custom HTML overlay class), `buildZones()`, `styleZ()`, `drawMap()`, `mapShow()`, `pick(id)`, `closeD()`, `toRd()`, `back()`, `setView()`, `applyGJ(featureCollection)` (maps GeoJSON props onto `Z`).
**Weather:** `loadWeather()` (called on boot, every `REFRESH_MINUTES`, and on tab refocus), `wx()` (renders gauges/chart).
**Other:** `hist()` (history table, localStorage key `rcr_h`), `dash()` (SDSS dashboard), `home()`, `zlist()`, `jury()` (guided scenario), `TR`/`setLang()` (partial i18n).
**Dead code to delete:** `TUN2`, `COASTT`, `BORD`, `NB`, `DJERBA`, `CHOTT`, `CITIES` (left from the old Leaflet/SVG maps), unused `vb`, `raf`, `S.moved`.

---

## 4. Data contract — `data/zones.geojson`
FeatureCollection, WGS84, `Polygon` or `MultiPolygon`. Optional top-level `"meta": {"status": "seed" | "final"}` (seed shows a "provisional data" notice in the footer).
Per feature `properties`:
| property | type | required | meaning |
|---|---|---|---|
| `nom_zone` (or `code_zone`) | string | yes | must match a zone name/code above |
| `risque_inondation` | int 1–5 | yes | flood class |
| `risque_icu` | int 1–5 | yes | UHI class |
| `typologie_urbaine`, `diagnostic` | string | no | text shown in the zone sheet |
| `routes_exposees_km`, `enjeux_sensibles`, `residentiel_pct` | number | no | exposure indicators |
| `lon`, `lat` | number | no | zone centre (used for GPS in Protection Civile text) |

## 5. Business rules (do not change without asking the owner)
- **Flood score** = flood class × `Coeff_Pluie`; rain is the **forecast 24 h cumulative** mm. Coefficients (from the thesis): <10 mm → 1, 10–25 → 2, 25–45 → 3, >45 → 4. *Added by the developer:* below 2 mm → 0.
- **Heat score** = UHI class × `Coeff_Temp`: <34 °C → 1, 34–38 → 2, 39–42 → 3, >42 → 4; zones with UHI class 5 get **+2.5 °C** amplification. *Added:* below 30 °C → 0.
- **Levels:** score ≥ 12 **Alerte Rouge**, 8–11 **Alerte Orange**. *Added (not in the thesis):* 6–7 **Vigilance Jaune**, else Normal.
- **IMR** (composite multi-exposure index) = 0.55 × flood + 0.45 × UHI. Priority: IMR ≥ 4 → P1, ≥ 3 → P2, else watch.
- Simulation values must never be mistaken for real ones: the yellow `#simb` banner shows and Telegram messages are prefixed `[SIMULATION]`.

---

## 6. Known bugs and gaps (prioritised)

**P0 (blocks "real website")**
1. Google Maps path unverified (see section 2). Must be tested with a real key and fixed.
2. No automatic alerts: nothing sends a message when the weather crosses a threshold.
3. Replace placeholder data with the owner's QGIS export; add validation with clear errors if the file is malformed.

**P1**
4. Heat alerts use the **current** temperature; should use the **forecast maximum of the next 24 h** (like rain uses the 24 h cumulative).
5. `google.maps.Marker` (used for zone labels) is deprecated; migrate to `AdvancedMarkerElement` (needs a Map ID).
6. History is only in each visitor's browser (`localStorage`). The thesis specifies PostgreSQL/PostGIS via Supabase.
7. Dashboard: the report asks for grouped bar + **radial** charts; currently simple CSS bars and one donut. The mini-map is a separate SVG.
8. i18n covers only static labels; zone texts, alert templates and drawer content stay French.

**P2**
9. Citizen alert text: action strings start lowercase after `). ` (e.g. "… dans votre zone). évitez …"). Capitalise the first letter in `notif()`.
10. Phone preview should pop up bottom-right as a floating clay phone (spec), it is currently inside the crisis side panel.
11. Zones on the map are not keyboard-focusable (the zone list in the left dock is the keyboard path). Add `aria` roles or document it.
12. Mobile layout never checked; dock/drawer/crisis panel are bottom sheets by CSS only.
13. `app.js` is one large file; split into modules **last**, only after features are done.

---

## 7. Tasks with ready-to-paste prompts

### T1 — Make Google Maps work (do this first; needs the key in `config.js`)
> Context: @CURSOR_BRIEF.md @app.js @config.js. The Google Maps code (`initMap`, `buildZones`, `styleZ`, `drawMap`, `pick`, `closeD`, `toRd`, `back`, `defHM`) was never run with a real key. I will run `npx serve .` and open the page. Review these functions for bugs against the Maps JavaScript API docs and fix them. Check: polygons render and are clickable, hover shows the `#tip`, labels show "Name · value", the national view shows Tunisia with the pulsing Raoued marker, clicking it zooms to the commune, selecting a zone fits bounds without the zone being hidden behind the left dock (260 px) or the right drawer (340 px), layer buttons and opacity slider restyle polygons, the Enjeux layer draws dashed roads and emoji markers. Edit only those functions. Show a diff and list what you changed and why.

**Done when:** all of the above work in Chrome with the console free of errors.

### T2 — Validate and document `zones.geojson`
> In @app.js `applyGJ` add validation: report (via `toast` and `console.warn`) unknown zone names, missing/out-of-range `risque_inondation`/`risque_icu`, invalid geometry. Never throw. Keep current behaviour for valid files. Add a short "data" section to README with a sample feature.

### T3 — Extract the alert engine so the server can reuse it (needed for T4/T5)
> Create `engine.js` as a UMD module (works in the browser as `window.RCR_ENGINE` and in Node via `module.exports`) containing `cr`, `ct`, `score(zone, rain24, temp)`, `level(score)`, and the message templates currently in `AC`/`notif()`. Update @app.js to use it. Behaviour must be identical (see business rules in @CURSOR_BRIEF.md section 5). Add `engine.test.js` using `node:test` covering: rain 0 → Normal; 60 mm with flood class 5 → Alerte Rouge (score 20); 12 mm with class 4 → Orange (8); temp 44 °C with UHI 5 → Rouge; boundaries 9.99/10/25/45 mm and 33.9/34/38/39/42/42.1 °C.

### T4 — Heat alerts use the 24 h forecast maximum
> In @app.js `loadWeather` also compute `S.tmax` = max of the next 24 hourly temperatures. Alerts (`dang`) must use `S.tmax` when `S.live` is true; the simulator slider sets both `S.temp` and `S.tmax`. Show "Max prévu 24 h" in the weather tab next to the current temperature. Do not change other behaviour.

### T5 — Automatic alerts (scheduled Netlify function)
> Add `netlify/functions/monitor.js` as a Netlify **scheduled function** (every 30 minutes). It fetches Open-Meteo for the coordinates in config (use env vars LAT/LON), loads `data/zones.geojson` from the deployed site URL (env `SITE_URL`), uses `engine.js` to compute each zone's level, and sends a Telegram message (same env vars as `alert.js`) **only when the maximum level changes** (store the last level with Netlify Blobs). Message text = the Municipalité template. Include a dry-run mode via env `DRY_RUN=1` that logs instead of sending. Document the env vars in README.

### T6 — Persistent history with Supabase (optional, matches the thesis)
> Replace `localStorage` history with Supabase using `@supabase/supabase-js` from a CDN. Table `historique_alertes` (date_declenchement, type_risque, zone, niveau_alerte, pluie_mm, temperature_c, interventions_effectuees). Public read, insert only for authenticated municipal users (Supabase Auth email magic link). Keep `localStorage` as an offline fallback. Put URL/anon key in `config.js`. Provide the SQL (table + RLS policies) in `supabase.sql`. Escape all rendered text with `esc()`.

### T7 — Dashboard charts
> In @app.js `dash()` replace the CSS bars in "Actifs urbains exposés" with Chart.js (CDN): a grouped bar chart (km exposed, sensitive facilities, % residential in classes 4–5, per zone) and a radial/polar-area chart of IMR per zone. Keep the IMR ranking bars (they link to the map) and the filter/mini-map/budget block. Charts must follow light/dark/crisis themes.

### T8 — Floating phone preview (spec)
> Move the phone preview out of the `#crisis` panel into a floating clay phone fixed bottom-right (z-index below the crisis panel but above the map) that pops up with a 400 ms shake animation whenever the displayed alert changes while the crisis panel is open. Hide it below 760 px width.

### T9 — Full i18n (FR/EN/AR)
> Extract every user-visible string (index.html, templates inside app.js, `AC` messages) into `i18n/fr.json`, `en.json`, `ar.json`; add `t(key, vars)`; replace the `TR` dictionary and DOM-walking `setLang`; switch `dir="rtl"` for Arabic; persist the choice in `localStorage`. Do not change business logic.

### T10 — Google Maps marker migration
> Replace `google.maps.Marker` labels with `AdvancedMarkerElement` (needs `mapId` in `config.js`, add `GOOGLE_MAP_ID`; load the `marker` library with `google.maps.importLibrary`). Keep appearance and behaviour.

### T11 — Mobile + accessibility pass
> Test at 375×812 and 768×1024. Fix overlaps between `.dock`, `#drawer`, `#crisis`, `.mc`, `.hint`. Ensure every interactive element is reachable by keyboard with a visible focus ring, dialogs trap focus, Esc closes them, and contrast meets WCAG AA in all three themes. List what you changed.

### T12 — Refactor (last)
> Split @app.js into ES modules (`state.js`, `engine.js`, `weather.js`, `map.js`, `ui.js`, `i18n.js`) loaded with `<script type="module">`. No behaviour change. Remove the dead code listed in @CURSOR_BRIEF.md section 3.

---

## 8. Test checklist (run after every task)
1. `npx serve .` → open http://localhost:3000, DevTools console must stay clean.
2. All 6 tabs open; map loads (with key); zone click opens the drawer; Escape closes it.
3. Weather tab shows a "mis à jour à HH:MM" line; the ↻ button refreshes; with network off it shows "Météo indisponible".
4. Crisis panel: "Orage 60 mm" → red alerts on Enkhilet, Sidi Amor, Raoued Plage; the yellow simulation banner appears; "Revenir au direct" restores real data.
5. "Canicule 44 °C" → red heat alert on Jaafar (UHI 5 amplification).
6. Historique: add a report (date required), refresh the page, it is still there; try `<b>x</b>` in a text field, it must display as text, not bold.
7. Dashboard filter "Inondation ≥ 4 ET ICU ≥ 4" isolates Enkhilet and Jaafar; the export modal copies text.
8. FR/EN/AR switch does not break layout; Arabic is right-to-left.

## 9. Rules for the AI (save as `.cursor/rules/raoued.mdc`)
```
---
description: Raoued-ClimRisk project rules
alwaysApply: true
---
- Static site, no build step unless a task says so. Plain JS, no frameworks, no new dependencies unless the task allows it (CDN only).
- UI text is French. Code and comments in English.
- Never put user/data strings into innerHTML without esc().
- Never expose secrets in client code (no Telegram token). Secrets live in Netlify env vars.
- Alert rules and thresholds are defined in CURSOR_BRIEF.md section 5: do not change them.
- Keep the zone names exactly: Enkhilet, Jaafar, Raoued Plage, Sidi Amor / Sebkha, Cité El Ghazala, Hessiane, Borj Touil.
- Make minimal edits. Do not reformat unrelated code. Show diffs. One task per change.
- Simulated values must always be visibly marked as simulation.
```

## 10. Deployment
Netlify (drag the folder or connect the repo). Set env vars: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_KEY` (and for T5: `SITE_URL`, `LAT`, `LON`). Restrict the Google key by HTTP referrer to the production domain + `http://localhost:*`, limit it to the Maps JavaScript API, and set a budget alert in Google Cloud.

## 11. Out of scope
Native mobile apps, user accounts beyond municipal staff, real-time sensor ingestion, any change to the thesis's scoring formulas.
