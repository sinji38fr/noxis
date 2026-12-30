import {readFile} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
// Version publiée : fichier VERSION à la racine du dépôt, copié dans l'image
// (le workflow l'incrémente avant le build). Repli si absent en développement.
export const appVersion=(()=>{try{const v=readFileSync(new URL('./VERSION',import.meta.url),'utf8').trim();return /^\d+\.\d+\.\d+$/.test(v)?v:'0.0.0';}catch{return '0.0.0';}})();
// Identité annoncée aux outils de supervision (monitoring) : nom + version.
export const appIdentity={ok:true,name:'Noxis',app:'noxis',version:appVersion};
export function deploymentUri(baseInput='',publicInput=''){
 const publicUrl=publicInput?new URL(publicInput):null;
 if(publicUrl&&(!['http:','https:'].includes(publicUrl.protocol)||publicUrl.username||publicUrl.password||publicUrl.search||publicUrl.hash))throw new Error('Invalid PUBLIC_URL');
 const basePath=(baseInput||publicUrl?.pathname||'').replace(/\/+$/,'');
 if(basePath&&(!/^\/(?:[A-Za-z0-9_~.-]+\/?)+$/.test(basePath)||basePath.split('/').some(p=>p==='.'||p==='..')))throw new Error('Invalid BASE_PATH');
 if(baseInput&&publicUrl&&publicUrl.pathname!=='/'&&publicUrl.pathname.replace(/\/+$/,'')!==basePath)throw new Error('PUBLIC_URL and BASE_PATH paths must match');
 return {basePath,publicUrl:publicUrl?publicUrl.origin+basePath+'/':'',publicOrigin:publicUrl?.origin||'',publicHost:publicUrl?.hostname||''};
}
const uri=deploymentUri(process.env.BASE_PATH||'',process.env.PUBLIC_URL||'');
const channels=Math.min(64,Math.max(1,Number(process.env.NBcam||process.env.NVR_CHANNELS||4)));
function motionChannels(input=''){
 const list=[...new Set(input.split(',').map(v=>Number(v.trim())).filter(v=>Number.isInteger(v)&&v>=1&&v<=channels))];
 return list.length?list:null;
}
function snowdropUrl(input){
 // Absente = service voisin sur le réseau Docker ; vide ou "off" = désactivé.
 if(input===undefined)input='http://snowdrop:8790/snowdrop';
 const raw=String(input).trim();
 if(!raw||['off','false','no','none'].includes(raw.toLowerCase()))return '';
 const url=new URL(raw);
 if(!['http:','https:'].includes(url.protocol))throw new Error('Invalid SNOWDROP_URL');
 return url.toString().replace(/\/+$/,'');
}
function monitorReportUrl(input=''){
 const url=new URL(input||'http://monitoring:8080/monitoring/api/v1/report');
 if(!['http:','https:'].includes(url.protocol))throw new Error('Invalid MONITOR_REPORT_URL');
 return url.toString();
}
export const config={
 dataDir:process.env.NOXIS_DATA_DIR||'',
 monitorToken:process.env.NOXIS_MONITOR_TOKEN||'',
 host:process.env.NVR_HOST||'192.0.2.10',httpPort:Number(process.env.NVR_HTTP_PORT||80),videoPort:Number(process.env.NVR_VIDEO_PORT||10000),
 archiveDays:Math.min(3660,Math.max(1,Number(process.env.ARCHIVE_DAYS||30))),channels,
 exportConcurrency:Math.min(8,Math.max(1,Math.trunc(Number(process.env.EXPORT_CONCURRENCY)||1))),
 allowedHosts:(process.env.ALLOWED_HOSTS||'127.0.0.1,localhost').split(',').map(s=>s.trim().toLowerCase()),
 apiToken:process.env.NOXIS_API_TOKEN||'',port:Number(process.env.PORT||8787),listen:process.env.LISTEN_HOST||'127.0.0.1',
 motionEnabled:process.env.MOTION_ENABLED!=='false',
 monitorReportUrl:monitorReportUrl(process.env.MONITOR_REPORT_URL||''),
 motionChannels:motionChannels(process.env.MOTION_CHANNELS||''),
 motionSensitivity:Math.min(100,Math.max(0.1,Number(process.env.MOTION_SENSITIVITY)||1)),
 motionCooldownS:Math.min(3600,Math.max(5,Number(process.env.MOTION_COOLDOWN_S)||60)),
 motionAnnotate:process.env.MOTION_ANNOTATE!=='false',
 motionObjectsEnabled:process.env.MOTION_OBJECTS_ENABLED!=='false',
 motionObjectClasses:(process.env.MOTION_OBJECT_CLASSES||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean),
 motionObjectMinConfidence:Math.min(0.95,Math.max(0.05,Number(process.env.MOTION_OBJECT_MIN_CONFIDENCE)||0.5)),
 motionObjectFilter:process.env.MOTION_OBJECT_FILTER!=='false',
 // Plausibilité géométrique d'une boîte personne : ratio largeur/hauteur
 // maximal, surface relative maximale, taille minimale en pixels.
 motionPersonMaxRatio:Math.min(10,Math.max(0.1,Number(process.env.MOTION_PERSON_MAX_RATIO)||1.5)),
 motionPersonMaxArea:Math.min(1,Math.max(0.01,Number(process.env.MOTION_PERSON_MAX_AREA)||0.70)),
 motionPersonMinWidth:Math.max(1,Number(process.env.MOTION_PERSON_MIN_WIDTH)||20),
 motionPersonMinHeight:Math.max(1,Number(process.env.MOTION_PERSON_MIN_HEIGHT)||28),
 motionObjectModel:process.env.MOTION_OBJECT_MODEL||'/app/models/yolox_tiny.onnx',
 // Journal local des détections par classe : rétention bornée en jours et
 // en nombre d'entrées, images supprimées avec les entrées expirées.
 motionJournalRetentionDays:Math.min(365,Math.max(1,Math.trunc(Number(process.env.MOTION_JOURNAL_RETENTION_DAYS))||30)),
 motionJournalMaxEntries:Math.min(10000,Math.max(10,Math.trunc(Number(process.env.MOTION_JOURNAL_MAX_ENTRIES))||1000)),
 // MediaMTX externe (image épinglée bluenviron/mediamtx:1.22.1) : URL de
 // son API de contrôle pour les statuts de chemin, vide = non configuré.
 mediamtxApiUrl:(process.env.MEDIAMTX_API_URL||'').trim().replace(/\/+$/,''),
 mediamtxPathTemplate:process.env.MEDIAMTX_PATH_TEMPLATE||'camera-{channel}',
 mediamtxTimeoutS:Math.min(30,Math.max(1,Number(process.env.MEDIAMTX_TIMEOUT_S)||3)),
 snowdropUrl:snowdropUrl(process.env.SNOWDROP_URL),
 snowdropTimeoutS:Math.min(60,Math.max(1,Number(process.env.SNOWDROP_TIMEOUT_S)||10)),...uri
};
export async function credentials(){return {username:process.env.NVR_USERNAME||'',password:process.env.NVR_PASSWORD_FILE?(await readFile(process.env.NVR_PASSWORD_FILE,'utf8')).replace(/[\r\n]+$/,''):(process.env.NVR_PASSWORD||'')};}
export const configured=()=>!!process.env.NVR_USERNAME&&!!(process.env.NVR_PASSWORD||process.env.NVR_PASSWORD_FILE);
export function virtualDates(days=config.archiveDays,now=new Date()){
 const result=[];for(let i=0;i<days;i++){const date=new Date(now.getFullYear(),now.getMonth(),now.getDate()-i);result.push(`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`);}return result;
}
export const failure=(message,status=400,code='BAD_REQUEST')=>Object.assign(new Error(message),{status,code});
