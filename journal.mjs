import {randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile, rename, unlink} from 'node:fs/promises';
import path from 'node:path';
import {config} from './config.mjs';

// Journal local des détections de mouvement analysées par la V2 : chaque
// épisode confirmé est enregistré avec ses classes, sa caméra, son heure,
// son image et le résultat de l'alerte (envoyée, filtrée ou échec), pour
// décider du filtrage sur des chiffres plutôt qu'au feeling. Le journal ne
// change rien aux alertes : il observe le pipeline existant.
//
// Rétention bornée par l'âge (MOTION_JOURNAL_RETENTION_DAYS, défaut 30 j)
// et par le nombre d'entrées (MOTION_JOURNAL_MAX_ENTRIES, défaut 1000) :
// les images des entrées expirées sont supprimées. Si NOXIS_DATA_DIR est
// configuré, index et images vivent dans <dataDir>/motion-journal/ et
// survivent aux redémarrages ; sinon tout reste en mémoire et l'interface
// le signale. Rien ne sort du réseau local.

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const DAY_MS = 24 * 3600 * 1000;

// Jour local (heure du conteneur, TZ) d'un horodatage, au format AAAA-MM-JJ.
export function localDay(at) {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function cleanDetection(detection) {
  if (!detection || typeof detection !== 'object') return null;
  const cls = String(detection.class || '').slice(0, 60);
  if (!cls) return null;
  const box = detection.box;
  return {
    class: cls,
    label: String(detection.label || cls).slice(0, 80),
    confidence: Number.isFinite(detection.confidence)
      ? Math.round(detection.confidence * 1000) / 1000 : null,
    box: box && [box.x, box.y, box.width, box.height].every(Number.isFinite)
      ? {x: box.x, y: box.y, width: box.width, height: box.height} : null,
    wanted: detection.wanted === true,
    ...(detection.rejectedReason
      ? {rejectedReason: String(detection.rejectedReason).slice(0, 200)} : {})
  };
}

export class JournalStore {
  constructor({dataDir = config.dataDir,
    retentionDays = config.motionJournalRetentionDays,
    maxEntries = config.motionJournalMaxEntries,
    logger = console, now = Date.now} = {}) {
    this.dataDir = dataDir || '';
    this.retentionDays = Math.min(365, Math.max(1, Math.trunc(retentionDays) || 30));
    this.maxEntries = Math.min(10000, Math.max(10, Math.trunc(maxEntries) || 1000));
    this.logger = logger;
    this.now = now;
    this.entries = []; // plus récent en premier ; image en mémoire seulement si pas de dataDir
    this.loaded = null;
    this.writes = Promise.resolve();
  }

  get persistent() { return !!this.dataDir; }
  get dir() { return path.join(this.dataDir, 'motion-journal'); }

  async load() {
    if (!this.loaded) {
      this.loaded = (async () => {
        if (!this.persistent) return;
        try {
          const raw = await readFile(path.join(this.dir, 'index.json'), 'utf8');
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            this.entries = list.filter(e => e && /^[a-f0-9]{16}$/.test(e.id || '')
              && Number.isFinite(Date.parse(e.at)));
          }
        } catch (error) {
          if (error.code !== 'ENOENT') {
            this.logger.warn?.(`Journal des détections : index illisible (${error.message}), on repart à vide`);
          }
        }
        await this.prune();
      })();
    }
    return this.loaded;
  }

  persist() {
    if (!this.persistent) return Promise.resolve();
    const payload = JSON.stringify(this.entries.map(({image, ...rest}) => rest));
    const next = this.writes.catch(() => {}).then(async () => {
      await mkdir(this.dir, {recursive: true});
      const file = path.join(this.dir, 'index.json');
      await writeFile(file + '.tmp', payload, {mode: 0o600});
      await rename(file + '.tmp', file);
    }).catch(error => {
      this.logger.warn?.(`Journal des détections : sauvegarde impossible (${error.message})`);
    });
    this.writes = next;
    return next;
  }

  async removeImage(entry) {
    if (!this.persistent || !entry?.hasImage) return;
    try { await unlink(path.join(this.dir, `${entry.id}.jpg`)); } catch { /* déjà absent */ }
  }

  // Rétention : âge maximal et nombre maximal, images supprimées avec
  // les entrées expirées. Retourne le nombre d'entrées retirées.
  async prune() {
    const cutoff = this.now() - this.retentionDays * DAY_MS;
    const kept = [];
    const removed = [];
    for (const entry of this.entries) {
      if (Date.parse(entry.at) >= cutoff && kept.length < this.maxEntries) kept.push(entry);
      else removed.push(entry);
    }
    if (!removed.length) return 0;
    this.entries = kept;
    for (const entry of removed) await this.removeImage(entry);
    await this.persist();
    return removed.length;
  }

  // Enregistre un épisode de mouvement analysé. Ne lève jamais : l'alerte
  // prime sur le journal. Sans image exploitable, l'entrée est quand même
  // journalisée, honnêtement sans image.
  async add({channel, camera, changedPct = null, zone = null, detections = [],
    alert = 'sent', alertReason = '', alertError = null, jpeg = null} = {}) {
    try {
      await this.load();
      const clean = (Array.isArray(detections) ? detections : [])
        .map(cleanDetection).filter(Boolean);
      const primary = clean.find(d => d.wanted) || clean[0] || null;
      const at = new Date(this.now());
      const entry = {
        id: randomBytes(8).toString('hex'),
        at: at.toISOString(),
        day: localDay(at),
        channel,
        camera: camera || `Camera ${channel}`,
        changedPct,
        zone: zone && typeof zone === 'object'
          ? {id: String(zone.id || ''), name: String(zone.name || '')} : null,
        detections: clean,
        primaryClass: primary ? primary.class : 'none',
        primaryLabel: primary ? primary.label : 'aucun objet',
        alert: ['sent', 'filtered', 'failed'].includes(alert) ? alert : 'sent',
        alertReason: String(alertReason || '').slice(0, 200),
        alertError: alertError ? String(alertError).slice(0, 200) : null,
        hasImage: false
      };
      if (jpeg?.length && jpeg.length <= MAX_IMAGE_BYTES) {
        if (this.persistent) {
          await mkdir(this.dir, {recursive: true});
          await writeFile(path.join(this.dir, `${entry.id}.jpg`), jpeg, {mode: 0o600});
        } else {
          entry.image = Buffer.from(jpeg);
        }
        entry.hasImage = true;
      }
      this.entries.unshift(entry);
      await this.prune();
      await this.persist();
      return this.view(entry);
    } catch (error) {
      this.logger.warn?.(`Journal des détections : enregistrement impossible (${error.message})`);
      return null;
    }
  }

  view(entry) {
    const {image, ...rest} = entry;
    return rest;
  }

  async get(id) {
    await this.load();
    return this.entries.find(e => e.id === id) || null;
  }

  async image(id) {
    const entry = await this.get(id);
    if (!entry?.hasImage) return null;
    if (entry.image) return entry.image;
    try {
      return await readFile(path.join(this.dir, `${entry.id}.jpg`));
    } catch {
      return null;
    }
  }

  // Résumé par jour et par classe sur la période demandée. Chaque détection
  // compte pour sa classe ; un épisode sans détection compte une fois en
  // classe « none » (aucun objet), pour que les filtrés restent visibles.
  async summary({days = this.retentionDays, channel = null, limit = 50} = {}) {
    await this.load();
    await this.prune();
    const span = Math.min(this.retentionDays, Math.max(1, Math.trunc(days) || this.retentionDays));
    const cutoff = this.now() - span * DAY_MS;
    const wantedChannel = Number.isInteger(channel) ? channel : null;
    const selected = this.entries.filter(e => Date.parse(e.at) >= cutoff
      && (wantedChannel === null || e.channel === wantedChannel));
    const byDay = new Map();
    const totals = {};
    const alerts = {sent: 0, filtered: 0, failed: 0};
    for (const entry of selected) {
      const day = entry.day || localDay(entry.at);
      if (!byDay.has(day)) byDay.set(day, {day, entries: 0, classes: {}, alerts: {sent: 0, filtered: 0, failed: 0}});
      const bucket = byDay.get(day);
      bucket.entries++;
      if (alerts[entry.alert] !== undefined) {
        alerts[entry.alert]++;
        bucket.alerts[entry.alert]++;
      }
      const classes = entry.detections?.length
        ? entry.detections.map(d => d.class) : ['none'];
      for (const cls of classes) {
        bucket.classes[cls] = (bucket.classes[cls] || 0) + 1;
        totals[cls] = (totals[cls] || 0) + 1;
      }
    }
    const cap = Math.min(200, Math.max(1, Math.trunc(limit) || 50));
    return {
      persistent: this.persistent,
      retentionDays: this.retentionDays,
      maxEntries: this.maxEntries,
      days: span,
      channel: wantedChannel,
      totalEntries: selected.length,
      totals,
      alerts,
      byDay: [...byDay.values()].sort((a, b) => b.day.localeCompare(a.day)),
      entries: selected.slice(0, cap).map(e => this.view(e))
    };
  }
}
