# Climatrix — site web (WebGIS & SDSS)

Site statique (HTML/CSS/JS) : carte **Leaflet/OpenStreetMap gratuite**, météo **Open-Meteo en direct** (actualisée à chaque chargement, au retour sur l'onglet, et toutes les 10 minutes), zones lues depuis `data/zones.geojson`.

## 1. Carte gratuite
La carte utilise Leaflet 1.9.4 et les tuiles OpenStreetMap. Aucun compte, aucune clé API et aucune facturation ne sont nécessaires.
Respectez la politique d'utilisation des tuiles OpenStreetMap pour une mise en production à fort trafic.

## 2. Vos données
Le fichier fourni contient les limites administratives d’imadas issues d’OpenStreetMap, avec les classes de risque et indicateurs de démonstration. Propriétés lues :
`nom_zone` (ou `code_zone`), `risque_inondation` (1–5), `risque_icu` (1–5), et optionnellement `typologie_urbaine`, `diagnostic`, `routes_exposees_km`, `enjeux_sensibles`, `residentiel_pct`, `lon`, `lat`.
Les zones sont reconnues par leur nom (ou code) : Enkhilet, Jaafar, Raoued Plage, Sidi Amor / Sebkha, Cité El Ghazala, Hessiane, Borj Touil. Leurs polygones suivent les relations administratives OSM indiquées dans le GeoJSON. Certaines appellations du projet sont des alias des noms OSM : Enkhilet → Nkhilet, Raoued Plage → Raoued, Sidi Amor / Sebkha → Sidi Bou Khtiwa, Cité El Ghazala → El Ghazela et Hessiane → El Medina El Fadhla (à confirmer). Ce sont des limites d’imadas réelles, pas nécessairement les limites propres à une étude ou à un quartier. Si le périmètre de l’étude diffère, remplacez-les par ses limites validées.
Les scores de risque, routes, équipements et résidentiel restent provisoires/mock. Gardez `meta.status` à `"seed"` jusqu’à validation de l’analyse; passez-le à `"final"` seulement après avoir remplacé ces valeurs par l’export QGIS validé.
Quand la météo est disponible, les couches Inondation, Îlots de chaleur et Multi-risques colorent les zones selon le niveau d’alerte calculé (Normal, jaune, orange ou rouge) : la carte reflète donc les conditions prévues et revient au vert lorsque le niveau est Normal. Les classes de susceptibilité restent conservées dans les données et les fiches de zone. Si la météo est indisponible, la carte revient aux classes provisoires ou aux tuiles SIG configurées; les classes seed ne constituent pas une carte de risque validée.
Les tableaux de bord et la liste des zones utilisent également les niveaux d’alerte calculés; quand la météo est indisponible, ils affichent « Météo indisponible » ou « — » au lieu de présenter les scores dynamiques comme normaux. Les indicateurs P1, routes et équipements restent des indicateurs SIG statiques.
La limite de la Sebkha Ariana est affichée séparément en bleu translucide, avec un contour noir, depuis la géométrie OSM `way/49730150` stockée dans `data/sebkha-ariana.geojson`. Elle est indicative et ne reçoit pas de classe de risque; source : © contributeurs OpenStreetMap, ODbL.

### Afficher les surfaces de risque sur le fond de carte
Le site affiche des surfaces SIG via des tuiles XYZ PNG transparentes exportées depuis QGIS. Préparez une couche inondation et une couche chaleur avec la symbologie de votre analyse. Dans QGIS, utilisez **Générer des tuiles XYZ (répertoire)**, avec l'emprise de Raoued, des tuiles PNG, et un système de coordonnées Web Mercator (EPSG:3857). Copiez les dossiers de sortie ici :

```text
data/tiles/flood/{z}/{x}/{y}.png
data/tiles/heat/{z}/{x}/{y}.png
```

Les pixels doivent déjà représenter les classes de risque validées (1 à 5) et l'extérieur de la zone doit être transparent (NoData transparent). Après avoir copié les tuiles, passez `RISK_TILES_ENABLED` à `true` dans `config.js`. En l’absence de météo, sélectionnez **Inondation** ou **Îlots de chaleur** pour superposer le raster au fond de rue; lorsque la météo est disponible, l’affichage dynamique des niveaux d’alerte prend la priorité pour distinguer Normal des alertes. Ne créez pas ces rasters à partir des classes indicatives de `zones.geojson`; utilisez les données SIG et la méthode validées de l'étude. Les tuiles ne sont pas incluses tant que les rasters source ne sont pas disponibles.

## 3. Tester en local
Le site doit être servi en HTTP (pas en `file://`) : `npx serve .` ou `python3 -m http.server 8080`, puis http://localhost:8080.

## 4. Mettre en ligne
Le site statique peut être déployé sur Netlify, Vercel ou GitHub Pages. Pour l'envoi Telegram, utilisez Netlify et définissez les variables d'environnement `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_KEY` : la fonction `netlify/functions/alert.js` envoie le message côté serveur.

### Notifications sur l'appareil
Dans **Météo & Alertes**, activez les notifications et autorisez-les dans le navigateur. Climatrix envoie alors les nouvelles alertes (escalade du niveau) comme notifications système et peut jouer un son lorsque le site est ouvert. L'accès aux notifications nécessite HTTPS en production (Vercel le fournit) et dépend des autorisations et réglages sonores du navigateur et de l'appareil. Les alertes ne sont pas envoyées lorsque le site est fermé ou que l'appareil est hors ligne ; les notifications push en arrière-plan nécessiteraient un service Web Push et un déclencheur serveur supplémentaires.

## 5. Alertes automatiques Netlify
Déployez les fonctions du dossier `netlify/functions`. Ajoutez `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_KEY`, `SITE_URL`, `LAT` et `LON` aux variables d'environnement Netlify. La fonction planifiée `monitor.js` vérifie les prévisions toutes les 30 minutes et envoie un message municipal uniquement lors d'un changement du niveau maximal. Avec `DRY_RUN=1`, les messages sont écrits dans les logs sans être envoyés.

## 6. Comptes, tableaux de bord et historique partagé
Créez un projet Supabase, activez l'authentification **Email/password** et configurez les URL de redirection autorisées pour votre adresse locale et votre site publié. Exécutez `supabase.sql`, puis renseignez `SUPABASE_URL` et la clé publique `SUPABASE_ANON_KEY` dans `config.js`. Les comptes peuvent s’inscrire et se connecter avec leur adresse e-mail et un mot de passe; selon les réglages Supabase, une confirmation par e-mail peut être requise.

Après connexion, le compte ouvre l’un des quatre tableaux de bord (Citoyen, Protection Civile, Société Civile, Municipalité). Le profil et le tableau de bord sont librement sélectionnables à l’inscription et dans le tableau de bord. Ce sont des **personas d’affichage**, pas des rôles d’autorisation : ne les utilisez pas pour protéger des données ou fonctions réservées à des agents. N’ajoutez jamais une clé Supabase `service_role` à `config.js`.

Sans configuration Supabase, l’inscription et la connexion sont indisponibles; l’historique local reste accessible sur cet appareil.

## 7. Photos des mesures d’adaptation
Les quatre visuels fournis par le propriétaire du site remplacent les illustrations précédentes : `flood-retention.jpg` (inondation, classes 4–5), `permeable-paving.jpg` (inondation, classe 3), `urban-trees.jpg` (îlots de chaleur, classes 4–5) et `agriculture.jpg` (préservation, classes 1–2). Ils sont illustratifs et ne représentent pas des sites vérifiés à Raoued. La source et la licence doivent être confirmées avant la publication.

## 8. Limites actuelles
- Le simulateur de crise affiche un bandeau « simulation » et préfixe les messages Telegram par `[SIMULATION]`.
- Les traductions complètes peuvent encore afficher du contenu de fiche ou d'alerte en français selon les clés disponibles.
- Open-Meteo : usage gratuit non commercial ; pour un usage commercial, prenez leur offre payante.
