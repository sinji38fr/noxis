const $=id=>document.getElementById(id);
const BASE_PATH=document.querySelector('meta[name="noxis-base"]')?.content||'';
const endpoint=route=>BASE_PATH+route;
const text={
fr:{tagline:'Vos caméras. Vos archives.',live:'Direct',archives:'Archives',exports:'Téléchargements',settings:'Informations',local:'Sur votre réseau',logout:'Déconnexion',connect:'Connexion au NVR',username:'Utilisateur',password:'Mot de passe',liveEyebrow:'CHAQUE CAMÉRA À SA PLACE',liveTitle:'Votre regard, en direct.',liveSubtitle:'Repérez les canaux et donnez un nom à chaque caméra.',startAll:'Tout afficher',stopAll:'Tout arrêter',liveNote:'Vue d’identification en direct à 5 images/s, sans audio. Les téléchargements d’archives conservent leur piste audio.',archivesEyebrow:'LES INSTANTS QUI COMPTENT',archivesTitle:'Retrouvez vos enregistrements.',browseDay:'Tout ce jour',date:'Date',from:'De',until:'À',camera:'Caméra',events:'Événements',continuous:'Continu',motion:'Mouvement',alarm:'Alarme',manual:'Manuel',search:'Rechercher',recordings:'Enregistrements',csv:'Exporter CSV',event:'Événement',start:'Début',end:'Fin',duration:'Durée',actions:'Actions',noRecords:'Choisissez une date et lancez une recherche.',pageSize:'Lignes par page',exportsTitle:'Vos fichiers, prêts à partir.',exportsSubtitle:'MP4 avec audio. Vidéo d’origine conservée à l’export ; adaptation H.264 pour la lecture dans le navigateur.',exportsEmpty:'Aucun téléchargement préparé pour le moment.',settingsTitle:'Votre installation Noxis.',settingsSubtitle:'Informations en lecture seule. La configuration reste dans Docker Compose.',refresh:'Actualiser',device:'NVR',details:'Données techniques',virtualFtp:'FTP virtuel des archives',ftpDescription:'Un dossier par jour, toutes les caméras réunies. Les dates sont calculées sans scan du NVR. La liste des vidéos est demandée à l’ouverture d’un jour.',ftpHint:'Port 2121 · lecture seule · fichiers créés à la demande · lftp mirror --only-missing --parallel=1',footer:'Lecture seule du NVR · Aucun accès root · Aucun envoi de vidéos sur Internet',recordedArchive:'ENREGISTREMENT ARCHIVÉ',offset:'Commencer après (secondes)',seconds:'Durée (secondes)',formatNote:'MP4 H.264 ou H.265, avec audio si présent. Jusqu’à 1 heure ou 1 Go de vidéo par extrait.',close:'Fermer',prepare:'Préparer le fichier',play:'Lire',download:'Télécharger',connecting:'Connexion…',connected:'Connecté',disconnected:'Non connecté',allCameras:'Toutes les caméras',show:'Afficher',stop:'Arrêter',idle:'Direct arrêté',opening:'Ouverture du flux…',liveError:'Direct indisponible. Réessayez ou consultez les informations du NVR.',retry:'Réessayer',searching:'Recherche…',found:'enregistrement(s) trouvé(s)',emptyResult:'Aucun enregistrement pour ces filtres.',page:'Page',history:'jours d’historique configurés',capturing:'Récupération de l’archive',assembling:'Préparation du MP4',ready:'Prêt',error:'Échec',cancelled:'Annulé',cancel:'Annuler',preparing:'Préparation en cours',preview:'Lire un extrait',loading:'Chargement…',audio:'Audio inclus',noAudio:'Sans piste audio',browserReady:'Version navigateur',original:'Vidéo originale',host:'Adresse du NVR',channels:'Nombre de caméras',historyLabel:'Historique virtuel',ftpEnabled:'FTP activé',yes:'Oui',no:'Non',infoFailed:'Les informations du NVR sont indisponibles.',exportStarted:'Préparation lancée. Suivez la progression dans Téléchargements.',loginFailed:'Connexion refusée. Vérifiez les identifiants du NVR dans votre configuration.',networkError:'Connexion à Noxis interrompue.',exportFailed:'La préparation vidéo a échoué.',sessionExpired:'La session a expiré. Reconnectez-vous.',busy:'La file de préparations est pleine.',outsideHistory:'Cette date est hors de la période ARCHIVE_DAYS configurée.',liveBusy:'Trop de caméras ouvertes simultanément.',invalidRange:'Vérifiez la plage et la durée choisies.',namesHint:'Renommer cette caméra',previewNote:'Un extrait de 30 secondes est proposé pour identifier rapidement l’enregistrement.'},
en:{tagline:'Your cameras. Your recordings.',live:'Live view',archives:'Recordings',exports:'Downloads',settings:'Information',local:'On your network',logout:'Sign out',connect:'Connect to NVR',username:'Username',password:'Password',liveEyebrow:'A PLACE FOR EVERY CAMERA',liveTitle:'A clear view. Right now.',liveSubtitle:'Identify each channel and give every camera a name.',startAll:'Show all',stopAll:'Stop all',liveNote:'Live identification view at 5 fps, without sound. Archive downloads preserve their audio track.',archivesEyebrow:'THE MOMENTS THAT MATTER',archivesTitle:'Find your recordings.',browseDay:'Browse this day',date:'Date',from:'From',until:'To',camera:'Camera',events:'Events',continuous:'Continuous',motion:'Motion',alarm:'Alarm',manual:'Manual',search:'Search',recordings:'Recordings',csv:'Export CSV',event:'Event',start:'Start',end:'End',duration:'Duration',actions:'Actions',noRecords:'Choose a date and search your recordings.',pageSize:'Rows per page',exportsTitle:'Your files, ready to go.',exportsSubtitle:'MP4 with audio. Original video is copied for downloads; browser playback can use H.264 conversion.',exportsEmpty:'No downloads prepared yet.',settingsTitle:'Your Noxis installation.',settingsSubtitle:'Read-only information. Configuration lives in Docker Compose.',refresh:'Refresh',device:'NVR',details:'Technical details',virtualFtp:'Virtual archive FTP',ftpDescription:'One folder per day, with all cameras together. Dates are generated without scanning the NVR. Video listings are queried when a day is opened.',ftpHint:'Port 2121 · read only · on-demand files · lftp mirror --only-missing --parallel=1',footer:'Read-only NVR access · No root login · No video uploaded to the Internet',recordedArchive:'RECORDED ARCHIVE',offset:'Start after (seconds)',seconds:'Duration (seconds)',formatNote:'H.264 or H.265 MP4, with audio when available. Up to 1 hour or 1 GB of video per export.',close:'Close',prepare:'Prepare file',play:'Play',download:'Download',connecting:'Connecting…',connected:'Connected',disconnected:'Disconnected',allCameras:'All cameras',show:'Show',stop:'Stop',idle:'Live view stopped',opening:'Opening stream…',liveError:'Live view unavailable. Try again or check NVR information.',retry:'Try again',searching:'Searching…',found:'recording(s) found',emptyResult:'No recordings match these filters.',page:'Page',history:'configured days of history',capturing:'Retrieving archive',assembling:'Preparing MP4',ready:'Ready',error:'Failed',cancelled:'Cancelled',cancel:'Cancel',preparing:'Preparing',preview:'Play an excerpt',loading:'Loading…',audio:'Audio included',noAudio:'No audio track',browserReady:'Browser version',original:'Original video',host:'NVR address',channels:'Camera count',historyLabel:'Virtual history',ftpEnabled:'FTP enabled',yes:'Yes',no:'No',infoFailed:'NVR information is unavailable.',exportStarted:'Preparation started. Track its progress in Downloads.',loginFailed:'Login failed. Check your NVR credentials in the configuration.',networkError:'The connection to Noxis was interrupted.',exportFailed:'Video preparation failed.',sessionExpired:'Your session has expired. Please reconnect.',busy:'The export queue is full.',outsideHistory:'This date is outside the configured ARCHIVE_DAYS range.',liveBusy:'Too many live cameras are open.',invalidRange:'Check the selected range and duration.',namesHint:'Rename this camera',previewNote:'A 30-second excerpt is suggested to quickly identify the recording.'}
};
Object.assign(text.fr,{queued:'En attente',downloadSelection:'Télécharger la sélection',clearSelection:'Vider la sélection',selectPage:'Cocher la page affichée',selectRecording:'Sélectionner l’enregistrement',multipleDownloads:'Le navigateur peut demander l’autorisation de télécharger plusieurs fichiers.',busy:'La file de préparation est pleine.',batchStarted:'vidéo(s) sélectionnée(s) ajoutée(s) à la file',savingFailed:'Le fichier n’a pas pu être enregistré dans le dossier choisi.'});
Object.assign(text.en,{queued:'Queued',downloadSelection:'Download selected',clearSelection:'Clear selection',selectPage:'Select the displayed page',selectRecording:'Select recording',multipleDownloads:'Your browser may ask permission to download multiple files.',busy:'The export queue is full.',batchStarted:'selected recording(s) added to the queue',savingFailed:'The file could not be saved to the selected folder.'});
Object.assign(text.fr,{motionTitle:'Détection de mouvement',motionOn:'Activée',motionOff:'Désactivée',motionOffHint:'La détection est désactivée (MOTION_ENABLED=false) : aucune alerte ne sera envoyée. Pour l’activer, retire cette variable du compose de noxis ou mets-la à true, puis recrée le conteneur.',motionNotConfigured:'Activée, mais scan non démarré : les identifiants NVR ne sont pas configurés dans le compose.',motionNotRunning:'Activée, mais scan non démarré.',motionScanning:'Scan en cours',motionStarting:'Démarrage du scan…',motionReconnecting:'Reconnexion au flux…',motionAlert:'Mouvement détecté',motionCalm:'Calme',motionLastFrame:'dernière image',motionLastMotion:'dernier mouvement',motionNever:'jamais',motionAgo:'il y a',motionSeconds:'s',motionMinutes:'min',motionReportOk:'dernier rapport envoyé',motionReportError:'échec du dernier rapport',motionNoReport:'aucun rapport envoyé pour l’instant',motionSensitivity:'sensibilité',motionCooldown:'anti-spam',motionObjects:'objets',motionObjectsOff:'désactivée',motionObjectsLoaded:'modèle chargé',motionObjectsNotLoaded:'modèle pas encore chargé',motionObjectsError:'erreur modèle',motionLastObject:'dernier objet',motionFilterOn:'filtrage strict activé (pas d’alerte sans objet voulu)',motionFilterOff:'filtrage strict désactivé (alerte même sans objet, mais aucun enrôlement sans zone)',motionSnowdrop:'Snowdrop',motionSnowdropOff:'désactivé',motionSnowdropOk:'dernier appel OK',motionSnowdropError:'dernier appel en erreur',motionSnowdropNever:'aucun appel pour l’instant',motionSnowdropKnown:'reconnu'});
Object.assign(text.en,{motionTitle:'Motion detection',motionOn:'Enabled',motionOff:'Disabled',motionOffHint:'Detection is disabled (MOTION_ENABLED=false): no alert will be sent. To enable it, remove that variable from the noxis compose file or set it to true, then recreate the container.',motionNotConfigured:'Enabled, but scanning not started: NVR credentials are not configured in the compose file.',motionNotRunning:'Enabled, but scanning not started.',motionScanning:'Scanning',motionStarting:'Starting scan…',motionReconnecting:'Reconnecting to stream…',motionAlert:'Motion detected',motionCalm:'Calm',motionLastFrame:'last frame',motionLastMotion:'last motion',motionNever:'never',motionAgo:'',motionSeconds:'s ago',motionMinutes:'min ago',motionReportOk:'last report sent',motionReportError:'last report failed',motionNoReport:'no report sent yet',motionSensitivity:'sensitivity',motionCooldown:'cooldown',motionObjects:'objects',motionObjectsOff:'disabled',motionObjectsLoaded:'model loaded',motionObjectsNotLoaded:'model not loaded yet',motionObjectsError:'model error',motionLastObject:'last object'});
Object.assign(text.fr,{eventsTitle:'Événements récents',eventsHint:'Confirme qui est sur l’image pour alimenter les entités connues de Snowdrop. Rien n’est enrôlé sans ta confirmation.',eventsEmpty:'Aucun événement récent pour l’instant.',eventsSnowdropOff:'Snowdrop n’est pas configurée (SNOWDROP_URL vide ou off) : l’enrôlement est indisponible, les événements restent affichés.',eventsEntitiesError:'Entités Snowdrop injoignables',eventKnown:'Reconnu',eventUnknown:'Personne inconnue',eventObject:'Objet',eventExisting:'Entité existante',eventNew:'Nouvelle entité…',eventName:'Nom',eventKind:'Type',eventKindPerson:'personne',eventKindVehicle:'véhicule',eventKindAnimal:'animal',eventKindOther:'autre',eventEnroll:'Enrôler cette image',eventIgnore:'Ignorer',eventCrop:'Cadre rouge : zone mémorisée à l’enrôlement',eventNoBox:'Aucune zone détectée : non proposé à l’apprentissage',eventEnrolled:'Enrôlé comme',eventEnrolling:'Enrôlement…',eventRefs:'référence(s)'});
Object.assign(text.en,{eventsTitle:'Recent events',eventsHint:'Confirm who is in the picture to feed Snowdrop known entities. Nothing is enrolled without your confirmation.',eventsEmpty:'No recent event yet.',eventsSnowdropOff:'Snowdrop is not configured (SNOWDROP_URL empty or off): enrollment is unavailable, events are still shown.',eventsEntitiesError:'Snowdrop entities unreachable',eventKnown:'Recognized',eventUnknown:'Unknown person',eventObject:'Object',eventExisting:'Existing entity',eventNew:'New entity…',eventName:'Name',eventKind:'Kind',eventKindPerson:'person',eventKindVehicle:'vehicle',eventKindAnimal:'animal',eventKindOther:'other',eventEnroll:'Enroll this image',eventIgnore:'Ignore',eventCrop:'Red frame: area stored when enrolling',eventNoBox:'No detected area: not offered for enrollment',eventEnrolled:'Enrolled as',eventEnrolling:'Enrolling…',eventRefs:'reference(s)',motionFilterOn:'strict filter on (no alert without a wanted object)',motionFilterOff:'strict filter off (alert even without an object, but no enrollment without an area)',motionSnowdrop:'Snowdrop',motionSnowdropOff:'disabled',motionSnowdropOk:'last call OK',motionSnowdropError:'last call failed',motionSnowdropNever:'no call yet',motionSnowdropKnown:'recognized'});
Object.assign(text.fr,{knownTitle:'Entités connues Snowdrop',knownHint:'Images de référence utilisées pour reconnaître chaque entité. Supprime celles de mauvaise qualité qui provoquent des confusions.',knownEmpty:'Aucune entité connue pour l’instant.',knownNoImages:'Aucune image de référence.',knownSnowdropOff:'Snowdrop n’est pas configurée (SNOWDROP_URL vide ou off) : les images de référence sont indisponibles.',knownImagesError:'Images de référence injoignables',knownDelete:'Supprimer',knownDeleting:'Suppression…',knownDeleted:'Image de référence supprimée',knownDeleteConfirm:'Supprimer définitivement cette image de référence ?',knownCropped:'recadrage',knownFull:'image entière — à ré-enrôler'});
Object.assign(text.en,{knownTitle:'Snowdrop known entities',knownHint:'Reference images used to recognize each entity. Delete poor-quality ones that cause mix-ups.',knownEmpty:'No known entity yet.',knownNoImages:'No reference image.',knownSnowdropOff:'Snowdrop is not configured (SNOWDROP_URL empty or off): reference images are unavailable.',knownImagesError:'Reference images unreachable',knownDelete:'Delete',knownDeleting:'Deleting…',knownDeleted:'Reference image deleted',knownDeleteConfirm:'Permanently delete this reference image?',knownCropped:'crop',knownFull:'full image — re-enroll'});
Object.assign(text.fr,{journalTitle:'Journal des détections par classe',journalHint:'Chaque épisode de mouvement analysé est compté ici, alerte envoyée ou filtrée, pour décider du filtrage sur des chiffres. Les alertes ne changent pas.',journalPeriod:'Période (jours)',journalEmpty:'Aucune détection journalisée sur la période.',journalNotPersistent:'Attention : NOXIS_DATA_DIR n’est pas configuré, le journal sera perdu au redémarrage.',journalDay:'Jour',journalEntries:'Épisodes',journalTotal:'Total',journalAllCameras:'Toutes les caméras',journalNone:'aucun objet',journalSent:'alerte envoyée',journalFiltered:'alerte filtrée',journalFailed:'échec d’envoi',journalRecent:'Entrées récentes',journalRetention:'rétention',journalDaysUnit:'jours'});
Object.assign(text.en,{journalTitle:'Detection journal by class',journalHint:'Every analysed motion episode is counted here, whether the alert was sent or filtered, so filtering can be decided from numbers. Alerts are unchanged.',journalPeriod:'Period (days)',journalEmpty:'No journalled detection in this period.',journalNotPersistent:'Warning: NOXIS_DATA_DIR is not configured, the journal will be lost on restart.',journalDay:'Day',journalEntries:'Episodes',journalTotal:'Total',journalAllCameras:'All cameras',journalNone:'no object',journalSent:'alert sent',journalFiltered:'alert filtered',journalFailed:'send failed',journalRecent:'Recent entries',journalRetention:'retention',journalDaysUnit:'days'});
Object.assign(text.fr,{zonesTitle:'Zones de détection',zonesHint:'Dessine un ou plusieurs rectangles sur l’image de la caméra : seules les différences dans les zones actives déclenchent une alerte. Sans zone active, toute l’image est surveillée. Le pourcentage est calculé sur la surface des zones.',zonesRefresh:'Nouvelle image',zonesSave:'Enregistrer les zones',zonesSaved:'Zones enregistrées',zonesNone:'Aucune zone sur cette caméra : toute l’image est surveillée. Dessine un rectangle sur l’image pour en créer une.',zonesFullImage:'toute l’image',zonesActive:'zone(s) active(s)',zonesName:'Nom de la zone',zonesEnabled:'Active',zonesDelete:'Supprimer',zonesLoadingImage:'Chargement de l’image…',zonesImageError:'Image de la caméra indisponible.',zonesNotPersistent:'Attention : NOXIS_DATA_DIR n’est pas configuré, les zones seront perdues au redémarrage.',zonesDrawHint:'Glisse sur l’image pour dessiner une zone.',eventZone:'Zone'});
Object.assign(text.en,{zonesTitle:'Detection zones',zonesHint:'Draw one or more rectangles on the camera image: only differences inside active zones trigger an alert. With no active zone, the whole image is watched. The percentage is computed over the zone area.',zonesRefresh:'New image',zonesSave:'Save zones',zonesSaved:'Zones saved',zonesNone:'No zone on this camera: the whole image is watched. Draw a rectangle on the image to create one.',zonesFullImage:'whole image',zonesActive:'active zone(s)',zonesName:'Zone name',zonesEnabled:'Active',zonesDelete:'Delete',zonesLoadingImage:'Loading image…',zonesImageError:'Camera image unavailable.',zonesNotPersistent:'Warning: NOXIS_DATA_DIR is not configured, zones will be lost on restart.',zonesDrawHint:'Drag on the image to draw a zone.',eventZone:'Zone'});
Object.assign(text.fr,{supervisionTitle:'Supervision : tranches horaires et absence',supervisionHint:'Par caméra : « Toujours » (défaut) ou une plage horaire de supervision, par exemple 22:00 → 06:00 pour la nuit. Hors plage, la caméra ne déclenche ni alerte ni événement. Les heures sont celles du serveur noxis (TZ).',supervisionAlways:'Toujours',supervisionRange:'Plage horaire',supervisionFrom:'De',supervisionUntil:'À',supervisionSave:'Enregistrer',supervisionSaved:'Supervision enregistrée',supervisionOffHours:'hors plage horaire',supervisionInRange:'dans la plage',supervisionNotPersistent:'Attention : NOXIS_DATA_DIR n’est pas configuré, les tranches horaires et l’absence seront perdues au redémarrage.',absenceOn:'🛡 Surveille tout (absence)',absenceOff:'Annuler l’absence',absenceFrom:'Absent du',absenceUntil:'au',absenceActive:'🛡 Mode absence ACTIF : toutes les caméras supervisent 24 h/24',absenceScheduled:'🛡 Mode absence programmé : toutes les caméras superviseront 24 h/24',absenceNone:'Mode absence inactif : chaque caméra suit sa tranche horaire.',absenceUntilLabel:'jusqu’au',absenceFromLabel:'du',absenceToLabel:'au',absenceSaved:'Mode absence enregistré',absenceCancelled:'Mode absence annulé',absenceBadge:'ABSENCE',motionOffHours:'Hors plage horaire'});
Object.assign(text.en,{supervisionTitle:'Supervision: time ranges and away mode',supervisionHint:'Per camera: “Always” (default) or a supervision time range, for example 22:00 → 06:00 for the night. Outside the range, the camera triggers neither alert nor event. Times are the noxis server times (TZ).',supervisionAlways:'Always',supervisionRange:'Time range',supervisionFrom:'From',supervisionUntil:'To',supervisionSave:'Save',supervisionSaved:'Supervision saved',supervisionOffHours:'outside time range',supervisionInRange:'in range',supervisionNotPersistent:'Warning: NOXIS_DATA_DIR is not configured, time ranges and away mode will be lost on restart.',absenceOn:'🛡 Watch everything (away)',absenceOff:'Cancel away mode',absenceFrom:'Away from',absenceUntil:'to',absenceActive:'🛡 Away mode ACTIVE: every camera watches 24/7',absenceScheduled:'🛡 Away mode scheduled: every camera will watch 24/7',absenceNone:'Away mode off: each camera follows its time range.',absenceUntilLabel:'until',absenceFromLabel:'from',absenceToLabel:'to',absenceSaved:'Away mode saved',absenceCancelled:'Away mode cancelled',absenceBadge:'AWAY',motionOffHours:'Outside time range'});
let lang=localStorage.getItem('noxis-language')||'fr';if(!text[lang])lang='fr';
const t=key=>text[lang][key]||key;
let selectedCameras=null;
let cfg=null,connected=false,view='live',rows=[],total=0,page=1,lastQuery=null,querying=false,selected=null,preview=false,polling=false;
const liveStreams=new Map(),jobs=new Map(),selection=new Map();let names={};
const errorKeys={LOGIN_REQUIRED:'sessionExpired',NVR_AUTH:'loginFailed',NVR_UNREACHABLE:'networkError',NVR_SEARCH:'infoFailed',DATE_RANGE:'outsideHistory',EXPORT_BUSY:'busy',LIVE_BUSY:'liveBusy',EXPORT_RANGE:'invalidRange'};
function notice(message,success=false){$('notice').textContent=message;$('notice').className=success?'success':'';$('notice').hidden=!message;}
async function api(route,body){let response;try{response=await fetch(endpoint(route),body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-Noxis-Client':'1'},body:JSON.stringify(body)});}catch{throw Object.assign(new Error(t('networkError')),{code:'NETWORK'});}const value=await response.json();if(!response.ok)throw Object.assign(new Error(errorKeys[value.code]?t(errorKeys[value.code]):value.error||t('exportFailed')),{code:value.code,status:response.status});return value;}
function translate(){document.documentElement.lang=lang;$('language').value=lang;document.querySelectorAll('[data-i18n]').forEach(el=>el.textContent=t(el.dataset.i18n));$('page-heading').textContent=t(view);$('connection').textContent=t(connected?'connected':'disconnected');$('connection').className='status'+(connected?' ok':'');if(cfg)$('history-description').textContent=`${cfg.archiveDays} ${t('history')}`;renderRecords();renderJobs();renderMotion();renderEvents(true);renderJournal(true);renderKnown(true);renderZones();renderSupervision();if(cfg){renderCameraFilters();document.querySelectorAll('.live-toggle').forEach(b=>b.textContent=t(liveStreams.has(Number(b.dataset.channel))?'stop':'show'));document.querySelectorAll('.camera-state').forEach(el=>{if(!liveStreams.has(Number(el.dataset.channel)))el.querySelector('span').textContent=t('idle');});}}
$('language').addEventListener('change',()=>{lang=$('language').value;localStorage.setItem('noxis-language',lang);translate();});
async function syncCameraNames(){const data=await api('/api/cameras');for(const camera of data.cameras){if(names[camera.channel]&&camera.name==='Camera '+camera.channel)await api('/api/cameras/'+camera.channel,{name:names[camera.channel]});else if(camera.name!=='Camera '+camera.channel)names[camera.channel]=camera.name;}document.querySelectorAll('.camera').forEach(card=>card.querySelector('input').value=cameraName(Number(card.dataset.channel)));renderCameraFilters();}
function cameraName(channel){return names[channel]||`${t('camera')} ${channel}`;}
$('language').addEventListener('change',()=>{document.querySelectorAll('.camera').forEach(card=>{const channel=Number(card.dataset.channel);const input=card.querySelector('input');if(!names[channel])input.value=cameraName(channel);input.setAttribute('aria-label',t('namesHint')+' '+channel);});});
function renderCameraFilters(){
 if(!selectedCameras)selectedCameras=new Set(Array.from({length:cfg.channels},(_,i)=>i+1));
 const container=$('camera-filter');container.replaceChildren();
 const add=(title,channel)=>{const label=document.createElement('label');label.className='chip';const input=document.createElement('input');input.type='checkbox';input.checked=channel===0?selectedCameras.size===cfg.channels:selectedCameras.has(channel);if(channel===0)input.indeterminate=selectedCameras.size>0&&selectedCameras.size<cfg.channels;const span=document.createElement('span');span.textContent=title;input.addEventListener('change',()=>{if(channel===0)selectedCameras=new Set(input.checked?Array.from({length:cfg.channels},(_,i)=>i+1):[]);else if(input.checked)selectedCameras.add(channel);else selectedCameras.delete(channel);renderCameraFilters();});label.append(input,span);container.append(label);};
 add(t('allCameras'),0);for(let i=1;i<=cfg.channels;i++)add(cameraName(i),i);
}
function createCameras(){
 $('camera-grid').replaceChildren();for(let channel=1;channel<=cfg.channels;channel++){
  const card=document.createElement('article');card.className='camera';
  card.innerHTML=`<div class="camera-header"><input class="camera-name" maxlength="60"><span class="channel-number">CH ${String(channel).padStart(2,'0')}</span></div><div class="camera-picture"><canvas></canvas><div class="camera-state"><strong>◉</strong><span></span></div></div><div class="camera-footer"><span class="live-time">H.264 / H.265</span><span class="badge motion-badge" hidden></span><button class="live-toggle secondary" type="button"></button></div>`;
  const name=card.querySelector('input');name.value=cameraName(channel);name.setAttribute('aria-label',t('namesHint')+' '+channel);name.addEventListener('change',async()=>{try{const camera=await api('/api/cameras/'+channel,{name:name.value.trim().slice(0,60)});names[channel]=camera.name;localStorage.setItem('noxis-names:'+cfg.host,JSON.stringify(names));renderCameraFilters();renderRecords();}catch(error){notice(error.message);name.value=cameraName(channel);}});
  const button=card.querySelector('button');button.dataset.channel=channel;button.textContent=t('show');button.addEventListener('click',()=>liveStreams.has(channel)?stopLive(channel):startLive(channel));card.dataset.channel=channel;const state=card.querySelector('.camera-state');state.dataset.channel=channel;state.querySelector('span').textContent=t('idle');$('camera-grid').append(card);
 }
}
function stopLive(channel){liveStreams.get(channel)?.abort();liveStreams.delete(channel);const card=document.querySelector(`article[data-channel="${channel}"]`);if(card){card.querySelector('button').textContent=t('show');card.querySelector('.camera-state').hidden=false;card.querySelector('.camera-state span').textContent=t('idle');card.querySelector('.live-time').textContent='H.264 / H.265';}}
function stopAll(){for(const channel of [...liveStreams.keys()])stopLive(channel);}
async function startLive(channel){
 if(!connected||liveStreams.has(channel))return;if(liveStreams.size>=4){notice(t('liveBusy'));return;}const controller=new AbortController();liveStreams.set(channel,controller);const card=document.querySelector(`article[data-channel="${channel}"]`),canvas=card.querySelector('canvas'),state=card.querySelector('.camera-state');state.hidden=false;state.querySelector('span').textContent=t('opening');card.querySelector('button').textContent=t('stop');
 try{const response=await fetch(endpoint('/api/live'),{method:'POST',headers:{'Content-Type':'application/json','X-Noxis-Client':'1'},body:JSON.stringify({channel,stream:1}),signal:controller.signal});if(!response.ok){const e=await response.json();throw new Error(e.error);}const reader=response.body.getReader();let buffer=new Uint8Array(0),images=0;
  while(!controller.signal.aborted){const part=await reader.read();if(part.done)break;const joined=new Uint8Array(buffer.length+part.value.length);joined.set(buffer);joined.set(part.value,buffer.length);buffer=joined;if(buffer.length>8*1024*1024)throw new Error('Invalid image stream');
   let start=-1,end=-1;for(let i=0;i+1<buffer.length;i++){if(start<0&&buffer[i]===255&&buffer[i+1]===216)start=i;if(start>=0&&buffer[i]===255&&buffer[i+1]===217){end=i+2;break;}}
   while(start>=0&&end>start){const bytes=buffer.slice(start,end);buffer=buffer.slice(end);const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));canvas.width=image.width;canvas.height=image.height;canvas.getContext('2d').drawImage(image,0,0);image.close();images++;state.hidden=true;card.querySelector('.live-time').textContent=new Date().toLocaleTimeString(lang==='fr'?'fr-FR':'en-GB');start=-1;end=-1;for(let i=0;i+1<buffer.length;i++){if(start<0&&buffer[i]===255&&buffer[i+1]===216)start=i;if(start>=0&&buffer[i]===255&&buffer[i+1]===217){end=i+2;break;}}}
  }if(!controller.signal.aborted)throw new Error(images?'Stream stopped':'No video');
 }catch(error){if(error.name!=='AbortError'){state.hidden=false;state.querySelector('span').textContent=t('liveError');card.querySelector('button').textContent=t('retry');}}finally{if(liveStreams.get(channel)===controller)liveStreams.delete(channel);}
}
$('start-all').addEventListener('click',()=>{for(let i=1;i<=Math.min(cfg.channels,4);i++)startLive(i);});$('stop-all').addEventListener('click',stopAll);
function setView(name){if(view==='live'&&name!=='live')stopAll();view=name;document.querySelectorAll('.view').forEach(el=>el.hidden=el.id!=='view-'+name);document.querySelectorAll('[data-view]').forEach(el=>el.classList.toggle('active',el.dataset.view===name));$('page-heading').textContent=t(name);if(name==='settings')loadInfo();if(name==='exports')renderJobs();}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>setView(b.dataset.view)));
async function login(body={}){const state=await api('/api/session',body);connected=true;await syncCameraNames();$('password').value='';$('login').hidden=true;$('application').hidden=false;$('logout').hidden=state.configured;translate();notice('');restoreJobs();startMotionPolling();}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();try{await login({username:$('username').value,password:$('password').value});}catch(error){notice(error.message);}});
$('logout').addEventListener('click',async()=>{stopAll();try{await api('/api/logout',{});}catch{}connected=false;motionData=null;zonesData=null;zonesDrafts={};supervisionData=null;supervisionDrafts={};eventsData=null;eventsSignature='';journalData=null;journalSignature='';knownData=null;knownSignature='';knownEntitiesSignature='';renderMotion();renderEvents(true);renderKnown(true);$('application').hidden=true;$('login').hidden=false;translate();});
function timeValue(value){return value.length===5?value+':00':value;}
function query(p=1){return {Channel:Array.from({length:cfg.channels},(_,i)=>selectedCameras.has(i+1)?'True':'False'),Type:[...document.querySelectorAll('[name=event]')].map(e=>e.checked?'True':'False'),Date:$('date').value,BeginTime:timeValue($('from').value),EndTime:timeValue($('until').value),PageSize:Number($('page-size').value),CurrentPage:p,Reload:'True'};}
async function search(q=query()){if(querying)return;if(!q.Channel.includes('True')){notice(lang==='fr'?'Choisissez au moins une caméra.':'Choose at least one camera.');return;}querying=true;$('search-button').disabled=true;notice(t('searching'));try{const data=await api('/api/search',q);rows=data.rows;total=data.total;page=data.page;lastQuery=q;renderRecords();notice(`${total} ${t('found')}`,true);}catch(error){notice(error.message);}finally{querying=false;$('search-button').disabled=false;}}
$('search-form').addEventListener('submit',e=>{e.preventDefault();search();});$('browse-day').addEventListener('click',async()=>{if(querying)return;querying=true;notice(t('searching'));try{const data=await api('/api/recordings?date='+encodeURIComponent($('date').value));rows=data.rows;total=rows.length;page=1;lastQuery=null;renderRecords();notice(`${total} ${t('found')}`,true);}catch(e){notice(e.message);}finally{querying=false;}});
$('previous').addEventListener('click',()=>{if(lastQuery&&page>1)search({...lastQuery,CurrentPage:page-1});});$('next').addEventListener('click',()=>{if(lastQuery)search({...lastQuery,CurrentPage:page+1});});$('page-size').addEventListener('change',()=>search());
const stamp=seconds=>new Date(seconds*1000).toLocaleString(lang==='fr'?'fr-FR':'en-GB');
const duration=seconds=>`${Math.floor(seconds/3600)}:${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(Math.floor(seconds)%60).padStart(2,'0')}`;
const eventName=value=>t(({1:'continuous',2:'motion',4:'alarm',8:'manual'})[value]||'event');
function renderRecords(){if(!$('records'))return;$('records').replaceChildren();$('record-count').textContent=total;$('empty').hidden=rows.length>0;$('empty').textContent=t(total?'emptyResult':'noRecords');$('csv').disabled=!rows.length;$('page-label').textContent=`${t('page')} ${page} / ${lastQuery?Math.max(1,Math.ceil(total/lastQuery.PageSize)):1}`;$('previous').disabled=!lastQuery||page<=1;$('next').disabled=!lastQuery||page*lastQuery.PageSize>=total;
 for(const row of rows){const tr=document.createElement('tr');const checkCell=document.createElement('td'),check=document.createElement('input');check.type='checkbox';check.checked=selection.has(row.id);check.setAttribute('aria-label',t('selectRecording')+' '+cameraName(row.channel)+' '+stamp(row.start));check.addEventListener('change',()=>{if(check.checked)selection.set(row.id,row);else selection.delete(row.id);updateSelection();});checkCell.append(check);tr.append(checkCell);for(const value of [cameraName(row.channel),eventName(row.type),stamp(row.start),stamp(row.end),duration(row.end-row.start)]){const td=document.createElement('td');td.textContent=value;tr.append(td);}const td=document.createElement('td');for(const kind of ['play','download']){const b=document.createElement('button');b.className=kind==='play'?'secondary':'';b.textContent=(kind==='play'?'▷ ':'↓ ')+t(kind);b.addEventListener('click',()=>openExport(row,kind==='play'));td.append(b);}tr.append(td);$('records').append(tr);}updateSelection();}
$('csv').addEventListener('click',()=>{const quote=v=>'"'+String(v).replaceAll('"','""')+'"';const values=[[t('camera'),t('event'),t('start'),t('end'),t('duration')],...rows.map(r=>[cameraName(r.channel),eventName(r.type),stamp(r.start),stamp(r.end),duration(r.end-r.start)])];const url=URL.createObjectURL(new Blob(['\ufeff'+values.map(row=>row.map(quote).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='noxis-recordings.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
function openExport(record,play){selected=record;preview=play;$('export-title').textContent=t(play?'preview':'download');$('export-caption').textContent=`${cameraName(record.channel)} · ${stamp(record.start)} · ${duration(record.end-record.start)}`;$('offset').value=0;$('offset').max=record.end-record.start-1;$('seconds').max=Math.min(3600,record.end-record.start);$('seconds').value=Math.min(play?30:3600,record.end-record.start);$('export-dialog').showModal();}
$('close-dialog').addEventListener('click',()=>$('export-dialog').close());$('offset').addEventListener('input',()=>{if(!selected)return;const max=Math.max(1,Math.min(3600,selected.end-selected.start-Number($('offset').value)));$('seconds').max=max;if(Number($('seconds').value)>max)$('seconds').value=max;});
$('export-form').addEventListener('submit',async e=>{e.preventDefault();$('prepare-button').disabled=true;try{const job=await api('/api/exports',{recordId:selected.id,offset:Number($('offset').value),duration:Number($('seconds').value),browser:preview});jobs.set(job.id,{...job,channel:selected.channel,start:selected.start+Number($('offset').value),autoPlay:preview});storeJobs();$('export-dialog').close();notice(t('exportStarted'),true);setView('exports');renderJobs();pollJobs();}catch(error){notice(error.message);}finally{$('prepare-button').disabled=false;}});
function storeJobs(){}
function restoreJobs(){jobs.clear();pollJobs();}
function playJob(job){$('player-title').textContent=`${cameraName(job.channel)} · ${stamp(job.start)}`;$('archive-player').src=endpoint(`/api/exports/${job.id}/file?inline=1`);$('player-dialog').showModal();$('archive-player').play().catch(()=>{});}
$('close-player').addEventListener('click',()=>{$('archive-player').pause();$('archive-player').removeAttribute('src');$('archive-player').load();$('player-dialog').close();});$('player-dialog').addEventListener('cancel',()=>$('archive-player').pause());
function renderJobs(){$('export-list').replaceChildren();$('exports-empty').hidden=jobs.size>0;for(const job of [...jobs.values()].reverse().slice(0,200)){
 const card=document.createElement('article');card.className='card export-card';const heading=document.createElement('div');heading.className='export-title';const title=document.createElement('h3');title.textContent=`${cameraName(job.channel)} · ${stamp(job.start)}`;const badge=document.createElement('span');badge.className='badge';badge.textContent=t(job.state);heading.append(title,badge);card.append(heading);const meta=document.createElement('div');meta.className='export-meta';meta.textContent=job.state==='error'?(job.error||t('exportFailed')):job.state==='ready'?`${job.codec||''} · ${t(job.hasAudio?'audio':'noAudio')} · ${((job.size||0)/1048576).toFixed(1)} MB · ${t(job.browser?'browserReady':'original')}`:t(job.state);card.append(meta);const progress=document.createElement('progress');progress.max=100;progress.value=job.progress||0;card.append(progress);const actions=document.createElement('div');actions.className='export-actions';
 if(job.state==='ready'){const download=document.createElement('button');download.textContent=job.saved?(lang==='fr'?'✓ Enregistré dans le dossier':'✓ Saved to folder'):'↓ '+t('download');download.disabled=!!job.saved;if(job.saved)download.title=job.directory?.name||'';download.addEventListener('click',()=>{const a=document.createElement('a');a.href=endpoint(`/api/exports/${job.id}/file`);a.download=job.filename;a.click();});actions.append(download);if(job.browser||job.codec==='H264'){const play=document.createElement('button');play.className='secondary';play.textContent='▷ '+t('play');play.addEventListener('click',()=>playJob(job));actions.append(play);}}
 if(['queued','capturing','assembling'].includes(job.state)){const cancel=document.createElement('button');cancel.className='secondary';cancel.textContent=t('cancel');cancel.addEventListener('click',async()=>{try{await api(`/api/exports/${job.id}/cancel`,{});}catch(e){notice(e.message);}});actions.append(cancel);}card.append(actions);$('export-list').append(card);
 }}
async function pollJobs(){if(polling)return;polling=true;try{let active;do{active=false;const data=await api('/api/exports');const present=new Set();for(const update of data.jobs){present.add(update.id);const job={...jobs.get(update.id),...update};jobs.set(job.id,job);if(['queued','capturing','assembling'].includes(job.state))active=true;if(job.state==='ready'&&job.autoPlay){job.autoPlay=false;playJob(job);}if(job.state==='ready'&&job.autoSave){job.autoSave=false;try{job.saved=await savePreparedFile(job);}catch(error){notice(error.message);}}}for(const id of jobs.keys())if(!present.has(id))jobs.delete(id);renderJobs();if(active)await new Promise(r=>setTimeout(r,2000));}while(active&&connected);}catch(error){notice(error.message);}finally{polling=false;}}
async function loadInfo(){if(!connected)return;try{const data=await api('/api/info');$('device-info').replaceChildren();for(const [key,value]of [['host',data.host],['channels',data.channels],['historyLabel',`${data.archiveDays} ${lang==='fr'?'jours':'days'}`],['ftpEnabled',t(cfg.ftpEnabled?'yes':'no')]]){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=t(key);dd.textContent=value;$('device-info').append(dt,dd);}$('device-json').textContent=JSON.stringify({device:data.device,time:data.time},null,2);$('ftp-example').textContent=`/${cfg.dates[0]}/\n  Cam01_${cfg.dates[0]}_19-00-00_19-10-25_xxxxxxxx.mp4\n  Cam02_${cfg.dates[0]}_19-02-00_19-15-00_xxxxxxxx.mp4`;}catch(e){notice(e.message);}}
$('refresh-info').addEventListener('click',loadInfo);
let motionData=null,motionTimer=null;
function ago(iso){if(!iso)return t('motionNever');const seconds=Math.max(0,Math.round((Date.now()-Date.parse(iso))/1000));if(seconds<90)return `${t('motionAgo')} ${seconds} ${t('motionSeconds')}`.trim();return `${t('motionAgo')} ${Math.round(seconds/60)} ${t('motionMinutes')}`.trim();}
function motionBadge(channelState){if(!motionData?.enabled)return null;if(!channelState)return null;const labels={scanning:'motionScanning',starting:'motionStarting',reconnecting:'motionReconnecting',alert:'motionAlert',stopped:'motionNotRunning',disabled:'motionOff',offhours:'motionOffHours'};return {label:t(labels[channelState.state]||'motionCalm'),className:'badge motion-badge motion-'+channelState.state};}
function renderMotion(){
 const panel=$('motion-panel');if(!panel)return;const global=$('motion-global'),details=$('motion-details');
 document.querySelectorAll('.motion-badge').forEach(badge=>{badge.hidden=true;});
 if(!motionData){global.textContent='…';details.replaceChildren();return;}
 global.textContent=t(motionData.enabled?'motionOn':'motionOff');global.className='badge motion-global '+(motionData.enabled?(motionData.running?'motion-scanning':'motion-reconnecting'):'motion-disabled');
 details.replaceChildren();
 const line=textContent=>{const p=document.createElement('p');p.className='motion-line';p.textContent=textContent;details.append(p);return p;};
 if(!motionData.enabled){line(t('motionOffHint'));return;}
 if(!motionData.running){line(t(motionData.configured?'motionNotRunning':'motionNotConfigured'));return;}
 line(`${t('motionSensitivity')} ${motionData.sensitivity} % · ${t('motionCooldown')} ${motionData.cooldownS} s`);
 if(motionData.objects){const o=motionData.objects;const last=o.lastDetection?.objects?.length?` · ${t('motionLastObject')} : ${o.lastDetection.objects.map(x=>x.label+' '+Math.round(x.confidence*100)+' %').join(', ')} (${ago(o.lastDetection.at)})`:'';
  line(`${t('motionObjects')} : ${o.enabled?(o.loaded?t('motionObjectsLoaded'):t('motionObjectsNotLoaded'))+' · '+o.classes.join(', '):t('motionObjectsOff')} · ${t(o.filter?'motionFilterOn':'motionFilterOff')}${o.lastError?' · '+t('motionObjectsError')+' : '+o.lastError:''}${last}`);}
 if(motionData.snowdrop){const sd=motionData.snowdrop;const last=sd.last?`${sd.last.ok?t('motionSnowdropOk'):t('motionSnowdropError')} (${ago(sd.last.at)}${sd.last.known?.length?', '+t('motionSnowdropKnown')+' : '+sd.last.known.join(', '):''}${sd.last.error?', '+sd.last.error:''})`:t('motionSnowdropNever');
  line(`${t('motionSnowdrop')} : ${sd.enabled?sd.url+' · '+last:t('motionSnowdropOff')}`);}
 if(motionData.supervision?.absence){const a=motionData.supervision.absence;
  line(`${t(a.active?'absenceActive':'absenceScheduled')} (${t('absenceFromLabel')} ${new Date(a.start).toLocaleString(lang==='fr'?'fr-FR':'en-GB')} ${t('absenceToLabel')} ${new Date(a.end).toLocaleString(lang==='fr'?'fr-FR':'en-GB')})`);}
 updateAbsenceStatus();
 for(const channelState of motionData.channels){
  const badge=motionBadge(channelState);
  const report=channelState.lastReport?`${channelState.lastReport.ok?t('motionReportOk'):t('motionReportError')} (${channelState.lastReport.status}, ${ago(channelState.lastReport.at)}${channelState.lastReport.error?', '+channelState.lastReport.error:''})`:t('motionNoReport');
  const motion=channelState.lastMotionAt?`${t('motionLastMotion')} ${ago(channelState.lastMotionAt)}${channelState.lastMotionPct!=null?' ('+channelState.lastMotionPct+' %)':''}`:t('motionCalm');
  const activeZones=(channelState.zones||[]).filter(z=>z.enabled);
  const zonesSummary=activeZones.length?`${activeZones.length} ${t('zonesActive')}${activeZones.some(z=>z.name)?' ('+activeZones.map(z=>z.name).filter(Boolean).join(', ')+')':''}`:t('zonesFullImage');
  const sup=channelState.supervision;
  const supSummary=sup?.mode==='range'?` · ${sup.start} → ${sup.end} (${t(sup.supervised?'supervisionInRange':'supervisionOffHours')})`:'';
  const mx=channelState.mediamtx;
  const mxSummary=mx?(mx.state==='ok'?` · ${mx.readerCount} ${t('mediamtxReaders')} · ${t(mx.recording?'mediamtxRecording':'mediamtxNotRecording')}`:` · ${t(mx.reason==='not_configured'?'mediamtxNotConfigured':'mediamtxUnknown')}`):'';
  line(`${cameraName(channelState.channel)} — ${badge.label}${supSummary}${mxSummary} · ${zonesSummary} · ${t('motionLastFrame')} ${ago(channelState.lastFrameAt)} · ${motion} · ${report}${channelState.lastObject?.objects?.length?' · '+channelState.lastObject.objects.map(x=>x.label).join(', '):''}${channelState.lastError?' · '+channelState.lastError:''}`);
  const card=document.querySelector(`article[data-channel="${channelState.channel}"] .motion-badge`);
  if(card){card.textContent=badge.label;card.className=badge.className;card.hidden=false;}
 }
}
async function pollMotion(){if(!connected)return;try{motionData=await api('/api/motion');}catch{motionData=null;}renderMotion();pollEvents();}
let eventsData=null,eventsSignature='';let journalData=null,journalSignature='';
async function pollEvents(){if(!connected)return;try{eventsData=await api('/api/motion/events');}catch{eventsData=null;}renderEvents();syncKnown();pollJournal();}
async function pollJournal(){if(!connected)return;const channel=$('journal-camera')?.value||'';const days=$('journal-days')?.value||'30';try{journalData=await api(`/api/motion/journal?days=${encodeURIComponent(days)}&limit=20${channel?`&channel=${encodeURIComponent(channel)}`:''}`);}catch{journalData=null;}renderJournal();}
// Entités connues et leurs images de référence : section séparée des
// événements récents, re-rendue indépendamment pour ne jamais écraser un
// formulaire d'enrôlement en cours de saisie. Les listes d'images ne sont
// rechargées que si les entités ont changé (ou après une suppression).
let knownData=null,knownSignature='',knownEntitiesSignature='',knownLoading=false;
function knownEntitiesKey(){
 if(!eventsData)return '';
 return JSON.stringify({enabled:eventsData.snowdropEnabled,error:eventsData.entitiesError||null,
  entities:(eventsData.entities||[]).map(e=>[e.slug,e.name,e.kind,e.references])});
}
async function syncKnown(force=false){
 if(!connected||!eventsData)return;
 const key=knownEntitiesKey();
 if(!force&&key===knownEntitiesSignature)return;
 if(knownLoading&&!force)return;
 knownEntitiesSignature=key;knownLoading=true;
 try{
  if(!eventsData.snowdropEnabled){knownData={snowdropEnabled:false,entities:[]};renderKnown();return;}
  const entities=await Promise.all((eventsData.entities||[]).map(async entity=>{
   try{
    const data=await api(`/api/motion/known/${encodeURIComponent(entity.slug)}/images`);
    return {...entity,images:data.images||[],imagesError:null};
   }catch(error){return {...entity,images:[],imagesError:error.message};}
  }));
  knownData={snowdropEnabled:true,entities,entitiesError:eventsData.entitiesError||null};
 }finally{knownLoading=false;renderKnown();}
}
function renderKnown(force=false){
 const list=$('known-list');if(!list)return;
 const signature=JSON.stringify(knownData)+lang;
 if(!force&&signature===knownSignature)return;
 knownSignature=signature;
 list.replaceChildren();
 const line=(textContent,className)=>{const p=document.createElement('p');p.className=className||'motion-line';p.textContent=textContent;list.append(p);return p;};
 if(!knownData){line('…');return;}
 line(t('knownHint'));
 if(!knownData.snowdropEnabled){line(t('knownSnowdropOff'));return;}
 if(knownData.entitiesError)line(`${t('eventsEntitiesError')} : ${knownData.entitiesError}`,'motion-line event-error');
 if(!knownData.entities.length){line(t('knownEmpty'));return;}
 for(const entity of knownData.entities){
  const block=document.createElement('div');block.className='known-entity';
  const heading=document.createElement('p');heading.className='event-meta';
  heading.textContent=`${entity.name} (${entity.kind}, ${entity.images?.length??entity.references} ${t('eventRefs')})`;
  block.append(heading);
  if(entity.imagesError){
   const error=document.createElement('p');error.className='motion-line event-error';
   error.textContent=`${t('knownImagesError')} : ${entity.imagesError}`;block.append(error);
  }else if(!entity.images.length){
   const empty=document.createElement('p');empty.className='motion-line';
   empty.textContent=t('knownNoImages');block.append(empty);
  }else{
   const grid=document.createElement('div');grid.className='known-grid';
   for(const image of entity.images){
    const card=document.createElement('figure');card.className='known-card';
    const img=document.createElement('img');img.className='known-thumb';img.loading='lazy';
    img.src=endpoint(`/api/motion/known/${encodeURIComponent(entity.slug)}/images/${encodeURIComponent(image.file)}`);
    img.alt=`${entity.name} — ${image.file}`;
    const caption=document.createElement('figcaption');
    const when=image.modified_at?new Date(image.modified_at).toLocaleString(lang==='fr'?'fr-FR':'en-GB'):'';
    const size=image.size!=null?`${Math.max(1,Math.round(image.size/1024))} Ko`:'';
    const badge=image.cropped===true?t('knownCropped'):t('knownFull');
    caption.textContent=[badge,image.file,when,size].filter(Boolean).join(' · ');
    caption.title=caption.textContent;
    const feedback=document.createElement('p');feedback.className='motion-line event-error';feedback.hidden=true;
    const button=document.createElement('button');button.type='button';button.className='secondary known-delete';
    button.textContent=t('knownDelete');
    button.setAttribute('aria-label',`${t('knownDelete')} ${image.file} (${entity.name})`);
    button.addEventListener('click',async()=>{
     if(!window.confirm(`${t('knownDeleteConfirm')}\n${entity.name} — ${image.file}`))return;
     button.disabled=true;button.textContent=t('knownDeleting');feedback.hidden=true;
     try{
      const result=await api(`/api/motion/known/${encodeURIComponent(entity.slug)}/images/${encodeURIComponent(image.file)}/delete`,{});
      notice(`✓ ${t('knownDeleted')} : ${entity.name} — ${result.deleted||image.file}`,true);
      // Met à jour les compteurs connus sans re-rendre les événements :
      // le formulaire d'enrôlement en cours reste intact.
      if(eventsData&&Array.isArray(result.known)&&result.known.length){
       eventsData.entities=result.known;
       eventsSignature=JSON.stringify(eventsData)+lang;
      }
      await syncKnown(true);
     }catch(error){
      feedback.textContent=error.message;feedback.hidden=false;
      notice(error.message);
      button.disabled=false;button.textContent=t('knownDelete');
     }
    });
    card.append(img,caption,button,feedback);grid.append(card);
   }
   block.append(grid);
  }
  list.append(block);
 }
}

function journalClassLabel(cls){return cls==='none'?t('journalNone'):cls;}
function renderJournal(force=false){
 const list=$('journal-list');if(!list||!cfg)return;
 const select=$('journal-camera');
 if(select&&select.options.length!==cfg.channels+1){
  const current=select.value;select.replaceChildren();
  const all=document.createElement('option');all.value='';all.textContent=t('journalAllCameras');select.append(all);
  for(let channel=1;channel<=cfg.channels;channel++){const option=document.createElement('option');option.value=String(channel);option.textContent=cameraName(channel);select.append(option);}
  select.value=current;
  if(!select.dataset.ready){select.dataset.ready='1';select.addEventListener('change',()=>{journalSignature='';pollJournal();});$('journal-days').addEventListener('change',()=>{journalSignature='';pollJournal();});}
 }
 const signature=JSON.stringify(journalData)+lang;
 if(!force&&signature===journalSignature)return;
 journalSignature=signature;
 list.replaceChildren();
 const line=(textContent,className)=>{const p=document.createElement('p');p.className=className||'motion-line';p.textContent=textContent;list.append(p);return p;};
 if(!journalData){line('…');return;}
 if(!journalData.persistent)line(t('journalNotPersistent'),'motion-line event-error');
 line(`${t('journalRetention')} : ${journalData.retentionDays} ${t('journalDaysUnit')} · ${journalData.totalEntries} ${t('journalEntries').toLowerCase()} · ${t('journalSent')} ${journalData.alerts.sent} · ${t('journalFiltered')} ${journalData.alerts.filtered} · ${t('journalFailed')} ${journalData.alerts.failed}`);
 if(!journalData.byDay.length){line(t('journalEmpty'));return;}
 const classes=Object.entries(journalData.totals).sort((a,b)=>b[1]-a[1]).map(([cls])=>cls);
 const wrap=document.createElement('div');wrap.className='table-wrap';
 const table=document.createElement('table');table.className='journal-table';
 const head=document.createElement('tr');
 for(const label of [t('journalDay'),t('journalEntries'),...classes.map(journalClassLabel)]){const th=document.createElement('th');th.textContent=label;head.append(th);}
 table.append(head);
 for(const bucket of journalData.byDay){
  const row=document.createElement('tr');
  for(const value of [bucket.day,bucket.entries,...classes.map(cls=>bucket.classes[cls]||0)]){const td=document.createElement('td');td.textContent=value;row.append(td);}
  table.append(row);
 }
 const totalRow=document.createElement('tr');totalRow.className='journal-total';
 for(const value of [t('journalTotal'),journalData.totalEntries,...classes.map(cls=>journalData.totals[cls]||0)]){const td=document.createElement('td');td.textContent=value;totalRow.append(td);}
 table.append(totalRow);wrap.append(table);list.append(wrap);
 const heading=document.createElement('h3');heading.className='journal-recent-title';heading.textContent=t('journalRecent');list.append(heading);
 for(const entry of journalData.entries){
  const card=document.createElement('article');card.className='event-card journal-card';
  if(entry.hasImage){const thumb=document.createElement('div');thumb.className='event-thumb-wrap';const img=document.createElement('img');img.className='event-thumb';img.loading='lazy';img.src=endpoint(`/api/motion/journal/${entry.id}/image`);img.alt=entry.camera||'';thumb.append(img);card.append(thumb);}
  const body=document.createElement('div');
  const meta=document.createElement('p');meta.className='event-meta';
  const when=new Date(entry.at).toLocaleString(lang==='fr'?'fr-FR':'en-GB');
  const detections=entry.detections?.length?entry.detections.map(d=>`${d.label}${d.confidence!=null?' '+Math.round(d.confidence*100)+' %':''}${d.rejectedReason?' ('+d.rejectedReason+')':''}`).join(', '):t('journalNone');
  const outcome=t(entry.alert==='filtered'?'journalFiltered':entry.alert==='failed'?'journalFailed':'journalSent');
  meta.textContent=`${when} · ${entry.camera||cameraName(entry.channel)}${entry.zone?.name?' · '+t('eventZone')+' : '+entry.zone.name:''} · ${detections} · ${outcome}${entry.alertError?' ('+entry.alertError+')':''}`;
  body.append(meta);card.append(body);list.append(card);
 }
}

function renderEvents(force=false){
 const list=$('events-list');if(!list)return;
 // Ne pas re-rendre à chaque poll : le formulaire en cours de saisie
 // serait perdu. On ne re-rend que si les données ont changé.
 const signature=JSON.stringify(eventsData)+lang;
 if(!force&&signature===eventsSignature)return;
 eventsSignature=signature;
 list.replaceChildren();
 const line=(textContent,className)=>{const p=document.createElement('p');p.className=className||'motion-line';p.textContent=textContent;list.append(p);return p;};
 if(!eventsData){line('…');return;}
 line(t('eventsHint'));
 if(!eventsData.snowdropEnabled)line(t('eventsSnowdropOff'));
 if(eventsData.entitiesError)line(`${t('eventsEntitiesError')} : ${eventsData.entitiesError}`,'motion-line event-error');
 if(!eventsData.events.length){line(t('eventsEmpty'));return;}
 for(const event of eventsData.events){
  const card=document.createElement('article');card.className='event-card';
  const thumb=document.createElement('div');thumb.className='event-thumb-wrap';
  const img=document.createElement('img');img.className='event-thumb';img.loading='lazy';
  img.src=endpoint(`/api/motion/events/${event.id}/image`);img.alt=event.camera||'';
  thumb.append(img);
  const box=event.object?.box;
  if(box&&[box.x,box.y,box.width,box.height].every(Number.isFinite)){
   const frame=document.createElement('div');frame.className='event-crop-frame';frame.title=t('eventCrop');
   const place=()=>{if(!img.naturalWidth||!img.naturalHeight)return;
    frame.style.left=(box.x/img.naturalWidth*100)+'%';
    frame.style.top=(box.y/img.naturalHeight*100)+'%';
    frame.style.width=(box.width/img.naturalWidth*100)+'%';
    frame.style.height=(box.height/img.naturalHeight*100)+'%';};
   img.addEventListener('load',place);place();thumb.append(frame);
  }
  const body=document.createElement('div');
  const meta=document.createElement('p');meta.className='event-meta';
  const when=new Date(event.at).toLocaleString(lang==='fr'?'fr-FR':'en-GB');
  const known=event.known?.length?`${t('eventKnown')} : ${event.known.map(k=>k.name+(k.confidence!=null?' '+Math.round(k.confidence*100)+' %':'')).join(', ')}`:t('eventUnknown');
  const object=event.object?` · ${t('eventObject')} : ${event.object.label}${event.object.confidence!=null?' '+Math.round(event.object.confidence*100)+' %':''}`:'';
  meta.textContent=`${when} · ${event.camera||cameraName(event.channel)}${event.zone?.name?' · '+t('eventZone')+' : '+event.zone.name:''} · ${known}${object}`;
  body.append(meta);
  const cropNote=document.createElement('p');cropNote.className='event-crop-note';
  cropNote.textContent=t(event.object?.box?'eventCrop':'eventNoBox');body.append(cropNote);
  if(event.description){const desc=document.createElement('p');desc.className='event-desc';desc.textContent=event.description;body.append(desc);}
  if(event.enrolled){
   const done=document.createElement('p');done.className='event-enrolled';
   done.textContent=`✓ ${t('eventEnrolled')} ${event.enrolled.name} (${event.enrolled.kind})`;
   body.append(done);
  }else if(eventsData.snowdropEnabled){
   const form=document.createElement('form');form.className='event-form';
   const selectLabel=document.createElement('label');selectLabel.textContent=t('eventExisting');
   const select=document.createElement('select');
   for(const entity of eventsData.entities||[]){
    const option=document.createElement('option');option.value=entity.slug;
    option.textContent=`${entity.name} (${entity.kind}, ${entity.references} ${t('eventRefs')})`;
    select.append(option);
   }
   const newOption=document.createElement('option');newOption.value='';newOption.textContent=t('eventNew');
   select.append(newOption);
   if(!(eventsData.entities||[]).length)select.value='';
   selectLabel.append(select);
   const nameLabel=document.createElement('label');nameLabel.textContent=t('eventName');
   const nameInput=document.createElement('input');nameInput.maxLength=120;nameLabel.append(nameInput);
   const kindLabel=document.createElement('label');kindLabel.textContent=t('eventKind');
   const kindSelect=document.createElement('select');
   for(const [value,key] of [['personne','eventKindPerson'],['véhicule','eventKindVehicle'],['animal','eventKindAnimal'],['autre','eventKindOther']]){
    const option=document.createElement('option');option.value=value;option.textContent=t(key);kindSelect.append(option);
   }
   kindLabel.append(kindSelect);
   const syncNew=()=>{const isNew=select.value==='';nameLabel.hidden=!isNew;kindLabel.hidden=!isNew;};
   select.addEventListener('change',syncNew);syncNew();
   const enrollButton=document.createElement('button');enrollButton.type='submit';enrollButton.textContent=t('eventEnroll');
   const ignoreButton=document.createElement('button');ignoreButton.type='button';ignoreButton.className='secondary';ignoreButton.textContent=t('eventIgnore');
   const feedback=document.createElement('p');feedback.className='motion-line';feedback.hidden=true;
   form.append(selectLabel,nameLabel,kindLabel,enrollButton,ignoreButton);
   form.addEventListener('submit',async e=>{
    e.preventDefault();enrollButton.disabled=true;feedback.hidden=true;
    const payload=select.value?{slug:select.value}:{name:nameInput.value.trim(),kind:kindSelect.value};
    try{
     const result=await api(`/api/motion/events/${event.id}/enroll`,payload);
     notice(`✓ ${t('eventEnrolled')} ${result.entity.name}`,true);
     eventsSignature='';await pollEvents();
    }catch(error){
     feedback.textContent=error.message;feedback.className='motion-line event-error';feedback.hidden=false;
     enrollButton.disabled=false;
    }
   });
   ignoreButton.addEventListener('click',async()=>{
    ignoreButton.disabled=true;
    try{await api(`/api/motion/events/${event.id}/ignore`,{});eventsSignature='';await pollEvents();}
    catch(error){notice(error.message);ignoreButton.disabled=false;}
   });
   body.append(form,feedback);
  }
  card.append(thumb,body);list.append(card);
 }
}

// Zones de détection par caméra : rectangles dessinés sur une image de
// référence de la caméra (snapshot), en coordonnées relatives. L'édition
// est locale jusqu'au bouton Enregistrer ; le panneau de mouvement (5 s)
// ne re-rend jamais l'éditeur, pour ne pas écraser un dessin en cours.
let zonesData=null,zonesChannel=1,zonesDrafts={},zonesImageUrl=null,zonesDrawStart=null;
function zonesDraft(){if(!zonesDrafts[zonesChannel])zonesDrafts[zonesChannel]=JSON.parse(JSON.stringify(zonesData?.zones?.[zonesChannel]||[]));return zonesDrafts[zonesChannel];}
async function loadZones(){
 if(!connected)return;
 try{zonesData=await api('/api/motion/zones');}catch{zonesData=null;}
 zonesDrafts={};
 renderZones();
}
function renderZones(){
 const panel=$('zones-panel');if(!panel||!cfg)return;
 const select=$('zones-camera');
 if(select.options.length!==cfg.channels){
  select.replaceChildren();
  for(let i=1;i<=cfg.channels;i++){const o=document.createElement('option');o.value=i;o.textContent=cameraName(i);select.append(o);}
 }
 for(const o of select.options)o.textContent=cameraName(Number(o.value));
 select.value=String(zonesChannel);
 const draft=zonesDraft();
 const overlay=$('zones-overlay');overlay.replaceChildren();
 draft.forEach((zone,index)=>{
  const rect=document.createElement('div');
  rect.className='zone-rect'+(zone.enabled?'':' disabled');
  rect.style.left=(zone.x*100)+'%';rect.style.top=(zone.y*100)+'%';
  rect.style.width=(zone.width*100)+'%';rect.style.height=(zone.height*100)+'%';
  const label=document.createElement('span');
  label.textContent=zone.name||('Zone '+(index+1));
  rect.append(label);overlay.append(rect);
 });
 const list=$('zones-list');list.replaceChildren();
 if(!draft.length){
  const p=document.createElement('p');p.className='motion-line';p.textContent=t('zonesNone');list.append(p);
 }
 draft.forEach((zone,index)=>{
  const row=document.createElement('div');row.className='zone-row';
  const enabled=document.createElement('input');enabled.type='checkbox';enabled.checked=!!zone.enabled;
  enabled.setAttribute('aria-label',t('zonesEnabled'));
  enabled.addEventListener('change',()=>{zone.enabled=enabled.checked;renderZones();});
  const enabledLabel=document.createElement('span');enabledLabel.textContent=t('zonesEnabled');
  const name=document.createElement('input');name.type='text';name.maxLength=60;
  name.value=zone.name||'';name.placeholder=t('zonesName')+' '+(index+1);
  name.setAttribute('aria-label',t('zonesName'));
  name.addEventListener('input',()=>{zone.name=name.value;const rect=overlay.children[index];if(rect)rect.querySelector('span').textContent=zone.name||('Zone '+(index+1));});
  const del=document.createElement('button');del.type='button';del.className='secondary';
  del.textContent=t('zonesDelete');
  del.addEventListener('click',()=>{draft.splice(index,1);renderZones();});
  row.append(enabled,enabledLabel,name,del);list.append(row);
 });
 if(zonesData&&zonesData.persistent===false){
  const p=document.createElement('p');p.className='motion-line event-error';p.textContent=t('zonesNotPersistent');list.append(p);
 }
}
async function refreshZonesImage(){
 const placeholder=$('zones-placeholder'),img=$('zones-image');
 placeholder.textContent=t('zonesLoadingImage');placeholder.hidden=false;
 try{
  const response=await fetch(endpoint(`/api/cameras/${zonesChannel}/snapshot`),
   {method:'POST',headers:{'Content-Type':'application/json','X-Noxis-Client':'1'},body:'{}'});
  if(!response.ok)throw new Error('snapshot');
  const blob=await response.blob();
  if(zonesImageUrl)URL.revokeObjectURL(zonesImageUrl);
  zonesImageUrl=URL.createObjectURL(blob);
  img.src=zonesImageUrl;placeholder.hidden=true;
 }catch{placeholder.textContent=t('zonesImageError');placeholder.hidden=false;}
}
function zonesFraction(event){
 const rect=$('zones-overlay').getBoundingClientRect();
 return {x:Math.min(1,Math.max(0,(event.clientX-rect.left)/rect.width)),
         y:Math.min(1,Math.max(0,(event.clientY-rect.top)/rect.height))};
}
function initZonesEditor(){
 const overlay=$('zones-overlay');if(!overlay||overlay.dataset.ready)return;
 overlay.dataset.ready='1';
 $('zones-camera').addEventListener('change',event=>{
  zonesChannel=Number(event.target.value);renderZones();refreshZonesImage();
 });
 $('zones-refresh').addEventListener('click',refreshZonesImage);
 $('zones-save').addEventListener('click',async()=>{
  const feedback=$('zones-feedback');
  try{
   const result=await api('/api/motion/zones',{channel:zonesChannel,zones:zonesDraft()});
   if(!zonesData)zonesData={zones:{},persistent:result.persistent};
   zonesData.zones[zonesChannel]=result.zones;zonesData.persistent=result.persistent;
   zonesDrafts[zonesChannel]=JSON.parse(JSON.stringify(result.zones));
   feedback.textContent=t('zonesSaved');feedback.className='motion-line';feedback.hidden=false;
   renderZones();pollMotion();
  }catch(error){feedback.textContent=error.message;feedback.className='motion-line event-error';feedback.hidden=false;}
 });
 overlay.addEventListener('pointerdown',event=>{
  event.preventDefault();overlay.setPointerCapture(event.pointerId);
  zonesDrawStart=zonesFraction(event);
 });
 overlay.addEventListener('pointermove',event=>{
  if(!zonesDrawStart)return;
  const end=zonesFraction(event);
  let temp=overlay.querySelector('.zone-rect.drawing');
  if(!temp){temp=document.createElement('div');temp.className='zone-rect drawing';overlay.append(temp);}
  temp.style.left=(Math.min(zonesDrawStart.x,end.x)*100)+'%';
  temp.style.top=(Math.min(zonesDrawStart.y,end.y)*100)+'%';
  temp.style.width=(Math.abs(end.x-zonesDrawStart.x)*100)+'%';
  temp.style.height=(Math.abs(end.y-zonesDrawStart.y)*100)+'%';
 });
 const finish=event=>{
  if(!zonesDrawStart)return;
  const end=zonesFraction(event),start=zonesDrawStart;zonesDrawStart=null;
  const zone={name:'Zone '+(zonesDraft().length+1),enabled:true,
   x:Math.min(start.x,end.x),y:Math.min(start.y,end.y),
   width:Math.abs(end.x-start.x),height:Math.abs(end.y-start.y)};
  if(zone.width>=0.02&&zone.height>=0.02)zonesDraft().push(zone);
  renderZones();
 };
 overlay.addEventListener('pointerup',finish);
 overlay.addEventListener('pointercancel',()=>{zonesDrawStart=null;renderZones();});
}
// Tranches horaires par caméra + mode absence « Surveille tout ».
// L'édition est locale (brouillons) jusqu'au bouton Enregistrer de chaque
// caméra ; le polling de 5 s ne re-rend jamais les champs, il met
// seulement à jour le bandeau d'état de l'absence.
let supervisionData=null,supervisionDrafts={};
function supervisionDraft(channel){
 if(!supervisionDrafts[channel]){
  const saved=supervisionData?.schedules?.[channel];
  supervisionDrafts[channel]=saved?.mode==='range'
   ?{mode:'range',start:saved.start,end:saved.end}
   :{mode:'always',start:'22:00',end:'06:00'};
 }
 return supervisionDrafts[channel];
}
async function loadSupervision(){
 if(!connected)return;
 try{supervisionData=await api('/api/motion/supervision');}catch{supervisionData=null;}
 supervisionDrafts={};
 renderSupervision();
}
function localInputValue(date){
 const pad=n=>String(n).padStart(2,'0');
 return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function absenceOf(){return motionData?.supervision?.absence||supervisionData?.absence||null;}
function updateAbsenceStatus(){
 const status=$('absence-status'),badge=$('absence-badge'),off=$('absence-off'),block=$('absence-block');
 if(!status)return;
 const absence=absenceOf();
 const fmt=iso=>new Date(iso).toLocaleString(lang==='fr'?'fr-FR':'en-GB');
 if(absence){
  status.textContent=`${t(absence.active?'absenceActive':'absenceScheduled')} — ${t('absenceFromLabel')} ${fmt(absence.start)} ${t('absenceToLabel')} ${fmt(absence.end)}`;
  badge.textContent=t('absenceBadge');badge.hidden=false;
  block.classList.add('absence-on');
  if(off)off.hidden=false;
 }else{
  status.textContent=t('absenceNone');
  badge.hidden=true;
  block.classList.remove('absence-on');
  if(off)off.hidden=true;
 }
}
function renderSupervision(){
 const panel=$('supervision-panel');if(!panel||!cfg)return;
 updateAbsenceStatus();
 const startInput=$('absence-start'),endInput=$('absence-end');
 if(startInput&&!startInput.value)startInput.value=localInputValue(new Date());
 if(endInput&&!endInput.value)endInput.value=localInputValue(new Date(Date.now()+24*3600000));
 const list=$('supervision-list');list.replaceChildren();
 for(let channel=1;channel<=cfg.channels;channel++){
  const draft=supervisionDraft(channel);
  const row=document.createElement('div');row.className='supervision-row';
  const name=document.createElement('span');name.className='supervision-name';
  name.textContent=cameraName(channel);row.append(name);
  for(const mode of ['always','range']){
   const button=document.createElement('button');button.type='button';
   button.className='supervision-mode'+(draft.mode===mode?' active':' secondary');
   button.textContent=t(mode==='always'?'supervisionAlways':'supervisionRange');
   button.setAttribute('aria-pressed',draft.mode===mode?'true':'false');
   button.addEventListener('click',()=>{draft.mode=mode;renderSupervision();});
   row.append(button);
  }
  if(draft.mode==='range'){
   for(const key of ['start','end']){
    const label=document.createElement('label');label.className='supervision-time';
    label.textContent=t(key==='start'?'supervisionFrom':'supervisionUntil');
    const input=document.createElement('input');input.type='time';input.value=draft[key];
    input.setAttribute('aria-label',`${cameraName(channel)} ${label.textContent}`);
    input.addEventListener('change',()=>{draft[key]=input.value;});
    label.append(input);row.append(label);
   }
  }
  const save=document.createElement('button');save.type='button';
  save.textContent=t('supervisionSave');
  save.addEventListener('click',async()=>{
   const feedback=$('supervision-feedback');
   const schedule=draft.mode==='range'?{mode:'range',start:draft.start,end:draft.end}:{mode:'always'};
   try{
    const result=await api('/api/motion/supervision',{channel,schedule});
    supervisionData={persistent:result.persistent,schedules:result.schedules,absence:result.absence};
    delete supervisionDrafts[channel];
    feedback.textContent=`✓ ${cameraName(channel)} : ${t('supervisionSaved')}`;
    feedback.className='motion-line';feedback.hidden=false;
    renderSupervision();pollMotion();
   }catch(error){
    feedback.textContent=error.message;feedback.className='motion-line event-error';feedback.hidden=false;
   }
  });
  row.append(save);list.append(row);
 }
 if(supervisionData&&supervisionData.persistent===false){
  const p=document.createElement('p');p.className='motion-line event-error';
  p.textContent=t('supervisionNotPersistent');list.append(p);
 }
}
function initSupervision(){
 const on=$('absence-on');if(!on||on.dataset.ready)return;
 on.dataset.ready='1';
 on.addEventListener('click',async()=>{
  const feedback=$('absence-feedback');
  const start=$('absence-start').value,end=$('absence-end').value;
  try{
   if(!start||!end)throw new Error(t('absenceFrom')+' / '+t('absenceUntil'));
   const result=await api('/api/motion/supervision',
    {absence:{start:new Date(start).toISOString(),end:new Date(end).toISOString()}});
   supervisionData={persistent:result.persistent,schedules:result.schedules,absence:result.absence};
   feedback.textContent=`✓ ${t('absenceSaved')}`;feedback.className='motion-line';feedback.hidden=false;
   renderSupervision();pollMotion();
  }catch(error){
   feedback.textContent=error.message;feedback.className='motion-line event-error';feedback.hidden=false;
  }
 });
 $('absence-off').addEventListener('click',async()=>{
  const feedback=$('absence-feedback');
  try{
   const result=await api('/api/motion/supervision',{absence:null});
   supervisionData={persistent:result.persistent,schedules:result.schedules,absence:result.absence};
   if(motionData?.supervision)motionData.supervision.absence=null;
   feedback.textContent=`✓ ${t('absenceCancelled')}`;feedback.className='motion-line';feedback.hidden=false;
   renderSupervision();pollMotion();
  }catch(error){
   feedback.textContent=error.message;feedback.className='motion-line event-error';feedback.hidden=false;
  }
 });
}
function startMotionPolling(){initZonesEditor();initSupervision();loadSupervision();loadZones().then(()=>refreshZonesImage());if(motionTimer)return;pollMotion();motionTimer=setInterval(pollMotion,5000);}
async function boot(){translate();try{cfg=await api('/api/config');$('host-label').textContent=cfg.host;$('date').min=cfg.dates.at(-1);$('date').max=cfg.dates[0];$('date').value=cfg.dates[0];try{names=JSON.parse(localStorage.getItem('noxis-names:'+cfg.host)||'{}');}catch{}createCameras();renderCameraFilters();translate();try{await api('/api/session');connected=true;await syncCameraNames();$('application').hidden=false;$('logout').hidden=cfg.configured;translate();restoreJobs();startMotionPolling();}catch{if(cfg.configured)await login();else $('login').hidden=false;}}catch(error){notice(error.message);if(cfg?.configured){const b=document.createElement('button');b.className='secondary';b.textContent=t('retry');b.addEventListener('click',()=>boot());$('notice').append(document.createTextNode(' '),b);}else $('login').hidden=false;}}
window.addEventListener('pagehide',stopAll);document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAll();});boot();
function updateSelection(){
 const count=rows.filter(r=>selection.has(r.id)).length;$('select-page').checked=rows.length>0&&count===rows.length;$('select-page').indeterminate=count>0&&count<rows.length;$('select-page').disabled=!rows.length;$('select-page').setAttribute('aria-label',t('selectPage'));
 $('download-selection').textContent=`↓ ${t('downloadSelection')} (${selection.size})`;$('download-selection').disabled=!connected||!selection.size;$('clear-selection').disabled=!selection.size;
}
$('select-page').addEventListener('change',()=>{const checked=$('select-page').checked;for(const row of rows)if(checked)selection.set(row.id,row);else selection.delete(row.id);renderRecords();});
$('clear-selection').addEventListener('click',()=>{selection.clear();renderRecords();});
$('download-selection').addEventListener('click',async()=>{
 if(!selection.size)return;let directory=null;
 if(typeof window.showDirectoryPicker==='function'){try{directory=await window.showDirectoryPicker({mode:'readwrite',id:'noxis-downloads'});}catch(error){if(error.name==='AbortError')return;directory=null;}}
 $('download-selection').disabled=true;
 try{const ids=[...selection.keys()];const data=await api('/api/exports/batch',{recordIds:ids});for(const job of data.jobs)jobs.set(job.id,{...job,autoSave:true,directory});selection.clear();renderRecords();setView('exports');renderJobs();notice(`${ids.length} ${t('batchStarted')}. ${directory?'':t('multipleDownloads')}`,true);pollJobs();}catch(error){notice(error.message);}finally{updateSelection();}
});
async function savePreparedFile(job){
 if(!job.directory){const a=document.createElement('a');a.href=endpoint(`/api/exports/${job.id}/file`);a.download=job.filename;a.click();return false;}
 try{
  const response=await fetch(endpoint(`/api/exports/${job.id}/file`));if(!response.ok)throw new Error(t('exportFailed'));
  let name=job.filename;for(let index=0;;index++){name=index?job.filename.replace(/\.mp4$/,` (${index}).mp4`):job.filename;try{await job.directory.getFileHandle(name);}catch(error){if(error.name==='NotFoundError')break;throw error;}}
  const handle=await job.directory.getFileHandle(name,{create:true}),writable=await handle.createWritable();await response.body.pipeTo(writable);return true;
 }catch{throw new Error(t('savingFailed'));}
}

