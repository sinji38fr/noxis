import {takeSnapshot} from './snapshot.mjs';
import {cameras,renameCamera} from './cameras.mjs';
import {nvrStatus} from './nvr.mjs';
import {openapi} from './openapi.mjs';
import {hostAllowed} from './hosts.mjs';
import http from 'node:http';
import {randomBytes,timingSafeEqual,createHash} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {config,configured,credentials,virtualDates,failure,appIdentity} from './config.mjs';
import {NvrClient} from './nvr.mjs';
import {ExportManager} from './jobs.mjs';
import {captureReplay} from './replay.mjs';
import {streamLive} from './media.mjs';
import {MotionDetector} from './motion.mjs';
import {ENTITY_KINDS,slugifyEntityName,validEntitySlug,validReferenceFilename} from './snowdrop.mjs';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'public');
export const exportsManager=new ExportManager();
let configuredClient,loginPending;
export async function getConfiguredClient(){
 if(!configured())throw failure('Docker NVR credentials are not configured.',401,'LOGIN_REQUIRED');
 if(configuredClient&&configuredClient.validUntil>Date.now())return configuredClient;
 if(loginPending)return loginPending;
 loginPending=(async()=>{const c=await credentials();const client=configuredClient&&configuredClient.username===c.username&&configuredClient.password===c.password?configuredClient:new NvrClient(c.username,c.password);await client.login();client.uid=createHash('sha256').update(client.target+'|'+client.username).digest('hex');client.persistent=true;await exportsManager.recover(client);client.validUntil=Date.now()+25*60000;configuredClient=client;return client;})();
 try{return await loginPending;}finally{loginPending=null;}
}
function tokenMatches(value){if(!config.apiToken||!value)return false;const a=Buffer.from(value),b=Buffer.from('Bearer '+config.apiToken);return a.length===b.length&&timingSafeEqual(a,b);}
export function validateSearch(q){
 if(!q||!Array.isArray(q.Channel)||q.Channel.length<1||q.Channel.length>64||q.Channel.some(v=>!['True','False'].includes(v))||!q.Channel.includes('True'))throw failure('Select at least one camera.');
 if(!Array.isArray(q.Type)||![3,4].includes(q.Type.length)||q.Type.some(v=>!['True','False'].includes(v))||!q.Type.includes('True'))throw failure('Select at least one event type.');
 if(typeof q.Date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(q.Date)||!Number.isFinite(Date.parse(q.Date))||new Date(q.Date).toISOString().slice(0,10)!==q.Date)throw failure('Invalid date.');
 for(const key of ['BeginTime','EndTime'])if(typeof q[key]!=='string'||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(q[key]))throw failure('Invalid time.');
 if(q.BeginTime>q.EndTime||![12,25,50,100].includes(q.PageSize)||!Number.isInteger(q.CurrentPage)||q.CurrentPage<1||q.CurrentPage>10000)throw failure('Invalid search range.');
 return {Channel:q.Channel,Type:q.Type,Date:q.Date,BeginTime:q.BeginTime,EndTime:q.EndTime,PageSize:q.PageSize,CurrentPage:q.CurrentPage,Reload:'True'};
}
export function createApp({basePath=config.basePath,publicUrl=config.publicUrl,manager=exportsManager,clientProvider=getConfiguredClient,motionDetector=null}={}){
 const motion=motionDetector||new MotionDetector({clientProvider,nameProvider:cameras});
 const publicAddress=publicUrl?new URL(publicUrl):null;
 const sessions=new Map(),streams=new Set();let snapshots=0;
 const timer=setInterval(()=>{for(const [id,s]of sessions)if(s.expires<Date.now()){for(const c of s.streams)c.abort();sessions.delete(id);}},15000);timer.unref();
 const app=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const json=(status,data)=>{if(res.destroyed||res.headersSent)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
  try{
   if(!hostAllowed(req.headers.host,config.allowedHosts,publicAddress?.hostname))throw failure('Host not allowed. Configure ALLOWED_HOSTS.',403,'HOST');
   const url=new URL(req.url,'http://'+req.headers.host);
   // Préfixe configuré : la racine redirige vers l'application préfixée,
   // pour qu'un contrôle HTTP sur / découvre le préfixe (et l'identité via
   // <préfixe>/health). Sans préfixe, l'interface reste servie à la racine.
   if(basePath&&req.method==='GET'&&url.pathname==='/'){res.writeHead(302,{Location:basePath+'/'+url.search});return res.end();}
   if(basePath&&url.pathname===basePath&&req.method==='GET'){res.writeHead(308,{Location:basePath+'/'+url.search});return res.end();}
   if(basePath){if(!url.pathname.startsWith(basePath+'/'))throw failure('Not found.',404,'NOT_FOUND');url.pathname=url.pathname.slice(basePath.length);}
   if(req.method==='GET'&&url.pathname==='/openapi.json')return json(200,openapi(basePath));
   if(req.method==='GET'&&['/health','/healthz'].includes(url.pathname))return json(200,appIdentity);
   // Sans préfixe configuré, l'identité reste découvrable sous /noxis/health
   // sans déplacer l'interface servie à la racine.
   if(!basePath&&req.method==='GET'&&['/noxis/health','/noxis/healthz'].includes(url.pathname))return json(200,appIdentity);
   if(req.method==='GET'&&['/','/app.js','/style.css'].includes(url.pathname)){const file=url.pathname==='/'?'index.html':url.pathname.slice(1);res.setHeader('Content-Type',file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8');let content=await readFile(path.join(root,file),'utf8');if(file==='index.html')content=content.replace('<head>',`<head><meta name="noxis-base" content="${basePath}">`).replace('href="/"',`href="${basePath}/"`).replace('href="/style.css"',`href="${basePath}/style.css"`).replace('src="/app.js"',`src="${basePath}/app.js"`);return res.end(content);}
   if(req.method==='GET'&&url.pathname==='/api/config')return json(200,{configured:configured(),channels:config.channels,host:config.host,archiveDays:config.archiveDays,dates:virtualDates(),ftpEnabled:process.env.FTP_ENABLED==='true',basePath,publicUrl});
   const apiToken=tokenMatches(req.headers.authorization);const monitorToken=!!config.monitorToken&&typeof req.headers.authorization==='string'&&req.headers.authorization.length===('Bearer '+config.monitorToken).length&&timingSafeEqual(Buffer.from(req.headers.authorization),Buffer.from('Bearer '+config.monitorToken));
   if(req.method==='GET'&&['/api/status','/api/cameras'].includes(url.pathname)&&(apiToken||monitorToken))return json(200,url.pathname==='/api/cameras'?{cameras:await cameras()}:{backend:nvrStatus(),exports:{active:manager.active,queued:manager.queue.length,concurrency:manager.concurrent,persistent:!!config.dataDir,storageError:manager.storageError||null},snapshots:{active:snapshots,limit:2}});if(req.headers.authorization&&!apiToken)throw failure('Invalid API token.',401,'LOGIN_REQUIRED');
   if(req.method!=='GET'&&!apiToken&&(!(req.headers.origin==='http://'+req.headers.host||(publicAddress&&req.headers.origin===publicAddress.origin))||req.headers['x-noxis-client']!=='1'))throw failure('Origin not allowed.',403,'ORIGIN');
   let body={};if(req.method==='POST'){if(!String(req.headers['content-type']).startsWith('application/json'))throw failure('JSON body required.',415);let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>262144)throw failure('Request too large.',413);}try{body=JSON.parse(raw||'{}');}catch{throw failure('Invalid JSON.');}}
   const sid=String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('noxis_session='))?.slice(14);
   let session=sessions.get(sid);if(session&&session.expires<Date.now()){sessions.delete(sid);session=null;}
   if(req.method==='POST'&&url.pathname==='/api/session'){
    let client;if(configured())client=await clientProvider();else{if(typeof body.username!=='string'||typeof body.password!=='string'||!body.username||body.username.includes(':')||body.username.length>128||body.password.length>512)throw failure('Enter valid credentials.');client=await new NvrClient(body.username,body.password).login();}
    if(sessions.size>100)throw failure('Too many sessions.',429);if(session)for(const c of session.streams)c.abort();sessions.delete(sid);
    const id=randomBytes(32).toString('hex');sessions.set(id,{client,expires:Date.now()+8*3600000,streams:new Set()});res.setHeader('Set-Cookie',`noxis_session=${id}; HttpOnly; SameSite=Strict; Path=${basePath||'/'}; Max-Age=28800${publicAddress?.protocol==='https:'?'; Secure':''}`);return json(200,{ok:true,channels:config.channels,configured:configured()});
   }
   if(req.method==='POST'&&url.pathname==='/api/logout'){if(session)for(const c of session.streams)c.abort();sessions.delete(sid);res.setHeader('Set-Cookie',`noxis_session=; HttpOnly; SameSite=Strict; Path=${basePath||'/'}; Max-Age=0${publicAddress?.protocol==='https:'?'; Secure':''}`);return json(200,{ok:true});}
   const client=apiToken?await clientProvider():session?.client;if(!client)throw failure('Connect to the NVR.',401,'LOGIN_REQUIRED');
   if(req.method==='GET'&&url.pathname==='/api/session')return json(200,{ok:true,configured:configured(),channels:config.channels});
   if(req.method==='GET'&&url.pathname==='/api/cameras')return json(200,{cameras:await cameras()});
   if(req.method==='GET'&&url.pathname==='/api/motion')return json(200,{...await motion.statusAsync(),configured:configured()});
   // Zones de détection par caméra : lecture et remplacement complet des
   // zones d'une caméra. Même accès que l'interface (session ou jeton API),
   // POST comme le reste (origine + en-tête client vérifiés plus haut).
   if(req.method==='GET'&&url.pathname==='/api/motion/zones'){
    await motion.zones.load();
    return json(200,{zones:motion.zones.all(),persistent:motion.zones.persistent});
   }
   if(req.method==='POST'&&url.pathname==='/api/motion/zones'){
    const channel=Number(body.channel);
    if(!Number.isInteger(channel)||channel<1||channel>config.channels)throw failure('Caméra invalide.');
    let zones;
    try{zones=await motion.zones.set(channel,body.zones);}
    catch(error){throw failure(String(error.message||error).slice(0,200));}
    return json(200,{ok:true,channel,zones,persistent:motion.zones.persistent});
   }
   // Tranches horaires de supervision par caméra + mode absence
   // « Surveille tout » : lecture de l'état, réglage d'une caméra
   // ({channel, schedule:{mode:'always'} ou {mode:'range',start,end}})
   // ou programmation/annulation de l'absence ({absence:{start,end}}
   // en dates ISO, ou {absence:null}). Même accès que l'interface.
   if(req.method==='GET'&&url.pathname==='/api/motion/supervision'){
    await motion.supervision.load();
    return json(200,motion.supervision.state());
   }
   if(req.method==='POST'&&url.pathname==='/api/motion/supervision'){
    try{
     if('absence' in body){
      const absence=await motion.supervision.setAbsence(body.absence);
      return json(200,{ok:true,absence,...motion.supervision.state()});
     }
     const channel=Number(body.channel);
     if(!Number.isInteger(channel)||channel<1||channel>config.channels)throw failure('Caméra invalide.');
     const schedule=await motion.supervision.setSchedule(channel,body.schedule);
     return json(200,{ok:true,channel,schedule,...motion.supervision.state()});
    }catch(error){
     if(error.status)throw error;
     throw failure(String(error.message||error).slice(0,300));
    }
   }
   // Journal local des détections par classe : résumé par jour et par
   // classe + entrées récentes, images authentifiées comme les événements.
   // Lecture seule, aucun accès public nouveau.
   if(req.method==='GET'&&url.pathname==='/api/motion/journal'){
    const days=Number(url.searchParams.get('days')||0)||undefined;
    const channelParam=url.searchParams.get('channel');
    const channel=channelParam===null||channelParam==='' ? null : Number(channelParam);
    if(channel!==null&&(!Number.isInteger(channel)||channel<1||channel>config.channels))throw failure('Caméra invalide.');
    const limit=Number(url.searchParams.get('limit')||0)||undefined;
    return json(200,await motion.journal.summary({days,channel,limit}));
   }
   const journalMatch=url.pathname.match(/^\/api\/motion\/journal\/([a-f0-9]{16})\/image$/);
   if(journalMatch&&req.method==='GET'){
    const image=await motion.journal.image(journalMatch[1]);
    if(!image)throw failure('Image introuvable.',404,'NOT_FOUND');
    res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':image.length});
    return res.end(image);
   }
   // Événements récents + enrôlement assisté des entités connues de
   // Snowdrop, après confirmation humaine dans la page. Même accès que le
   // reste de l'interface (session ou jeton API), aucun nouveau jeton.
   if(req.method==='GET'&&url.pathname==='/api/motion/events'){
    const events=await motion.events.list();
    let entities=[],entitiesError=null;
    if(motion.snowdrop.enabled){
     try{entities=await motion.snowdrop.listKnown();}
     catch(error){entitiesError=String(error.message||error).slice(0,200);}
    }
    return json(200,{snowdropEnabled:motion.snowdrop.enabled,events,entities,entitiesError});
   }
   // Images de référence Snowdrop d'une entité connue : liste, vignette et
   // suppression (POST .../delete, comme enroll/ignore), pour retirer une
   // référence de mauvaise qualité qui provoque des confusions. Même accès
   // authentifié que l'enrôlement ; slug et fichier validés anti-traversée
   // ici et dans le client Snowdrop.
   const knownMatch=url.pathname.match(/^\/api\/motion\/known\/([^/]+)\/images(?:\/([^/]+)(\/delete)?)?$/);
   if(knownMatch){
    let slug='',file='';
    try{slug=decodeURIComponent(knownMatch[1]);if(knownMatch[2])file=decodeURIComponent(knownMatch[2]);}
    catch{throw failure('Nom d’entité ou d’image invalide.');}
    if(!validEntitySlug(slug))throw failure('Nom d’entité invalide.');
    if(file&&!validReferenceFilename(file))throw failure('Nom d’image de référence invalide.');
    if(!motion.snowdrop.enabled)throw failure('Snowdrop non configurée (SNOWDROP_URL vide ou off).',503,'SNOWDROP_OFF');
    try{
     if(req.method==='GET'&&!file)return json(200,await motion.snowdrop.listReferenceImages(slug));
     if(req.method==='GET'&&file&&!knownMatch[3]){
      const image=await motion.snowdrop.referenceImage(slug,file);
      res.writeHead(200,{'Content-Type':image.contentType,'Content-Length':image.bytes.length});
      return res.end(image.bytes);
     }
     if(req.method==='POST'&&file&&knownMatch[3])
      return json(200,await motion.snowdrop.deleteReferenceImage(slug,file));
    }catch(error){
     const status=[400,404].includes(error.status)?error.status:502;
     throw failure(String(error.message||error).slice(0,300),status,'SNOWDROP_ERROR');
    }
    throw failure('Not found.',404,'NOT_FOUND');
   }
   const eventMatch=url.pathname.match(/^\/api\/motion\/events\/([a-f0-9]{16})(?:\/(image|enroll|ignore))?$/);
   if(eventMatch){
    const event=await motion.events.get(eventMatch[1]);
    if(!event)throw failure('Événement introuvable.',404,'NOT_FOUND');
    if(req.method==='GET'&&eventMatch[2]==='image'){
     const image=await motion.events.image(event.id);
     if(!image)throw failure('Image introuvable.',404,'NOT_FOUND');
     res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':image.length});
     return res.end(image);
    }
    if(req.method==='POST'&&eventMatch[2]==='ignore'){
     await motion.events.ignore(event.id);
     return json(200,{ok:true});
    }
    if(req.method==='POST'&&eventMatch[2]==='enroll'){
     if(!event.object?.box)throw failure('Événement sans zone détectée : enrôlement refusé.',409,'NO_OBJECT_BOX');
     if(event.enrolled)throw failure('Événement déjà enrôlé.',409,'ALREADY_ENROLLED');
     if(!motion.snowdrop.enabled)throw failure('Snowdrop non configurée (SNOWDROP_URL vide ou off).',503,'SNOWDROP_OFF');
     // Entité existante : slug explicite. Nouvelle entité : nom libre
     // slugifié + type, validés des deux côtés.
     let slug='',name='',kind='';
     if(typeof body.slug==='string'&&body.slug){
      if(!validEntitySlug(body.slug))throw failure('Nom d’entité invalide.');
      slug=body.slug;
     }else{
      name=typeof body.name==='string'?body.name.trim().slice(0,120):'';
      kind=typeof body.kind==='string'?body.kind.trim():'';
      if(!name)throw failure('Donne un nom à la nouvelle entité.');
      if(!ENTITY_KINDS.includes(kind))throw failure('Type d’entité invalide.');
      slug=slugifyEntityName(name);
      if(!slug)throw failure('Nom d’entité invalide.');
     }
     const image=await motion.events.image(event.id);
     if(!image)throw failure('Image introuvable.',404,'NOT_FOUND');
     let entity;
     try{entity=await motion.snowdrop.enroll(slug,image,{name,kind,box:event.object?.box||null,label:event.object?.class||''});}
     catch(error){throw failure(String(error.message||error).slice(0,300),502,'SNOWDROP_ERROR');}
     const updated=await motion.events.markEnrolled(event.id,
      {slug:entity.slug,name:entity.name,kind:entity.kind});
     return json(200,{ok:true,entity,event:updated});
    }
    throw failure('Not found.',404,'NOT_FOUND');
   }
   if(req.method==='GET'&&url.pathname==='/api/status')return json(200,{backend:nvrStatus(),exports:{active:manager.active,queued:manager.queue.length,concurrency:manager.concurrent,persistent:!!config.dataDir,storageError:manager.storageError||null}});
   const cameraMatch=url.pathname.match(/^\/api\/cameras\/(\d+)(?:\/(snapshot))?$/);
   if(req.method==='POST'&&cameraMatch){const channel=Number(cameraMatch[1]);if(!Number.isInteger(channel)||channel<1||channel>config.channels)throw failure('Invalid camera.');
    if(!cameraMatch[2]){if(typeof body.name!=='string'||!body.name.trim()||body.name.length>60)throw failure('Invalid camera name.');return json(200,await renameCamera(channel,body.name.trim()));}
    if(snapshots>=2)throw failure('Snapshot capacity reached.',429,'SNAPSHOT_BUSY');snapshots++;const controller=new AbortController();res.on('close',()=>controller.abort());try{const image=await takeSnapshot(client,channel,{signal:controller.signal});res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':image.jpeg.length,'X-Captured-At':image.capturedAt,'X-Camera-Channel':String(channel)});return res.end(image.jpeg);}finally{snapshots--;}
   }
   if(req.method==='GET'&&url.pathname==='/api/days')return json(200,{dates:virtualDates()});
   if(req.method==='GET'&&url.pathname==='/api/info')return json(200,await client.info());
   if(req.method==='GET'&&url.pathname==='/api/recordings')return json(200,{rows:await client.day(url.searchParams.get('date'))});
   if(req.method==='POST'&&url.pathname==='/api/search')return json(200,await client.search(validateSearch(body)));
   if(req.method==='GET'&&url.pathname==='/api/exports')return json(200,{jobs:manager.list(client)});
   if(req.method==='POST'&&url.pathname==='/api/exports/batch'){
    if(!Array.isArray(body.recordIds)||!body.recordIds.length||body.recordIds.length>5000)throw failure('Select between 1 and 5000 recordings.');
    const records=[...new Set(body.recordIds)].map(id=>client.records.get(id));if(records.some(r=>!r))throw failure('Run a search and select valid recordings.');
    const count=records.reduce((sum,r)=>sum+Math.ceil((r.end-r.start)/3600),0);if(manager.queue.length+count>manager.maxQueued)throw failure('Export queue is full.',429,'EXPORT_BUSY');
    const jobs=records.flatMap(record=>{const result=[];for(let offset=0;offset<record.end-record.start;offset+=3600)result.push(manager.create(client,record,{offset,duration:Math.min(3600,record.end-record.start-offset)}));return result;});return json(202,{jobs:jobs.map(j=>manager.view(j))});
   }
   if(req.method==='POST'&&url.pathname==='/api/exports'){const record=client.records.get(body.recordId);if(!record)throw failure('Run a search and select a recording.');const job=manager.create(client,record,{offset:body.offset??0,duration:body.duration??Math.min(record.end-record.start,3600),browser:body.browser===true});return json(202,manager.view(job));}
   const match=url.pathname.match(/^\/api\/exports\/([a-f0-9]{40})(?:\/(file|cancel))?$/);
   if(match){const job=manager.get(match[1],client);
    if(req.method==='POST'&&match[2]==='cancel'){job.controller.abort();return json(200,{ok:true});}
    if(req.method==='GET'&&match[2]==='file'){
     if(job.state!=='ready')throw failure('Export is not ready.',409,'EXPORT_PENDING');const size=(await stat(job.output.file)).size;let start=0,end=size-1,status=200;
     if(req.headers.range){const r=req.headers.range.match(/^bytes=(\d+)-(\d*)$/);if(!r)throw failure('Invalid range.',416);start=Number(r[1]);end=r[2]?Math.min(Number(r[2]),size-1):size-1;if(start>=size||start>end)throw failure('Invalid range.',416);status=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${size}`);}
     res.writeHead(status,{'Content-Type':'video/mp4','Content-Length':end-start+1,'Accept-Ranges':'bytes','Content-Disposition':`${url.searchParams.get('inline')==='1'?'inline':'attachment'}; filename="${manager.filename(job)}"`});await pipeline(createReadStream(job.output.file,{start,end}),res);return;
    }
    if(req.method==='GET'&&!match[2])return json(200,manager.view(job));
   }
   if(req.method==='POST'&&url.pathname==='/api/live'){
    if(!Number.isInteger(body.channel)||body.channel<1||body.channel>config.channels)throw failure('Invalid camera.');if(streams.size>=8||(session&&session.streams.size>=4))throw failure('Too many live streams.',429,'LIVE_BUSY');
    const controller=new AbortController();streams.add(controller);session?.streams.add(controller);res.on('close',()=>controller.abort());res.writeHead(200,{'Content-Type':'application/octet-stream'});res.flushHeaders();
    try{await streamLive(captureReplay,{username:client.username,password:client.password,host:config.host,port:config.videoPort,channel:body.channel-1,stream:body.stream===0?0:1},res,{signal:controller.signal});}finally{controller.abort();streams.delete(controller);session?.streams.delete(controller);res.end();}return;
   }
   throw failure('Not found.',404,'NOT_FOUND');
  }catch(error){if(res.headersSent){res.destroy();return;}json(error.status||502,{error:error.status?error.message:'Video operation failed.',code:error.code||'MEDIA_ERROR'});}
 });
 app.on('close',()=>{clearInterval(timer);for(const c of streams)c.abort();sessions.clear();});return app;
}
export async function start(){const motion=new MotionDetector({clientProvider:getConfiguredClient,nameProvider:cameras});const server=createApp({motionDetector:motion});await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(config.port,config.listen,resolve);});console.log(`Noxis ready on port ${config.port}`);if(config.dataDir&&configured()){const resume=()=>getConfiguredClient().catch(()=>{});resume();const recoveryTimer=setInterval(resume,30000);recoveryTimer.unref();server.on('close',()=>clearInterval(recoveryTimer));}if(config.motionEnabled&&configured()){motion.start();server.on('close',()=>motion.stop());}else if(config.motionEnabled)console.warn('Détection de mouvement activée mais identifiants NVR non configurés : scan non démarré.');if(process.env.FTP_ENABLED==='true'){const {startFtp}=await import('./ftp.mjs');await startFtp(getConfiguredClient,exportsManager);}return server;}
