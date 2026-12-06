# Climatrix — site web (WebGIS & SDSS)

Site statique (HTML/CSS/JS) : carte **Leaflet/OpenStreetMap gratuite**, météo **Open-Meteo en direct** (actualisée à chaque chargement, au retour sur l'onglet, et toutes les 10 minutes), zones lues depuis `data/zones.geojson`.

## 1. Carte gratuite
La carte utilise Leaflet 1.9.4 et les tuiles OpenStreetMap. Aucun compte, aucune clé API et aucune facturation ne sont nécessaires.
Respectez la politique d'utilisation des tuiles OpenStreetMap pour une mise en production à fort trafic.

## 2. Vos données
Le fichier fourni contient les six limites administratives terrestres issues d’OpenStreetMap, avec les classes de risque et indicateurs de démonstration. Le périmètre extérieur de Sebkha et les emplacements des sept libellés suivent la dernière carte de référence fournie, géoréférencée sur le fond OSM. Propriétés lues :
`nom_zone` (ou `code_zone`), `risque_inondation` (1–5), `risque_icu` (1–5), et optionnellement `typologie_urbaine`, `diagnostic`, `routes_exposees_km`, `enjeux_sensibles`, `residentiel_pct`, `lon`, `lat`.
Les six secteurs terrestres proviennent de leurs relations OSM; l’emprise extérieure de Sebkha est tracée depuis la carte de référence. Le plan d’eau est une couche distincte issue du polygone OSM `way/49730150` dans `data/sebkha-ariana.geojson`. Les libellés OSM et historiques restent acceptés comme alias lors de l’import GeoJSON.
Les scores de risque, routes, équipements et résidentiel restent provisoires/mock. Gardez `meta.status` à `"seed"` jusqu’à validation de l’analyse; passez-le à `"final"` seulement après avoir remplacé ces valeurs par l’export QGIS validé. Les graphiques d’actifs du SDSS restent masqués en statut `"seed"`; l’accueil, le tableau de bord et la matrice d’adaptation affichent un avertissement jusqu’à la validation des données. Le filtre SDSS porte sur le nombre indicatif d’équipements sensibles (`enjeux_sensibles`), pas sur un inventaire d’écoles.
La carte distingue maintenant **Alertes météo** et **Susceptibilité**. Les couleurs de susceptibilité et indicateurs en mode hors alerte sont provisoires; les scores météo restent un modèle de démonstration non calibré, alimenté par un seul point météo appliqué à toutes les zones. Ils ne représentent ni probabilités ni alertes officielles.
Les tableaux de bord et la liste des zones utilisent également les niveaux d’alerte calculés; quand la météo est indisponible, ils affichent « Météo indisponible » ou « — » au lieu de présenter les scores dynamiques comme normaux. Les indicateurs P1, routes et équipements restent des indicateurs SIG statiques.
Le plan d’eau de Sebkha Ariana provient du polygone OSM `way/49730150` stocké dans `data/sebkha-ariana.geojson`; il reste à son emplacement réel à l’intérieur du périmètre de référence. Source du fond et des secteurs terrestres : © contributeurs OpenStreetMap, ODbL.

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
Le site statique peut être déployé sur Netlify ou Vercel. Sur Vercel, l'envoi Telegram passe par `api/telegram-alert.js`; configurez `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` et `ALERT_KEY` dans les variables du projet. Les secrets ne sont pas inclus dans le navigateur. Sur Netlify, réglez `ALERT_ENDPOINT` dans `config.js` sur `/.netlify/functions/alert` et configurez les mêmes variables.

Pour les e-mails de simulation sur Vercel, `api/simulation-alert.js` envoie automatiquement un message `[SIMULATION]` une seule fois par scénario, dès qu’une simulation atteint un niveau d’alerte non normal. L’envoi est réservé aux opérateurs connectés, confirmés et présents dans `SIMULATION_ADMIN_EMAILS`; l’opérateur qui lance la simulation reçoit toujours l’e-mail (avec la mention qu’il l’a lancée); les autres destinataires doivent avoir confirmé leur adresse et activé l’option e-mail dans leur compte. Les courriels sont personnalisés selon le profil de chaque destinataire, classent les sept zones du risque le plus élevé au plus faible, présentent uniquement les mesures d’adaptation correspondant au type et au niveau de risque, et conservent le lien de retour au scénario. Aucun e-mail n’est envoyé sans les variables suivantes :

```text
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY     # secret Vercel uniquement; jamais dans config.js
SIMULATION_ADMIN_EMAILS       # adresses autorisées, séparées par des virgules
RESEND_API_KEY
EMAIL_FROM                    # adresse/domaine vérifié chez Resend
SITE_URL                      # URL HTTPS du site déployé
VAPID_PUBLIC_KEY
VAPID_PRIVATE_KEY             # secret Vercel uniquement
VAPID_SUBJECT                 # par exemple mailto:admin@example.com
```

Le bouton de réinitialisation, la fermeture du panneau de simulation et la fin (ou l’interruption) du scénario guidé rétablissent le dernier instantané météo en direct et demandent immédiatement une nouvelle mise à jour.

Configurez **Confirm email** dans Supabase Auth, vérifiez le domaine expéditeur chez Resend, puis redéployez après avoir enregistré les variables Vercel. L’API limite chaque scénario à 100 destinataires inscrits et consentants. Les personas restent des préférences d’affichage, pas des rôles d’autorisation; l’autorisation d’envoi vient uniquement de `SIMULATION_ADMIN_EMAILS`.

### Notifications sur l'appareil
Dans **Météo & Alertes**, les utilisateurs connectés et confirmés peuvent activer les notifications de l’appareil et les autoriser dans le navigateur. Les abonnements sont enregistrés dans `device_push_subscriptions` par `api/push-subscription.js`; exécutez `supabase.sql` pour créer cette table. Renseignez la clé publique VAPID correspondante dans `VAPID_PUBLIC_KEY` de `config.js`, et configurez la même clé publique ainsi que la clé privée et le sujet VAPID comme variables Vercel ci-dessus. Gardez la clé privée secrète.

Générez une paire de clés avec `node -e "console.log(require('web-push').generateVAPIDKeys())"`, puis copiez la clé publique aux deux emplacements et conservez la clé privée uniquement dans les variables Vercel.

Lorsqu’un opérateur autorisé démarre une simulation qui atteint un niveau d’alerte, l’API transmet aussi une notification Web Push aux appareils inscrits, même si leurs utilisateurs n’ont pas activé les e-mails de simulation. Le message indique explicitement qu’il s’agit d’une simulation, classe les zones et contient une mesure recommandée ainsi qu’un lien vers le scénario. L’expéditeur est exclu; l’envoi est limité à 500 appareils par simulation. Les e-mails restent soumis à leur propre consentement.

Le service worker peut afficher les notifications en arrière-plan, mais le son et les vibrations dépendent du navigateur, du système et des réglages de l’appareil. Aucun son n’est garanti lorsque l’appareil est fermé, silencieux, hors ligne ou en mode économie d’énergie. Les alertes météo en direct ne sont pas distribuées par Web Push.

Le cache hors ligne inclut les données GeoJSON, traductions et bibliothèques locales nécessaires à l’application; en cas d’absence réseau, seuls les chargements de page reçoivent le repli HTML, pas les requêtes de scripts ou de données.

## 5. Alertes automatiques Netlify
Déployez les fonctions du dossier `netlify/functions`. Ajoutez `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ALERT_KEY`, `SITE_URL`, `LAT` et `LON` aux variables d'environnement Netlify. La fonction planifiée `monitor.js` vérifie les prévisions toutes les 30 minutes et envoie un message municipal uniquement lors d'un changement du niveau maximal. Avec `DRY_RUN=1`, les messages sont écrits dans les logs sans être envoyés.

## 6. Comptes, tableaux de bord et historique partagé
Créez un projet Supabase, activez l'authentification **Email/password** et **Confirm email**, puis configurez les URL de redirection autorisées. Le projet actuel autorise déjà `http://localhost:3000/**`; après avoir choisi le domaine Vercel, définissez-le comme **Site URL** dans Supabase et ajoutez son URL HTTPS exacte à la liste des redirections. Exécutez `supabase.sql`, puis renseignez `SUPABASE_URL` et la clé publique `SUPABASE_ANON_KEY` dans `config.js`. Le site commence par une page de connexion/inscription et le contenu de l’application reste masqué tant qu’une session avec e-mail confirmé n’est pas établie.

Après connexion, le compte ouvre l’un des quatre tableaux de bord (Citoyen, Protection Civile, Société Civile, Municipalité). Le profil reste une **préférence d’affichage**, pas un rôle d’autorisation. Les utilisateurs peuvent renvoyer le courriel de confirmation et demander une réinitialisation de mot de passe. La préférence d’e-mail est désactivée par défaut; chaque utilisateur doit l’activer dans son compte. N’ajoutez jamais une clé Supabase `service_role` à `config.js`.

Les rapports initiaux non sourcés ne sont plus préchargés. Les nouveaux rapports exigent un nom de source et une URL HTTP(S), puis sont enregistrés localement sur l’appareil; ils ne sont pas soumis à l’historique partagé. La table Supabase est en lecture publique, sans droit d’écriture depuis le navigateur, jusqu’à la mise en place d’un flux de modération. Exécutez de nouveau `supabase.sql` pour retirer l’ancienne politique d’insertion trop permissive.

## 7. Photos des mesures d’adaptation
Les quatre visuels fournis par le propriétaire du site remplacent les illustrations précédentes : `flood-retention.jpg` (inondation, classes 4–5), `permeable-paving.jpg` (inondation, classe 3), `urban-trees.jpg` (îlots de chaleur, classes 4–5) et `agriculture.jpg` (préservation, classes 1–2). Le propriétaire confirme posséder les images ou disposer de l’autorisation de les publier. Elles sont illustratives et ne représentent pas des sites vérifiés à Raoued; ajoutez toute attribution exigée par une licence tierce.

## 8. Limites actuelles
- Les données de risque, inventaires et photos restent à vérifier avec des sources GIS et des licences confirmées avant tout usage opérationnel.
- Le Web Push des simulations exige la migration Supabase et la configuration des variables VAPID; le son reste soumis aux réglages de chaque appareil et n’est pas garanti.
- Open-Meteo : usage gratuit non commercial ; pour un usage commercial, prenez leur offre payante.
