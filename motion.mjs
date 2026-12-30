import {spawn} from 'node:child_process';
import {config} from './config.mjs';
import {ffmpeg} from './media.mjs';
import {captureReplay} from './replay.mjs';
import {takeSnapshot} from './snapshot.mjs';
import {ObjectDetector, parseObjectClasses} from './objects.mjs';
import {SnowdropClient} from './snowdrop.mjs';
import {EventStore} from './events.mjs';
import {JournalStore} from './journal.mjs';
import {MediaMtxClient} from './mediamtx.mjs';
import {ZoneStore} from './zones.mjs';
import {SupervisionStore} from './supervision.mjs';

// Détection de changement (V1) : comparaison de frames grises 160x90 issues du
// flux secondaire, rapport warn/ok vers l'API de monitoring. L'image jointe
// vient d'un tampon circulaire de JPEG couleur du même flux (640 px de large,
// 2 images/seconde, quelques secondes en mémoire) : c'est la scène au moment
// du mouvement, pas une capture prise après coup. La zone qui a bougé y est
// entourée en rouge. Des zones de détection par caméra peuvent restreindre
// la recherche de différences (voir zones.mjs) ; sans zone active, pleine
// image comme avant. Des tranches horaires par caméra et un mode absence
// « Surveille tout » décident quand chaque caméra supervise (voir
// supervision.mjs) ; par défaut, toujours. Aucun jeton (réseau local).

export const FRAME_WIDTH = 160;
export const FRAME_HEIGHT = 90;
export const FRAME_SIZE = FRAME_WIDTH * FRAME_HEIGHT;
const PIXEL_THRESHOLD = 25; // écart absolu minimal pour un pixel « changé »
const GLOBAL_CHANGE_PCT = 40; // au-delà : bascule jour/nuit probable, ignorée
export const IMAGE_WIDTH = 640; // largeur des JPEG du tampon (hauteur selon le flux)
const IMAGE_BUFFER_MAX = 8; // images gardées par canal : ~4 s à 2 images/s
const IMAGE_BUFFER_BYTES = 2 * 1024 * 1024; // borne mémoire par canal
const IMAGE_MAX_AGE_MS = 3000; // au-delà, l'image tampon n'est plus « au moment »

// Pourcentage de pixels dont l'écart absolu dépasse le seuil.
export function changedPercent(previous, current, threshold = PIXEL_THRESHOLD) {
  if (!previous || !current || previous.length !== current.length || !current.length) return 0;
  let changed = 0;
  for (let i = 0; i < current.length; i++) {
    if (Math.abs(current[i] - previous[i]) > threshold) changed++;
  }
  return (changed / current.length) * 100;
}

// Boîte englobante des pixels changés, en coordonnées de la frame grise
// (160x90), ou null si rien n'a changé. Inclut l'ancienne et la nouvelle
// position de ce qui bouge, ce qui est voulu pour l'annotation.
export function changedBox(previous, current, threshold = PIXEL_THRESHOLD,
    width = FRAME_WIDTH, height = FRAME_HEIGHT) {
  if (!previous || !current || previous.length !== current.length || !current.length) return null;
  let minX = width, minY = height, maxX = -1, maxY = -1, changed = 0;
  for (let i = 0; i < current.length; i++) {
    if (Math.abs(current[i] - previous[i]) <= threshold) continue;
    changed++;
    const x = i % width, y = (i / width) | 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!changed) return null;
  return {x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1,
    pct: (changed / current.length) * 100};
}

// Comme changedBox, mais restreint aux zones actives (coordonnées relatives
// 0..1). Le pourcentage est rapporté à la surface couverte par l'union des
// zones, pas à l'image entière : une petite zone garde une sensibilité
// comparable. Retourne aussi la zone ayant le plus de pixels changés, pour
// nommer celle qui a déclenché. Sans zone active, équivalent à changedBox.
export function changedBoxInZones(previous, current, zones,
    threshold = PIXEL_THRESHOLD, width = FRAME_WIDTH, height = FRAME_HEIGHT) {
  const active = (zones || []).filter(z => z && z.enabled !== false);
  if (!active.length) {
    const box = changedBox(previous, current, threshold, width, height);
    return box ? {...box, zone: null} : null;
  }
  if (!previous || !current || previous.length !== current.length || !current.length) return null;
  // Rectangles en pixels de la frame grise, bornés à l'image.
  const rects = active.map(zone => {
    const x0 = Math.max(0, Math.floor(zone.x * width));
    const y0 = Math.max(0, Math.floor(zone.y * height));
    const x1 = Math.min(width, Math.ceil((zone.x + zone.width) * width));
    const y1 = Math.min(height, Math.ceil((zone.y + zone.height) * height));
    return {zone, x0, y0, x1, y1, changed: 0};
  }).filter(r => r.x1 > r.x0 && r.y1 > r.y0);
  if (!rects.length) return null;
  let minX = width, minY = height, maxX = -1, maxY = -1, changed = 0, area = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let inside = false;
      for (const r of rects) {
        if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) { inside = true; break; }
      }
      if (!inside) continue;
      area++;
      const i = y * width + x;
      if (Math.abs(current[i] - previous[i]) <= threshold) continue;
      changed++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (const r of rects) {
        if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) r.changed++;
      }
    }
  }
  if (!changed || !area) return null;
  const main = rects.reduce((best, r) => r.changed > (best?.changed || 0) ? r : best, null);
  return {x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1,
    pct: (changed / area) * 100,
    zone: main && main.changed ? {id: main.zone.id, name: main.zone.name || ''} : null};
}

export function unionBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return {x, y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
    pct: Math.max(a.pct || 0, b.pct || 0)};
}

// Met la boîte (coordonnées frame grise) à l'échelle de l'image jointe, avec
// une marge, bornée à l'image. Retourne null si la zone couvre presque toute
// l'image : un cadre plein n'apprend rien.
export function scaleBox(box, imageWidth, imageHeight,
    frameWidth = FRAME_WIDTH, frameHeight = FRAME_HEIGHT) {
  if (!box || !imageWidth || !imageHeight) return null;
  const sx = imageWidth / frameWidth, sy = imageHeight / frameHeight;
  const margin = Math.max(4, Math.round(imageWidth * 0.01));
  const x = Math.max(0, Math.floor(box.x * sx) - margin);
  const y = Math.max(0, Math.floor(box.y * sy) - margin);
  const right = Math.min(imageWidth, Math.ceil((box.x + box.width) * sx) + margin);
  const bottom = Math.min(imageHeight, Math.ceil((box.y + box.height) * sy) + margin);
  const width = right - x, height = bottom - y;
  if (width <= 0 || height <= 0) return null;
  if (width >= imageWidth * 0.95 && height >= imageHeight * 0.95) return null;
  return {x, y, width, height};
}

// Dimensions d'un JPEG, lues dans le marqueur SOF, sans décodage.
export function jpegSize(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > buffer.length) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7)};
    }
    offset += 2 + length;
  }
  return null;
}

// Dessine le rectangle rouge sur le JPEG via ffmpeg drawbox (ré-encodage).
// En cas d'échec, retourne l'image d'origine : l'alerte prime sur l'annotation.
export function annotateJpeg(jpeg, box, options = {}) {
  const size = jpegSize(jpeg);
  const scaled = size && scaleBox(box, size.width, size.height);
  if (!scaled) return Promise.resolve(jpeg);
  return annotateJpegBox(jpeg, scaled, options);
}

// Dessine un rectangle rouge déjà en coordonnées de l'image (boîte d'objet).
export function annotateJpegBox(jpeg, scaled, {spawnImpl = spawn, timeoutMs = 5000} = {}) {
  const size = jpegSize(jpeg);
  if (!size || !scaled) return Promise.resolve(jpeg);
  const thickness = Math.max(2, Math.round(size.width / 200));
  return new Promise(resolve => {
    let child, chunks = [], settled = false;
    const finish = result => { if (!settled) { settled = true; clearTimeout(timer); resolve(result); } };
    const timer = setTimeout(() => { child?.kill(); finish(jpeg); }, timeoutMs);
    timer.unref?.();
    try {
      child = spawnImpl(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin',
        '-i', 'pipe:0', '-frames:v', '1', '-an',
        '-vf', `drawbox=x=${scaled.x}:y=${scaled.y}:w=${scaled.width}:h=${scaled.height}:color=red:thickness=${thickness}`,
        '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '4', 'pipe:1'],
        {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
    } catch { finish(jpeg); return; }
    child.on('error', () => finish(jpeg));
    child.stdin.on('error', () => {});
    child.stdout.on('data', chunk => {
      chunks.push(chunk);
      if (Buffer.concat(chunks).length > 8 * 1024 * 1024) { child.kill(); finish(jpeg); }
    });
    child.on('close', code => {
      const out = Buffer.concat(chunks);
      finish(code === 0 && jpegSize(out) ? out : jpeg);
    });
    child.stdin.end(jpeg);
  });
}

const sleep = (ms, signal) => new Promise(resolve => {
  const timer = setTimeout(resolve, ms);
  timer.unref?.();
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, {once: true});
});

// Source par défaut : flux live secondaire du NVR décodé par un seul ffmpeg
// en deux sorties synchronisées à 2 images/seconde : frames grises brutes
// 160x90 pour la détection (pipe:1) et JPEG couleur 640 px pour le tampon
// d'images au moment du mouvement (pipe:3).
export function nvrGrayFrameSource({clientProvider, reader = captureReplay} = {}) {
  return async (channel, onGrayFrame, signal, onJpegFrame) => {
    const client = await clientProvider();
    let decoder, buffer = Buffer.alloc(0), jpegBuffer = Buffer.alloc(0);
    try {
      await reader({
        host: config.host, port: config.videoPort,
        username: client.username, password: client.password,
        channel: channel - 1, stream: 1, mode: 'live', signal,
        onFrame: frame => {
          if (!decoder) {
            if (!frame.key) return;
            if (!['H264', 'H265'].includes(frame.codec)) throw new Error('Codec vidéo non pris en charge.');
            decoder = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin',
              '-fflags', 'nobuffer', '-flags', 'low_delay', '-probesize', '32768', '-analyzeduration', '0',
              '-f', frame.codec === 'H265' ? 'hevc' : 'h264', '-i', 'pipe:0', '-an',
              '-filter_complex',
              `[0:v]fps=2,split=2[gray][color];[gray]scale=${FRAME_WIDTH}:${FRAME_HEIGHT},format=gray[grayout];[color]scale='min(${IMAGE_WIDTH},iw)':-2[colorout]`,
              '-map', '[grayout]', '-threads', '1', '-f', 'rawvideo', 'pipe:1',
              '-map', '[colorout]', '-threads', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '5', 'pipe:3'],
              {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore', 'pipe']});
            decoder.on('error', () => {});
            decoder.stdin.on('error', () => {});
            decoder.stdout.on('data', chunk => {
              buffer = Buffer.concat([buffer, chunk]);
              while (buffer.length >= FRAME_SIZE) {
                onGrayFrame(buffer.subarray(0, FRAME_SIZE));
                buffer = buffer.subarray(FRAME_SIZE);
              }
            });
            decoder.stdio[3].on('data', chunk => {
              jpegBuffer = Buffer.concat([jpegBuffer, chunk]);
              for (;;) {
                const start = jpegBuffer.indexOf(Buffer.from([255, 216]));
                if (start < 0) { jpegBuffer = jpegBuffer.subarray(-1); break; }
                const end = jpegBuffer.indexOf(Buffer.from([255, 217]), start + 2);
                if (end < 0) {
                  if (jpegBuffer.length > 4 * 1024 * 1024) jpegBuffer = Buffer.alloc(0);
                  break;
                }
                onJpegFrame?.(jpegBuffer.subarray(start, end + 2));
                jpegBuffer = jpegBuffer.subarray(end + 2);
              }
            });
          }
          if (decoder.stdin.writableLength > 8 * 1024 * 1024) throw new Error('Le décodage ne suit pas le flux.');
          decoder.stdin.write(frame.data);
        }
      });
    } finally {
      decoder?.kill();
    }
  };
}

export class MotionDetector {
  constructor({
    enabled = config.motionEnabled,
    channels = config.motionChannels,
    sensitivity = config.motionSensitivity,
    cooldownMs = config.motionCooldownS * 1000,
    annotate = config.motionAnnotate !== false,
    annotateFn = annotateJpeg,
    annotateBoxFn = annotateJpegBox,
    objectDetector,
    snowdrop,
    eventStore,
    journalStore,
    mediamtxClient,
    zoneStore,
    supervisionStore,
    snowdropUrl = config.snowdropUrl,
    snowdropTimeoutMs = config.snowdropTimeoutS * 1000,
    reportUrl = config.monitorReportUrl,
    clientProvider,
    frameSource,
    reader = captureReplay,
    snapshotFn = takeSnapshot,
    fetchImpl = fetch,
    nameProvider,
    logger = console,
    now = Date.now
  } = {}) {
    this.enabled = enabled;
    this.channels = channels?.length ? channels : Array.from({length: config.channels}, (_, i) => i + 1);
    this.sensitivity = sensitivity;
    this.cooldownMs = cooldownMs;
    this.annotate = annotate;
    this.annotateFn = annotateFn;
    this.annotateBoxFn = annotateBoxFn;
    this.objectDetector = objectDetector || new ObjectDetector({
      imageSizeFn: jpegSize,
      classes: parseObjectClasses((config.motionObjectClasses || []).join(',')),
      logger
    });
    this.snowdrop = snowdrop || new SnowdropClient({url: snowdropUrl, timeoutMs: snowdropTimeoutMs, fetchImpl, logger});
    // Derniers événements pour l'enrôlement assisté depuis la page web.
    this.events = eventStore || new EventStore({logger, now});
    // Journal local des détections par classe (observation seulement,
    // aucun effet sur les alertes ni sur le filtrage).
    this.journal = journalStore || new JournalStore({logger, now});
    this.journal.load().catch(() => {});
    // Statuts de chemin MediaMTX pour la vue santé (lecture seule,
    // inconnu explicite si MediaMTX ne répond pas).
    this.mediamtx = mediamtxClient || new MediaMtxClient({fetchImpl, now});
    // Zones de détection par caméra (rectangles définis dans l'interface).
    this.zones = zoneStore || new ZoneStore({logger});
    this.zones.load().catch(() => {});
    // Tranches horaires par caméra + mode absence « Surveille tout ».
    this.supervision = supervisionStore || new SupervisionStore({logger});
    this.supervision.load().catch(() => {});
    this.reportUrl = reportUrl;
    this.clientProvider = clientProvider;
    this.frameSource = frameSource || nvrGrayFrameSource({clientProvider, reader});
    this.snapshotFn = snapshotFn;
    this.fetchImpl = fetchImpl;
    this.nameProvider = nameProvider;
    this.logger = logger;
    this.now = now;
    this.states = new Map();
    this.controller = null;
    this.loops = [];
    this.startedAt = null;
  }

  state(channel) {
    if (!this.states.has(channel)) {
      this.states.set(channel, {previous: null, streak: 0, pendingBox: null, pendingZone: null, images: [], alerting: false, lastWarnAt: 0, lastMotionAt: 0, okTimer: null,
        scanning: false, lastFrameAt: 0, lastMotionPct: null, lastError: null, lastReport: null, lastObject: null, lastSnowdrop: null});
    }
    return this.states.get(channel);
  }

  start() {
    if (!this.enabled) return false;
    if (this.controller) return true;
    this.controller = new AbortController();
    this.startedAt = this.now();
    const {signal} = this.controller;
    this.loops = this.channels.map(channel => this.runChannel(channel, signal));
    this.logger.log?.(`Détection de mouvement active sur les canaux ${this.channels.join(', ')}`);
    return true;
  }

  async stop() {
    this.controller?.abort();
    for (const state of this.states.values()) if (state.okTimer) clearTimeout(state.okTimer);
    await Promise.allSettled(this.loops);
    this.controller = null;
    this.loops = [];
    this.startedAt = null;
    for (const state of this.states.values()) { state.scanning = false; state.images = []; state.pendingBox = null; state.pendingZone = null; }
  }

  // Tampon circulaire borné des JPEG couleur récents du flux de détection.
  addImage(channel, jpeg) {
    if (!jpeg?.length || jpeg.length > IMAGE_BUFFER_BYTES) return;
    const state = this.state(channel);
    state.images.push({at: this.now(), jpeg: Buffer.from(jpeg)});
    let bytes = state.images.reduce((sum, image) => sum + image.jpeg.length, 0);
    while (state.images.length > IMAGE_BUFFER_MAX || bytes > IMAGE_BUFFER_BYTES) {
      bytes -= state.images.shift().jpeg.length;
    }
  }

  // Image la plus récente du tampon si elle date bien du moment du mouvement.
  bufferedImage(channel) {
    const images = this.state(channel).images;
    const latest = images[images.length - 1];
    return latest && this.now() - latest.at <= IMAGE_MAX_AGE_MS ? latest.jpeg : null;
  }

  async runChannel(channel, signal) {
    let backoff = 1000;
    const state = this.state(channel);
    while (!signal.aborted) {
      try {
        state.scanning = true;
        await this.frameSource(channel,
          frame => { this.onFrame(channel, frame).catch(() => {}); },
          signal,
          jpeg => this.addImage(channel, jpeg));
        backoff = 1000;
        if (!signal.aborted) state.lastError = 'Flux vidéo terminé, reconnexion…';
      } catch (error) {
        if (!signal.aborted) {
          state.lastError = String(error.message || error).slice(0, 120);
          this.logger.warn?.(`Mouvement caméra ${channel} : flux interrompu (${error.message}), reconnexion…`);
        }
      } finally {
        state.scanning = false;
        state.images = [];
        state.previous = null;
        state.streak = 0;
        state.pendingBox = null;
        state.pendingZone = null;
      }
      if (!signal.aborted) {
        await sleep(backoff, signal);
        backoff = Math.min(backoff * 2, 30000);
      }
    }
  }

  async onFrame(channel, frame, jpeg) {
    const state = this.state(channel);
    state.lastFrameAt = this.now();
    state.lastError = null;
    if (jpeg) this.addImage(channel, jpeg);
    const current = Buffer.from(frame);
    if (!state.previous) { state.previous = current; return; }
    // Hors tranche horaire (et hors absence) : détection en pause pour
    // cette caméra, ni alerte ni événement. La frame de référence suit
    // quand même, pour ne pas déclencher sur le changement accumulé au
    // retour dans la plage.
    if (!this.supervision.supervisedAt(channel, new Date(this.now()))) {
      state.previous = current;
      state.streak = 0; state.pendingBox = null; state.pendingZone = null;
      return;
    }
    const box = changedBoxInZones(state.previous, current, this.zones.activeZones(channel));
    const pct = box ? box.pct : 0;
    state.previous = current;
    if (pct > GLOBAL_CHANGE_PCT) { state.streak = 0; state.pendingBox = null; state.pendingZone = null; return; } // bascule jour/nuit
    if (pct <= this.sensitivity) { state.streak = 0; state.pendingBox = null; state.pendingZone = null; return; }
    state.streak++;
    state.pendingBox = unionBox(state.pendingBox, box);
    if (box.zone) state.pendingZone = box.zone;
    state.lastMotionAt = this.now();
    state.lastMotionPct = Math.round(pct * 10) / 10;
    if (state.streak < 2) return; // confirmation sur 2 frames consécutives
    if (state.alerting) { this.scheduleOk(channel); return; }
    if (this.now() - state.lastWarnAt < this.cooldownMs) return; // cooldown anti-spam
    state.alerting = true;
    state.lastWarnAt = this.now();
    const motionBox = state.pendingBox;
    const motionZone = state.pendingZone;
    state.pendingBox = null;
    state.pendingZone = null;
    const sent = await this.sendWarn(channel, pct, motionBox, motionZone);
    if (sent) this.scheduleOk(channel); // après l'envoi : le ok ne doit jamais précéder le warn
    else { state.alerting = false; state.streak = 0; } // filtré (V2 strict) : pas d'épisode, cooldown conservé
  }

  scheduleOk(channel) {
    const state = this.state(channel);
    if (state.okTimer) clearTimeout(state.okTimer);
    state.okTimer = setTimeout(() => {
      state.okTimer = null;
      if (!state.alerting) return;
      if (this.now() - state.lastMotionAt < this.cooldownMs) { this.scheduleOk(channel); return; }
      state.alerting = false;
      state.streak = 0;
      this.sendOk(channel).catch(() => {});
    }, this.cooldownMs);
    state.okTimer.unref?.();
  }

  recordReport(channel, status, ok, error, photo) {
    this.state(channel).lastReport = {at: new Date(this.now()).toISOString(), status, ok, error, photo};
  }

  // État consultable par l'interface web : mémoire uniquement, aucun secret.
  status() {
    const now = this.now();
    const iso = ts => ts ? new Date(ts).toISOString() : null;
    return {
      enabled: this.enabled,
      running: !!this.controller,
      startedAt: iso(this.startedAt),
      sensitivity: this.sensitivity,
      objects: this.objectDetector.status(),
      snowdrop: this.snowdrop.status(),
      cooldownS: Math.round(this.cooldownMs / 1000),
      zonesPersistent: this.zones.persistent,
      journal: {persistent: this.journal.persistent,
        retentionDays: this.journal.retentionDays,
        maxEntries: this.journal.maxEntries},
      supervision: this.supervision.state(new Date(now)),
      channels: this.channels.map(channel => {
        const state = this.state(channel);
        const frameAgeMs = state.lastFrameAt ? now - state.lastFrameAt : null;
        const schedule = this.supervision.schedule(channel);
        const supervised = this.supervision.supervisedAt(channel, new Date(now));
        let scanState;
        if (!this.enabled) scanState = 'disabled';
        else if (!this.controller) scanState = 'stopped';
        else if (!supervised) scanState = 'offhours';
        else if (state.alerting) scanState = 'alert';
        else if (state.scanning && frameAgeMs !== null && frameAgeMs < 10000) scanState = 'scanning';
        else if (state.scanning && frameAgeMs === null) scanState = 'starting';
        else scanState = 'reconnecting';
        return {
          channel,
          state: scanState,
          scanning: state.scanning && frameAgeMs !== null && frameAgeMs < 10000,
          alerting: state.alerting,
          lastFrameAt: iso(state.lastFrameAt),
          lastMotionAt: iso(state.lastMotionAt),
          lastMotionPct: state.lastMotionPct,
          lastError: state.lastError,
          lastReport: state.lastReport,
          lastObject: state.lastObject,
          lastSnowdrop: state.lastSnowdrop,
          zones: this.zones.zones(channel),
          supervision: {...schedule, supervised,
            absenceForced: supervised && this.supervision.absenceActive(new Date(now))}
        };
      })
    };
  }

  // État complet avec les statuts MediaMTX par caméra (lecteurs et
  // enregistrement du chemin, ou inconnu explicite).
  async statusAsync() {
    const base = this.status();
    const mediamtx = await this.mediamtx.status(this.channels)
      .catch(() => ({configured: this.mediamtx.configured,
        version: '1.22.1',
        channels: this.channels.map(channel => ({
          channel, path: this.mediamtx.pathFor(channel), state: 'unknown',
          readerCount: null, recording: null, reason: 'unreachable'}))}));
    const byChannel = new Map(mediamtx.channels.map(c => [c.channel, c]));
    return {...base,
      mediamtx: {configured: mediamtx.configured, version: mediamtx.version},
      channels: base.channels.map(channel => ({
        ...channel, mediamtx: byChannel.get(channel.channel) || null}))};
  }

  async cameraName(channel) {
    try {
      const list = await this.nameProvider?.();
      return list?.find(c => c.channel === channel)?.name || `Camera ${channel}`;
    } catch { return `Camera ${channel}`; }
  }

  // Retourne true si le rapport warn est parti (ou a été tenté), false si
  // l'événement a été filtré par la détection d'objets en mode strict.
  async sendWarn(channel, pct, box = null, zone = null) {
    const name = await this.cameraName(channel);
    const metadata = {
      server: 'noxis', check: `camera-${channel}`, status: 'warn',
      title: `Mouvement détecté — ${name}`,
      message: zone
        ? `${pct.toFixed(1)} % de la zone${zone.name ? ` « ${zone.name} »` : ''} a changé`
        : `${pct.toFixed(1)} % de l'image a changé`,
      data: {channel, changed_pct: Math.round(pct * 10) / 10,
        ...(zone ? {motion_zone: {id: zone.id, name: zone.name || ''}} : {})}
    };
    // Image du tampon : la scène au moment du mouvement. Capture immédiate
    // seulement en repli si le tampon est vide ou trop vieux.
    let jpeg = this.bufferedImage(channel);
    if (!jpeg) {
      try {
        const client = await this.clientProvider();
        ({jpeg} = await this.snapshotFn(client, channel));
      } catch (error) {
        this.logger.warn?.(`Mouvement caméra ${channel} : capture impossible (${error.message}), rapport sans photo`);
      }
    }
    // V2 : analyse d'objets sur l'image de l'événement, avant envoi.
    // Échec du modèle = repli V1, l'alerte part quand même.
    let objectBox = null;
    let mainObject = null;
    // Journal des détections : collecte en parallèle, sans changer ni
    // l'alerte ni le filtrage. Image d'origine conservée pour le journal.
    const journalJpeg = jpeg;
    let journalDetections = [];
    let journalReason = !jpeg ? 'no_image'
      : !this.objectDetector.enabled ? 'objects_disabled'
      : 'object_analysis_unavailable';
    const recordJournal = (alert, alertError = null) => this.journal.add({
      channel, camera: name,
      changedPct: Math.round(pct * 10) / 10,
      zone: zone ? {id: zone.id, name: zone.name || ''} : null,
      detections: journalDetections,
      alert, alertReason: journalReason, alertError,
      jpeg: journalJpeg
    }).catch(() => null);
    if (jpeg && this.objectDetector.enabled) {
      const analysis = await this.objectDetector.detect(jpeg);
      if (analysis) {
        const {detections, wanted, rejected = [], inferenceMs} = analysis;
        if (rejected.length) {
          metadata.data.rejected_objects = rejected.map(d => ({
            class: d.class, label: d.label, confidence: d.confidence,
            box: d.box, reason: d.reason
          }));
          this.logger.log?.(`Mouvement caméra ${channel} : boîte personne rejetée (${rejected.map(d => d.reason).join(' ; ')})`);
        }
        this.state(channel).lastObject = {
          at: new Date(this.now()).toISOString(), inferenceMs,
          objects: detections.map(d => ({class: d.class, label: d.label, confidence: d.confidence}))
        };
        metadata.data.objects = detections.map(d => ({
          class: d.class, label: d.label, confidence: d.confidence, box: d.box
        }));
        metadata.data.inference_ms = inferenceMs;
        journalDetections = detections.map(d => {
          const rejectedOne = rejected.find(r => r.class === d.class
            && r.confidence === d.confidence
            && JSON.stringify(r.box) === JSON.stringify(d.box));
          return {...d,
            wanted: wanted.some(w => w.class === d.class
              && w.confidence === d.confidence
              && JSON.stringify(w.box) === JSON.stringify(d.box)),
            ...(rejectedOne ? {rejectedReason: rejectedOne.reason} : {})};
        });
        if (wanted.length) {
          const main = wanted[0];
          mainObject = {class: main.class, label: main.label, confidence: main.confidence, box: main.box};
          const others = wanted.slice(1).map(d => d.label);
          const feminine = ['person','car','motorcycle','truck','bus'].includes(main.class);
          metadata.title = `${main.label[0].toUpperCase()}${main.label.slice(1)} détecté${feminine ? 'e' : ''} — ${name}`;
          metadata.message = `${main.label} (confiance ${Math.round(main.confidence * 100)} %)` +
            (others.length ? `, aussi : ${[...new Set(others)].join(', ')}` : '') +
            ` · ${pct.toFixed(1)} % ${zone ? 'de la zone' + (zone.name ? ` « ${zone.name} »` : '') : "de l'image"} a changé`;
          objectBox = main.box;
          journalReason = 'wanted_object';
        } else if (this.objectDetector.filter) {
          journalReason = 'no_wanted_object_strict_filter';
          await recordJournal('filtered');
          this.logger.log?.(`Mouvement caméra ${channel} : aucun objet voulu détecté, alerte filtrée`);
          return false;
        } else {
          journalReason = 'no_wanted_object_filter_off';
          metadata.message = `Objet non identifié · ${pct.toFixed(1)} % ${zone ? 'de la zone' + (zone.name ? ` « ${zone.name} »` : '') : "de l'image"} a changé`;
        }
      }
    }
    // Snowdrop : description libre + entités connues, sur l'image non
    // annotée, avant le rapport. Échec ou timeout = alerte inchangée.
    let snowdropAnalysis = null;
    if (jpeg && this.snowdrop.enabled) {
      const analysis = await this.snowdrop.analyze(jpeg, {now: this.now});
      snowdropAnalysis = analysis;
      this.state(channel).lastSnowdrop = this.snowdrop.last;
      if (analysis) {
        metadata.data.snowdrop = {
          description: analysis.description,
          known: analysis.known,
          known_status: analysis.known_status,
          unknown_persons: analysis.unknown_persons,
          known_candidates: analysis.known_candidates,
          tags: analysis.tags,
          timings_ms: analysis.timings_ms,
          ...(analysis.warnings.length ? {warnings: analysis.warnings} : {})
        };
        const knownNames = analysis.known.map(k => k.name);
        // Personne détectée mais aucune entité ne passe seuil et marge
        // chez Snowdrop : explicitement inconnue, jamais le nom le plus
        // proche. Repli anciennes versions : personne détectée localement
        // et aucun connu renvoyé = inconnue aussi.
        const unknownPersons = analysis.unknown_persons > 0
          || ['unknown', 'uncertain'].includes(analysis.known_status)
          || (!knownNames.length && mainObject?.class === 'person');
        if (knownNames.length && unknownPersons) {
          metadata.title = `${knownNames.join(', ')}, personne inconnue — ${name}`;
        } else if (knownNames.length) {
          metadata.title = `${knownNames.join(', ')} — ${name}`;
        } else if (unknownPersons) {
          metadata.title = `Personne inconnue — ${name}`;
        }
        const parts = [];
        if (knownNames.length) parts.push(`Reconnu : ${knownNames.join(', ')}`);
        if (unknownPersons) {
          const uncertain = (analysis.known_candidates || [])
            .filter(c => c.uncertain).map(c => c.name);
          parts.push(uncertain.length
            ? `Personne inconnue (incertitude entre ${uncertain.join(' et ')})`
            : 'Personne inconnue');
        }
        if (analysis.description) parts.push(analysis.description);
        if (parts.length) metadata.message = `${parts.join(' · ')} · ${metadata.message}`;
      }
    }
    // Événement conservé pour l'enrôlement assisté : image non annotée,
    // avant le cadre rouge. Sans boîte d'objet détecté, jamais proposé à
    // l'apprentissage, même si le filtrage strict est désactivé et que
    // l'alerte part quand même. Un échec d'enregistrement ne bloque pas
    // l'alerte.
    if (jpeg && mainObject?.box) {
      await this.events.add({
        channel, camera: name,
        zone: zone ? {id: zone.id, name: zone.name || ''} : null,
        changedPct: Math.round(pct * 10) / 10,
        object: mainObject,
        snowdrop: snowdropAnalysis
          ? {known: snowdropAnalysis.known, description: snowdropAnalysis.description,
             known_status: snowdropAnalysis.known_status,
             unknown_persons: snowdropAnalysis.unknown_persons}
          : null,
        jpeg
      });
    }
    if (jpeg && this.annotate) {
      try {
        // Cadre de l'objet détecté si on en a un, sinon zone de mouvement.
        jpeg = objectBox ? await this.annotateBoxFn(jpeg, objectBox)
          : box ? await this.annotateFn(jpeg, box) : jpeg;
      } catch { /* image d'origine conservée */ }
    }
    let alertOutcome = 'sent';
    let alertError = null;
    try {
      let response;
      if (jpeg) {
        const form = new FormData();
        form.append('metadata', JSON.stringify(metadata));
        form.append('media', new Blob([jpeg], {type: 'image/jpeg'}), `camera-${channel}.jpg`);
        response = await this.fetchImpl(this.reportUrl, {method: 'POST', body: form, signal: AbortSignal.timeout(10000)});
      } else {
        response = await this.fetchImpl(this.reportUrl, {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(metadata), signal: AbortSignal.timeout(10000)
        });
      }
      this.recordReport(channel, 'warn', response.ok, response.ok ? null : `HTTP ${response.status}`, !!jpeg);
      if (!response.ok) {
        alertOutcome = 'failed';
        alertError = `HTTP ${response.status}`;
        this.logger.warn?.(`Mouvement caméra ${channel} : rapport refusé (HTTP ${response.status})`);
      }
    } catch (error) {
      alertOutcome = 'failed';
      alertError = String(error.message || error).slice(0, 120);
      this.recordReport(channel, 'warn', false, alertError, !!jpeg);
      this.logger.warn?.(`Mouvement caméra ${channel} : envoi du rapport impossible (${error.message})`);
    }
    await recordJournal(alertOutcome, alertError);
    return true;
  }

  async sendOk(channel) {
    const name = await this.cameraName(channel);
    try {
      const response = await this.fetchImpl(this.reportUrl, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          server: 'noxis', check: `camera-${channel}`, status: 'ok',
          title: `Retour au calme — ${name}`, message: 'Plus de mouvement détecté',
          data: {channel}
        }),
        signal: AbortSignal.timeout(10000)
      });
      this.recordReport(channel, 'ok', response.ok, response.ok ? null : `HTTP ${response.status}`, false);
      if (!response.ok) this.logger.warn?.(`Mouvement caméra ${channel} : rapport ok refusé (HTTP ${response.status})`);
    } catch (error) {
      this.recordReport(channel, 'ok', false, String(error.message || error).slice(0, 120), false);
      this.logger.warn?.(`Mouvement caméra ${channel} : envoi du rapport ok impossible (${error.message})`);
    }
  }
}

export function startMotion(clientProvider, {nameProvider} = {}) {
  const detector = new MotionDetector({clientProvider, nameProvider});
  detector.start();
  return detector;
}
