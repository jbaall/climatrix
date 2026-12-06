# Climatrix — WebGIS & SDSS (Commune de Raoued)

Site statique (HTML/CSS/JS, sans étape de build) avec fonctions serverless Vercel et Supabase.
En ligne : <https://climatrix-rho.vercel.app>

- **Carte** : Leaflet + OpenStreetMap (sans clé ni facturation), zones lues depuis `data/zones.geojson`, surfaces de risque en tuiles PNG (`data/tiles/`).
- **Météo** : Open-Meteo en direct (au chargement, au retour sur l’onglet et toutes les 10 minutes).
- **Alertes** : moteur commun `engine.js` (navigateur + serveur). Simulations de crise, alertes météo automatiques, notifications sur l’appareil et e-mails.
- **Comptes et historique** : Supabase (authentification par e-mail confirmé, historique partagé modéré).

## 1. Données de risque (données ouvertes)

Les classes de risque et indicateurs sont **calculés à partir de données ouvertes**; ils sont indicatifs et non validés sur le terrain (`meta.status = "open-data"` dans `data/zones.geojson`, signalé dans l’interface).

| Indicateur | Méthode | Sources |
| --- | --- | --- |
| Susceptibilité inondation (1–5) | 0,50·altitude basse + 0,30·proximité eau/zones humides + 0,20·densité bâtie; quintiles dans la délégation, moyenne par zone | Copernicus DEM GLO-90 (via Open-Meteo Elevation), OSM |
| Intensité ICU (1–5) | 0,70·densité bâtie + 0,30·absence de végétation | OSM |
| Sebkha | plan d’eau / zone humide : inondation 5, ICU 1 (règle) | OSM |
| Routes exposées (km) | routes OSM traversant les classes d’inondation 4–5 | OSM |
| Enjeux sensibles | écoles, crèches, établissements de santé et sociaux | OSM |
| Part résidentielle (%) | cellules ~80 m en usage résidentiel ou bâties | OSM |

Reproduire le calcul :

```text
node tools/fetch_open_data.js        # altitude, bâtiments, eau/végétation, limite de la délégation → tools/cache/
node tools/fetch_indicators.js       # routes, enjeux sensibles, zones résidentielles → tools/cache/indicators.json
node tools/build_risk_raster.js --write-zones   # tuiles data/tiles/{flood,heat,multi} + valeurs dans data/zones.geojson
```

Pour remplacer ces valeurs par des résultats SIG validés : mettez à jour les propriétés de `data/zones.geojson` (`risque_inondation`, `risque_icu`, `routes_exposees_km`, `enjeux_sensibles`, `residentiel_pct`), passez `meta.status` à `"final"`, et remplacez les tuiles de `data/tiles/` (XYZ PNG, EPSG:3857, NoData transparent). Les six secteurs terrestres suivent leurs relations OSM; l’emprise extérieure de Sebkha suit la carte de référence fournie; le plan d’eau est la couche OSM `way/49730150` (`data/sebkha-ariana.geojson`). © contributeurs OpenStreetMap, ODbL.

## 2. Alertes

- **Règles** (mémoire) : score = classe × coefficient météo (pluie cumulée 24 h; température max 24 h, +2,5 °C pour ICU 5). ≥ 12 Alerte Rouge, ≥ 8 Alerte Orange, ≥ 6 Vigilance Jaune.
- **Simulation de crise** : sirène de 5 s sur l’appareil, carte colorée du rouge foncé (risque le plus élevé) au vert clair, e-mail `[SIMULATION]` envoyé à l’opérateur qui la lance (toujours) et aux utilisateurs ayant activé « alertes de simulation ». Seules les adresses de `SIMULATION_ADMIN_EMAILS` peuvent lancer l’envoi. Notifications Web Push aux appareils inscrits.
- **Alertes météo réelles** : `api/monitor.js`, appelé toutes les 30 minutes par Supabase (pg_cron + pg_net) et une fois par jour par Vercel Cron en secours. À chaque changement du niveau communal : notification à tous les appareils inscrits (y compris la fin d’alerte), e-mail aux utilisateurs ayant activé « alertes météo réelles », et ligne ajoutée à l’historique partagé. Modèle indicatif, non officiel.
- Le son et la vibration des notifications dépendent du navigateur et des réglages de l’appareil.

## 3. Historique partagé (modéré)

Les rapports post-crise saisis par les utilisateurs connectés sont envoyés à `api/history-report.js` et restent « en attente ». Les administrateurs (`SIMULATION_ADMIN_EMAILS`) voient le bouton « Signalements à valider » dans l’Historique et les valident (publication dans `historique_alertes`) ou les refusent. Le navigateur n’a aucun droit d’écriture direct sur les tables.

## 4. Déploiement (Vercel + Supabase + Gmail)

1. **Supabase** : exécutez `supabase.sql` (tables, RLS). Activez Email/password et *Confirm email*; *Site URL* = l’URL Vercel, avec `https://<site>/**` dans les redirections. SMTP personnalisé : Gmail (`smtp.gmail.com:465`, mot de passe d’application).
2. **Planification** : créez la tâche pg_cron décrite en fin de `supabase.sql` avec la valeur de `CRON_SECRET`.
3. **Vercel** : variables d’environnement (Production) :

```text
SUPABASE_URL, SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY            # secret, jamais dans config.js
SIMULATION_ADMIN_EMAILS              # adresses autorisées (simulations, modération), séparées par des virgules
SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM   # envoi des e-mails (Gmail)
                                     # (à défaut : RESEND_API_KEY + EMAIL_FROM)
SITE_URL                             # URL HTTPS du site
VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT       # notifications Web Push
CRON_SECRET                          # protège /api/monitor
```

La clé VAPID publique et la clé Supabase publique (`anon`/publishable) vont aussi dans `config.js`. Générez une paire VAPID avec `node -e "console.log(require('web-push').generateVAPIDKeys())"`.
Chaque push sur `main` (GitHub) redéploie Vercel; `npx vercel deploy --prod` fonctionne aussi.

## 5. Développement

- Local : `npx serve .` puis <http://localhost:3000> (les fonctions `/api` ne tournent que sur Vercel).
- Tests : `npm test` (moteur d’alerte, fonctions API, service worker).
- `vendor/` contient Leaflet, Chart.js et supabase-js 2.49.1 (servis localement, disponibles hors ligne).

## 6. Limites

- Données de risque indicatives (données ouvertes) : à valider avant tout usage opérationnel. La couverture OSM des enjeux à Raoued est incomplète.
- Un seul point météo pour toute la commune. Open-Meteo : usage gratuit non commercial.
- Gmail limite l’envoi à environ 500 e-mails par jour; Supabase est réglé à 30 e-mails d’authentification par heure.
- Les photos d’adaptation (`assets/adaptation/`) sont fournies par le propriétaire du site et illustratives.
