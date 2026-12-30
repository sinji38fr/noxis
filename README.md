# Noxis

**Vos caméras. Vos archives.** · [English](README.en.md)

Application locale pour les NVR compatibles avec les interfaces NetSDK/KP2P implémentées ici. Mosaïque en direct, noms de caméras personnalisables, recherche des archives, lecture dans le navigateur, export MP4 H.264/H.265 avec audio, API et FTP virtuel en lecture seule.

## Démarrage Docker

```sh
cp .env.example .env
# Renseigner NVR_HOST, NVR_USERNAME, NVR_PASSWORD et FTP_PASSWORD dans .env.
docker compose up -d
```

Ouvrir **http://localhost:8787**. L’adresse du NVR et ses identifiants sont fournis par Compose : aucun écran de connexion n’est affiché quand ils sont configurés. L’image ne contient ni adresse réelle ni identifiant de NVR. Ne pas committer `.env`.

Image publique : `shinji38fr/noxis:latest` et `shinji38fr/noxis:1.1.0`.

## URI configurable et reverse proxy

`PUBLIC_URL` définit l’adresse complète de l’application et `BASE_PATH` son éventuel préfixe. Exemple dans `.env` :

```dotenv
PUBLIC_URL=https://maison.example/noxis/
BASE_PATH=/noxis
```

Le préfixe peut aussi être déduit de `PUBLIC_URL`. Laisser les deux valeurs vides pour un accès direct à la racine. Avec un préfixe, `GET /` répond `302` vers `<préfixe>/` : un contrôle HTTP (monitoring) découvre ainsi le préfixe, puis le nom et la version de l'application en JSON sur `<préfixe>/health` (même réponse sur `<préfixe>/healthz`). Sans préfixe, l'interface reste à la racine et l'identité est aussi annoncée sur `/noxis/health`. Les ressources, API, cookies, fichiers et flux utilisent tous ce préfixe. Avec un reverse proxy, **conserver le préfixe dans la requête transmise** : Noxis gère lui-même `/noxis/`. Le contrôle de santé Docker s’adapte au préfixe. Exemple Nginx :

```nginx
location /noxis/ {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_buffering off;
    proxy_read_timeout 2h;
}
```

Ne pas ajouter de `/` après le port de `proxy_pass`, afin de conserver le chemin. L’hôte de `PUBLIC_URL` est automatiquement autorisé ; les éventuels autres accès se configurent avec `ALLOWED_HOSTS`.

Le Compose fourni publie les ports uniquement sur la machine locale. Pour utiliser un autre PC du LAN, adapter les adresses de publication, `ALLOWED_HOSTS` et `FTP_PASV_ADDRESS` à l’adresse LAN du serveur Docker. Le navigateur n’a pas besoin de joindre directement le NVR : c’est le conteneur qui doit pouvoir atteindre son port HTTP et son port vidéo.

## Fonctionnalités

- **Direct** : jusqu’à quatre caméras simultanées pour identifier les canaux, H.264 ou H.265 décodé côté serveur, affichage JPEG à 5 images/s. Ce mode d’identification est sans audio. Les flux sont fermés en quittant la vue ou en masquant la page.
- **Archives** : date, horaires, canal, type d’événement, pagination et export CSV. « Tout ce jour » rassemble les résultats d’une journée.
- **Téléchargement de la sélection** : cocher les vidéos voulues puis « Télécharger la sélection (N) ». La case d’en-tête sélectionne uniquement la page affichée ; la sélection peut couvrir plusieurs pages. Aucun résultat non coché n’est ajouté à la file. Les MP4 sont préparés deux par deux, sans ZIP. Le navigateur propose un dossier lorsque cette fonction est disponible ; sinon, autoriser les téléchargements multiples. Garder la page ouverte pour l’enregistrement automatique des fichiers.
- **MP4** : les images H.264/H.265 sont copiées sans réencodage pour le téléchargement. L’audio G711A/G711U 8 kHz mono est converti en AAC. La lecture navigateur propose un extrait ; H.265 est alors converti en H.264 pour la compatibilité.
- **Téléchargements** : tâches avec progression, annulation et cache temporaire. Deux préparations simultanées, au plus une heure ou 1 Go de vidéo par extrait. Un export peut prendre approximativement la durée de lecture demandée ; sa progression reste visible. Le cache est supprimé après 30 minutes d’inactivité ou à l’arrêt du conteneur.
- **Informations** : consultation du NVR, sans modification de configuration.
- **Français/anglais** : sélecteur de langue ; langue et noms des caméras mémorisés uniquement dans le navigateur.

Les horaires sont affichés dans le fuseau du navigateur ; `TZ` règle le fuseau du service et les noms FTP. Le protocole du constructeur et le firmware peuvent avoir des conventions d’horaires différentes : comparer une plage connue avec l’interface d’origine avant une collecte importante.

## FTP virtuel : 30 jours, zéro scan initial

`ARCHIVE_DAYS=30` génère **30 dates virtuelles**, aujourd’hui compris, sans contacter le NVR. Chaque date est un seul dossier contenant les fichiers de **toutes les caméras** :

```text
/2026-01-31/
  Cam01_19-00-00_19-10-25_a1b2c3d4.mp4
  Cam02_19-03-12_19-08-40_b2c3d4e5.mp4
```

La liste des vidéos est demandée au NVR seulement quand un client ouvre un jour. Le MP4 est préparé lors du téléchargement, sans recopier tout le disque. Les identifiants FTP sont distincts de ceux du NVR. Aucun accès root, SSH, suppression, renommage ou téléversement sur le NVR.

Une plage de plus d’une heure est présentée en plusieurs fichiers consécutifs dont les noms indiquent leurs horaires réels ; aucune fin d’enregistrement n’est silencieusement supprimée.

Connexion FileZilla : protocole FTP, hôte du serveur Docker, port **2121**, mode passif, `FTP_USERNAME` et `FTP_PASSWORD`. Régler le délai d’inactivité suffisamment haut pour la préparation de longues archives. Les ports passifs **50000–50009** doivent être publiés. FTP est destiné au réseau local de confiance ; FTPS explicite est disponible avec `FTP_TLS_CERT` et `FTP_TLS_KEY` montés dans le conteneur.

Les fichiers virtuels annoncent une taille nulle avant leur génération : la taille finale dépend du MP4 et le serveur n’effectue aucun export pour répondre à un listing. La commande `SIZE` et la reprise partielle sont désactivées. Pour copier seulement les fichiers absents avec lftp :

```text
open -u noxis ftp://localhost:2121
# Saisir le mot de passe à l’invite, pas dans l’URL.
set net:timeout 2h
set net:max-retries 1
mirror --only-missing --parallel=1 --no-perms /2026-01-31 ./archives/2026-01-31
```

`--only-missing` conserve les fichiers déjà présents. N’utiliser ni `--delete`, ni `--continue`, ni les transferts segmentés sur les fichiers virtuels. Le comportement est incrémental par fichier, sans comparaison de blocs de type rsync. [Manuel lftp](https://lftp.yar.ru/lftp-man.html).

## Configuration

| Variable | Rôle |
|---|---|
| `NVR_HOST` | IP ou nom du NVR, fourni dans Compose |
| `NVR_HTTP_PORT` / `NVR_VIDEO_PORT` | Ports HTTP et WebSocket, défaut 80 / 10000 |
| `NVR_USERNAME` / `NVR_PASSWORD` | Identifiants injectés au conteneur, jamais renvoyés au navigateur |
| `NVR_PASSWORD_FILE` | Alternative : chemin vers un secret Docker ; prioritaire sur `NVR_PASSWORD` |
| `ARCHIVE_DAYS` | Nombre de dates virtuelles, de 1 à 3660 ; défaut 30 |
| `PUBLIC_URL` / `BASE_PATH` | URI publique complète et préfixe du reverse proxy, facultatifs |
| `NVR_CHANNELS` | Nombre de canaux interrogés/affichés ; défaut 4, optionnel pour une installation à 4 caméras |
| `FTP_ENABLED` | Active le FTP si `true` |
| `FTP_USERNAME` / `FTP_PASSWORD` | Compte FTP local séparé |
| `FTP_PASSWORD_FILE` | Alternative par secret Docker |
| `FTP_PASV_ADDRESS` | Adresse du serveur Docker annoncée au client FTP |
| `FTP_PASV_MIN` / `FTP_PASV_MAX` | Plage passive, défaut 50000–50009 ; adapter aussi les ports Compose |
| `NOXIS_API_TOKEN` | Jeton facultatif pour les clients API externes |
| `ALLOWED_HOSTS` | Noms/IP autorisés dans les requêtes HTTP à Noxis, séparés par des virgules |
| `TZ` | Fuseau du service, exemple Europe/Paris |

Pour un secret Docker, remplacer la ligne `NVR_PASSWORD` de Compose par `NVR_PASSWORD_FILE: /run/secrets/nvr_password`, déclarer le secret et le monter au service. Le fichier du secret doit rester hors du dépôt. Les credentials sont traités en mémoire ; les fichiers temporaires ne contiennent que les médias préparés.

## API et développement

Voir [API.md](API.md). Les appels du navigateur utilisent une session HTTP-only et une vérification d’origine. Les clients externes utilisent `Authorization: Bearer <NOXIS_API_TOKEN>` avec les identifiants NVR configurés côté service.

Avec Node.js 22+, FFmpeg et npm :

```sh
npm ci
npm test
npm start
```

Le serveur local écoute sur 127.0.0.1 ; Docker utilise 0.0.0.0 à l’intérieur du conteneur. `FFMPEG_PATH` peut désigner un exécutable FFmpeg installé. Aucun fichier du client propriétaire n’est requis au fonctionnement.

Noxis a une couche de protocole dédiée. La compatibilité n’est pas garantie avec tous les NVR, et aucune découverte ou commande de configuration destructive n’est implémentée. Les images privées, identifiants et captures de validation ne font pas partie du dépôt ni de l’image publique.

## Licence

Code Noxis : MIT. FFmpeg et les dépendances conservent leurs licences respectives ; FFmpeg est invoqué comme processus séparé. Sources : [FFmpeg](https://ffmpeg.org/), [ftp-srv](https://github.com/QuorumDMS/ftp-srv).

Les filtres Archives permettent de cocher plusieurs caméras. Les exports utilisent des noms lisibles comme `Cam02_2026-10-31_19-00-00_19-10-25.mp4` (fuseau `TZ`). Après une sauvegarde automatique dans le dossier choisi, Noxis affiche « Enregistré dans le dossier ». `EXPORT_CONCURRENCY=1` limite par défaut les préparations simultanées à une ; ce réglage est configurable de 1 à 8 dans Compose.


## Intégration Monitoring et ARCADIA (1.2)

Noxis fournit maintenant une photo JPEG unique par canal, un catalogue de caméras avec noms partagés et un contrat OpenAPI sur `/openapi.json`. Le jeton `NOXIS_MONITOR_TOKEN`, distinct de `NOXIS_API_TOKEN`, ne permet que la lecture de l’état et du catalogue. Monitoring peut consulter la file sans ouvrir de flux ni solliciter le NVR. Les derniers contacts du NVR sont horodatés ; `/healthz` reste un test du processus seul.

Compose monte le volume `noxis-data` dans `/data`. Les préparations interrompues sont reprises depuis leur début après redémarrage et les fichiers prêts sont récupérés tant que le cache n’a pas expiré. Garder ce volume et les mêmes paramètres NVR lors des mises à jour. `NOXIS_DATA_VOLUME` permet de nommer un autre volume. Les noms donnés aux caméras sont enregistrés côté serveur et deviennent utilisables par ARCADIA.

ARCADIA est responsable des permissions par utilisateur et par caméra ; son navigateur ne reçoit pas le jeton Noxis. Les archives passent directement de Noxis à ARCADIA, sans relais vidéo dans Monitoring. Le direct Noxis reste une vue JPEG sans audio ; les relais RTSP natifs existants conservent leur rôle. Les routes et paramètres sont décrits dans [API.md](API.md).

`ALLOWED_HOSTS` accepte des hôtes exacts, un préfixe IPv4 comme `192.168.*` ou `192.168.1.*`, et `*` pour accepter tout hôte valide. Exemple LAN : `localhost,127.0.0.1,noxis,192.168.*`. Ce réglage concerne l’en-tête HTTP Host ; il ne filtre pas les adresses des visiteurs et ne remplace pas l’authentification.

`FTP_PASV_ADDRESS` est l’adresse annoncée au client FTP pour sa connexion de données. Utiliser l’adresse LAN du serveur pour un client situé sur une autre machine. Les ports FTP doivent aussi être publiés sur une interface accessible à ce client ; le Compose par défaut reste lié à localhost.

## Détection de changement et d'objets (V1 + V2)

Noxis peut surveiller le flux secondaire de chaque caméra (2 images/seconde en
160×90 niveaux de gris) et signaler les mouvements à
[monitoring](https://github.com/sinji38fr/monitoring) via son API de rapport :
à la détection, un rapport `warn` avec image JPEG jointe (alerte Telegram
côté monitoring), puis un rapport `ok` au retour au calme. L'image jointe
vient d'un tampon circulaire en mémoire des images couleur du même flux
(640 px de large, quelques secondes) : elle montre la scène au moment du
mouvement, même si quelque chose passe vite, et la zone qui a bougé y est
entourée en rouge (`MOTION_ANNOTATE=false` pour désactiver le cadre). Si le
tampon est vide, une capture immédiate prend le relais. La détection de
changement et la détection d'objets sont **activées par défaut** : aucune
variable n'est nécessaire pour les allumer. Pour désactiver, mettre
`MOTION_ENABLED=false` (détection complète) ou
`MOTION_OBJECTS_ENABLED=false` (objets seulement, le changement reste
surveillé) dans Compose, puis recréer le conteneur. Réglages possibles :

```yaml
environment:
  MOTION_ENABLED: "true"
  MONITOR_REPORT_URL: http://monitoring:8080/monitoring/api/v1/report
  MOTION_CHANNELS: "1,2"     # vide = tous les canaux
  MOTION_SENSITIVITY: "1"    # % de pixels changés déclenchant l'alerte
  MOTION_COOLDOWN_S: "60"    # anti-spam et délai de retour au calme
  MOTION_ANNOTATE: "true"    # cadre rouge autour de la zone qui a bougé
  MOTION_OBJECTS_ENABLED: "true"  # V2 : identifier ce qui bouge (CPU, local)
  MOTION_OBJECT_CLASSES: ""       # vide = personne,voiture,vélo,moto,camion,bus,chien,chat
  MOTION_OBJECT_MIN_CONFIDENCE: "0.5"
  MOTION_OBJECT_FILTER: "true"    # défaut : pas d'alerte sans objet voulu ; false = alerter quand même
  MOTION_PERSON_MAX_RATIO: "1.5"  # boîte personne : largeur/hauteur maximal
  MOTION_PERSON_MAX_AREA: "0.70"  # boîte personne : surface relative maximale
  MOTION_PERSON_MIN_WIDTH: "20"   # boîte personne : largeur minimale, en pixels
  MOTION_PERSON_MIN_HEIGHT: "28"  # boîte personne : hauteur minimale, en pixels
  MOTION_JOURNAL_RETENTION_DAYS: "30"  # journal des détections : rétention en jours
  MOTION_JOURNAL_MAX_ENTRIES: "1000"   # journal : nombre maximal d'entrées
  SNOWDROP_URL: http://snowdrop:8790/snowdrop  # vide ou "off" = désactivé
  SNOWDROP_TIMEOUT_S: "10"        # attente max avant alerte sans enrichissement
```

### Zones de détection par caméra

Par défaut, les différences sont cherchées sur toute l'image. La section
« Zones de détection » de la page Direct permet de restreindre la recherche
par caméra : choisis la caméra, dessine un ou plusieurs rectangles sur son
image (souris ou tactile), nomme-les (« Portail », « Entrée »…), active ou
désactive chaque zone, puis « Enregistrer les zones ». Seules les
différences **dans les zones actives** comptent alors ; le pourcentage de
sensibilité (`MOTION_SENSITIVITY`) est calculé par rapport à la surface
des zones, pas de l'image entière, pour garder une sensibilité comparable
sur une petite zone. Sans zone active (aucune zone, ou toutes désactivées),
le comportement est inchangé : toute l'image. L'alerte et l'événement
récent nomment la zone qui a déclenché quand elle est déterminable
(`data.motion_zone` dans le rapport). Les zones sont en coordonnées
relatives, donc indépendantes de la résolution, et persistent dans
`<NOXIS_DATA_DIR>/motion-zones.json` comme les noms de caméras ; sans
`NOXIS_DATA_DIR`, elles vivent en mémoire et sont perdues au redémarrage
(l'interface le signale). API, même accès que l'interface :
`GET /api/motion/zones` et `POST /api/motion/zones`
(`{channel, zones: [{name, enabled, x, y, width, height}]}` en fractions
de l'image, 16 zones maximum par caméra). L'état par caméra, zones
comprises, est dans le panneau de détection et `GET /api/motion`.

### Tranches horaires par caméra et mode absence « Surveille tout »

Par défaut, chaque caméra supervise **toujours**. La section
« Supervision » de la page Direct permet, **par caméra**, de choisir
« Toujours » ou « Plage horaire » avec une heure de début et une heure
de fin (`HH:MM`, plage pouvant traverser minuit, par exemple
`22:00 → 06:00` pour la nuit ; début inclus, fin exclue, début et fin
différents), puis « Enregistrer ». Hors plage, la caméra est en pause :
ni alerte, ni événement récent, et le panneau de détection l'affiche
« Hors plage horaire » avec sa plage. Dans la plage, le comportement
est inchangé, zones de détection comprises.

Le gros bouton **« 🛡 Surveille tout (absence) »** programme une période
d'absence (date+heure de début et de fin) pendant laquelle **toutes**
les caméras supervisent 24 h/24, par-dessus leurs plages horaires.
L'état est affiché en évidence dans la page (programmé ou actif, avec
les dates), « Annuler l'absence » y met fin immédiatement, et après la
date de fin le retour aux plages par caméra est automatique, sans
action. Les heures des plages sont interprétées en **heure locale du
conteneur** : vérifier la variable `TZ` du compose
(`Europe/Paris` par défaut). Tranches et absence persistent dans
`<NOXIS_DATA_DIR>/motion-supervision.json` ; sans `NOXIS_DATA_DIR`,
mémoire seule perdue au redémarrage (l'interface le signale). API, même
accès que l'interface : `GET /api/motion/supervision` (état complet) et
`POST /api/motion/supervision`, soit `{channel, schedule}` avec
`schedule` = `{mode: "always"}` ou `{mode: "range", start: "22:00",
end: "06:00"}`, soit `{absence: {start, end}}` en dates ISO ou
`{absence: null}` pour annuler. L'état est aussi dans
`GET /api/motion` (`supervision` global et par caméra, avec
`supervised` et `absenceForced`).

Sauf si `MOTION_OBJECTS_ENABLED=false`, l'image de l'événement est analysée
localement par YOLOX-Tiny (Megvii, licence Apache-2.0, poids COCO
téléchargés au build de l'image avec vérification d'intégrité, inférence
CPU via ONNX Runtime, uniquement sur événement, jamais en continu). Le
rapport nomme alors l'objet principal et sa confiance (« Personne détectée
— Portail », confiance 92 %), `data.objects` contient toutes les détections
(classe, confiance, boîte) et le cadre rouge entoure l'objet détecté plutôt
que la zone de mouvement. Le filtrage strict est **activé par défaut** (`MOTION_OBJECT_FILTER=true`
ou variable absente) : si aucun objet voulu n'est reconnu, aucune alerte
n'est envoyée et aucun événement récent n'est créé. Avec
`MOTION_OBJECT_FILTER=false` explicite, l'alerte part quand même avec
« Objet non identifié », mais un événement sans zone détectée n'est
**jamais** proposé dans les événements récents à enrôler : sans boîte
d'objet, rien ne doit entrer dans l'apprentissage. Une boîte
« personne » géométriquement invraisemblable — immense, très large et
basse, ou minuscule — est écartée des objets voulus (raison dans
`data.rejected_objects`) : ni alerte comme personne, ni proposition
d'enrôlement. Seuils réglables par `MOTION_PERSON_MAX_RATIO`
(défaut 1,5, une personne assise passe), `MOTION_PERSON_MAX_AREA`
(défaut 0,70), `MOTION_PERSON_MIN_WIDTH` et
`MOTION_PERSON_MIN_HEIGHT` (défauts 20 et 28 pixels). Si le modèle échoue, repli automatique sur l'alerte
mouvement V1 : aucune alerte n'est perdue. L'état du modèle (chargé ou non,
dernier objet, erreur) est visible dans le panneau de la page Direct et
dans `GET /api/motion`.

Si [Snowdrop](https://github.com/sinji38fr/snowdrop), le service local
d'analyse d'images, est joignable, l'image de l'événement (non annotée)
lui est aussi envoyée avant le rapport : l'alerte nomme alors l'entité
connue reconnue (« Olivier — Portail ») et inclut sa description libre,
avec `data.snowdrop` (description, entités, tags, temps d'analyse) dans le
rapport. `SNOWDROP_URL` est l'URL de base de Snowdrop, préfixe inclus : noxis
appelle `{SNOWDROP_URL}/analyze`. Par défaut
`http://snowdrop:8790/snowdrop`, ce qui ne marche que si les deux
conteneurs partagent le même réseau Docker. **Si Snowdrop tourne sur un
autre serveur que noxis — le cas habituel, Snowdrop sur le serveur GPU —
il faut régler `SNOWDROP_URL` sur l'adresse LAN de ce serveur, préfixe
compris**, par exemple `SNOWDROP_URL=http://192.168.1.50:8790/snowdrop`
(adresse fixe ou nom DNS local du serveur GPU, port 8790 publié par son
compose).
Vide ou `off` désactive l'appel. Snowdrop absent, en erreur ou trop lent
(`SNOWDROP_TIMEOUT_S`, 10 s par défaut) ne bloque ni ne perd jamais
l'alerte : le rapport part comme avant, et l'erreur est visible dans le
panneau de détection et `GET /api/motion` (`snowdrop`, `lastSnowdrop`).

### Enrôlement assisté des entités connues

Chaque événement de mouvement **avec une zone d'objet détectée** est
conservé dans la section « Événements récents » de la page Direct
(20 derniers, image non annotée, heure, caméra, objet principal, entité
reconnue et description Snowdrop). Un mouvement sans boîte détectée
n'y apparaît jamais, même avec `MOTION_OBJECT_FILTER=false` : il peut
déclencher une alerte, mais il n'est pas proposé à l'apprentissage.
Les anciens événements sans zone sont aussi écartés au chargement.
Depuis cette section, tu confirmes qui est sur l'image : choix d'une
entité existante de Snowdrop, ou nouvelle entité (nom libre + type :
personne, véhicule, animal, autre), puis « Enrôler cette image ». L'image
part alors chez Snowdrop comme photo de référence
(`POST {SNOWDROP_URL}/known/<slug>`), avec la boîte de l'objet détecté :
Snowdrop recadre sur la personne, le véhicule ou l'animal et ne mémorise
que ce recadrage, pas l'image complète ni son décor. Les vignettes de la
section « Entités connues Snowdrop » montrent donc ce qui est réellement
mémorisé, avec un badge « recadrage » ou « image entière — à
ré-enrôler » pour les anciennes références pleine image, à supprimer et
ré-enrôler. « Ignorer » retire l'événement sans rien enrôler. **Rien n'est
jamais enrôlé sans ta confirmation** : pas d'auto-apprentissage, une
erreur ne peut pas s'auto-renforcer. Un événement enrôlé est marqué comme
tel et ne peut pas l'être deux fois ; si Snowdrop est injoignable,
l'événement reste en attente.

Les événements survivent aux redémarrages si `NOXIS_DATA_DIR` est
configuré (images et index dans `<NOXIS_DATA_DIR>/motion-events/`,
20 maximum, les plus anciens sont supprimés) ; sinon ils vivent en
mémoire. Si `SNOWDROP_URL` est vide ou `off`, la section l'explique et
l'enrôlement est indisponible, le reste de la page fonctionne normalement.
L'accès est celui de l'interface noxis (session ou jeton API), sans
nouveau jeton. API correspondante : `GET /api/motion/events`,
`GET /api/motion/events/<id>/image`,
`POST /api/motion/events/<id>/enroll` (`{slug}` ou `{name, kind}`),
`POST /api/motion/events/<id>/ignore`.

### Statuts MediaMTX (optionnel)

Si un MediaMTX externe sert les flux, épinglez son image à
`bluenviron/mediamtx:1.22.1` et renseignez `MEDIAMTX_API_URL` (API de
contrôle, ex. `http://mediamtx:9997`) et `MEDIAMTX_PATH_TEMPLATE`
(défaut `camera-{channel}`). La vue santé affiche alors, par caméra, le
nombre de lecteurs du chemin et l'état d'enregistrement renvoyés par
MediaMTX (`GET /v3/paths/list`, champs `readerCount` et `recording`
depuis la 1.22 ; la 1.22.1 corrige un crash WebRTC audio). MediaMTX
injoignable, chemin absent ou non configuré : état inconnu explicite,
jamais de valeur devinée. Aucun réglage de flux ni de détection n'est
modifié ; lecture seule, réseau local uniquement.

## Journal des détections par classe

Chaque épisode de mouvement confirmé et analysé est aussi inscrit dans la
section « Journal des détections par classe » de la page Direct : heure,
caméra, zone éventuelle, classes détectées avec confiance, image de
l'événement et résultat de l'alerte — envoyée, filtrée par le filtrage
strict, ou échec d'envoi avec sa raison quand elle est connue. Un mouvement
sans objet détecté y figure honnêtement en « aucun objet », y compris
quand le filtrage strict a empêché l'alerte : c'est ce qui permet de
décider du filtrage sur des chiffres. Le résumé compte les détections
**par jour et par classe**, avec totaux et filtre par caméra ; les entrées
récentes montrent l'image. Le journal observe seulement : **les alertes et
le filtrage strict (activé par défaut) sont inchangés**, et hors plage de
supervision aucun épisode n'est journalisé, comme avant. Rétention bornée :
`MOTION_JOURNAL_RETENTION_DAYS` jours (défaut 30) et
`MOTION_JOURNAL_MAX_ENTRIES` entrées (défaut 1000), images des entrées
expirées supprimées. Index et images vivent dans
`<NOXIS_DATA_DIR>/motion-journal/` si `NOXIS_DATA_DIR` est configuré, sinon
en mémoire seulement (l'interface le signale) ; rien ne sort du réseau
local. API, même accès authentifié que l'interface :
`GET /api/motion/journal?days=30&channel=2&limit=50` (résumé `byDay`,
`totals`, `alerts`, entrées récentes) et
`GET /api/motion/journal/<id>/image`.

La section « Entités connues Snowdrop » de la même page liste chaque
entité avec les vignettes de ses images de référence
(`GET {SNOWDROP_URL}/known/<slug>/images`). Une référence de mauvaise
qualité qui provoque des confusions (par exemple être reconnu comme
quelqu'un d'autre) se supprime d'un clic, après confirmation :
noxis appelle `DELETE {SNOWDROP_URL}/known/<slug>/images/<fichier>` et
Snowdrop recharge ses entités. API correspondante :
`GET /api/motion/known/<slug>/images`,
`GET /api/motion/known/<slug>/images/<fichier>`,
`POST /api/motion/known/<slug>/images/<fichier>/delete`, avec le même
accès authentifié et une validation anti-traversée du slug et du nom de
fichier. Si `SNOWDROP_URL` est vide ou `off`, la section l'explique et
rien n'est appelé.

L'état de la détection (activée ou non, scan en cours par caméra, dernier
mouvement, dernier rapport envoyé) est visible sur la page Direct de
l'interface web et via `GET /api/motion` (authentifié comme le reste de
l'interface) ; si elle est désactivée, la page le dit explicitement.

Le mouvement doit être confirmé sur deux images consécutives ; une bascule
globale de l'image (jour/nuit infrarouge) est ignorée, et le cadre rouge
n'est pas dessiné si la zone couvre presque toute l'image. Limites V1 :
pleine image, pas de zones de détection, image jointe en 640 px de large
(résolution du tampon, pas celle du flux principal). La reconnaissance
d'entités connues passe par Snowdrop (ci-dessus), pas par noxis lui-même. Aucun jeton n'est
envoyé : l'API de rapport est pensée pour le réseau local.
