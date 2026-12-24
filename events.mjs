import {randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile, rename, unlink} from 'node:fs/promises';
import path from 'node:path';
import {config} from './config.mjs';

// Derniers événements de mouvement, pour l'enrôlement assisté des entités
// connues de Snowdrop depuis la page web : l'image non annotée de chaque
// événement est conservée, Olivier confirme qui c'est (ou ignore), et
// l'image part alors comme photo de référence chez Snowdrop. Jamais
// d'auto-enrôlement : sans confirmation humaine, rien n'est envoyé.
//
// Rétention bornée : 20 événements. Si NOXIS_DATA_DIR est configuré, les
// images et l'index vivent dans <dataDir>/motion-events/ et survivent aux
// redémarrages ; sinon tout reste en mémoire.

export const MAX_EVENTS = 20;

// Un événement n'est enrôlable que s'il porte la boîte de l'objet détecté :
// sans zone, l'image entière et son décor pollueraient les références.
export function hasObjectBox(event) {
  const box = event?.object?.box;
  return !!box && [box.x, box.y, box.width, box.height]
    .every(v => Number.isFinite(v)) && box.width > 0 && box.height > 0;
}
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export class EventStore {
  constructor({dataDir = config.dataDir, maxEvents = MAX_EVENTS, logger = console, now = Date.now} = {}) {
    this.dataDir = dataDir || '';
    this.maxEvents = Math.max(1, maxEvents);
    this.logger = logger;
    this.now = now;
    this.events = []; // plus récent en premier ; image en mémoire seulement si pas de dataDir
    this.loaded = null; // promesse de chargement paresseux
    this.writes = Promise.resolve();
  }

  get persistent() { return !!this.dataDir; }
  get dir() { return path.join(this.dataDir, 'motion-events'); }

  async load() {
    if (!this.loaded) {
      this.loaded = (async () => {
        if (!this.persistent) return;
        try {
          const raw = await readFile(path.join(this.dir, 'index.json'), 'utf8');
          const list = JSON.parse(raw);
          if (Array.isArray(list)) {
            // Les anciens événements sans zone détectée ne sont plus
            // proposés à l'enrôlement : écartés dès le chargement.
            this.events = list.filter(e => e && /^[a-f0-9]{16}$/.test(e.id || '')
              && hasObjectBox(e)).slice(0, this.maxEvents);
          }
        } catch (error) {
          if (error.code !== 'ENOENT') {
            this.logger.warn?.(`Événements de mouvement : index illisible (${error.message}), on repart à vide`);
          }
        }
      })();
    }
    return this.loaded;
  }

  // Écriture sérialisée de l'index (sans les images, fichiers séparés).
  persist() {
    if (!this.persistent) return Promise.resolve();
    const payload = JSON.stringify(this.events.map(({image, ...rest}) => rest));
    const next = this.writes.catch(() => {}).then(async () => {
      await mkdir(this.dir, {recursive: true});
      const file = path.join(this.dir, 'index.json');
      await writeFile(file + '.tmp', payload, {mode: 0o600});
      await rename(file + '.tmp', file);
    }).catch(error => {
      this.logger.warn?.(`Événements de mouvement : sauvegarde impossible (${error.message})`);
    });
    this.writes = next;
    return next;
  }

  async removeImage(event) {
    if (!this.persistent || !event) return;
    try { await unlink(path.join(this.dir, `${event.id}.jpg`)); } catch { /* déjà absent */ }
  }

  // Enregistre un événement. Retourne l'événement public, ou null si
  // l'image est absente/trop grosse ou si aucune zone d'objet n'a été
  // détectée (jamais d'événement enrôlable sans boîte). Ne lève jamais :
  // l'alerte prime.
  async add({channel, camera, changedPct = null, object = null, snowdrop = null, zone = null, jpeg} = {}) {
    try {
      if (!jpeg?.length || jpeg.length > MAX_IMAGE_BYTES) return null;
      if (!hasObjectBox({object})) return null;
      await this.load();
      const event = {
        id: randomBytes(8).toString('hex'),
        at: new Date(this.now()).toISOString(),
        channel, camera: camera || `Camera ${channel}`,
        changedPct, object,
        zone: zone && typeof zone === 'object' ? {id: String(zone.id || ''), name: String(zone.name || '')} : null,
        known: snowdrop?.known || [],
        known_status: snowdrop?.known_status || null,
        unknown_persons: snowdrop?.unknown_persons || 0,
        description: snowdrop?.description || '',
        enrolled: null // {slug, name, kind, at} après confirmation
      };
      if (this.persistent) {
        await mkdir(this.dir, {recursive: true});
        await writeFile(path.join(this.dir, `${event.id}.jpg`), jpeg, {mode: 0o600});
      } else {
        event.image = Buffer.from(jpeg);
      }
      this.events.unshift(event);
      const evicted = this.events.splice(this.maxEvents);
      for (const old of evicted) await this.removeImage(old);
      await this.persist();
      return this.view(event);
    } catch (error) {
      this.logger.warn?.(`Événements de mouvement : enregistrement impossible (${error.message})`);
      return null;
    }
  }

  view(event) {
    const {image, ...rest} = event;
    return rest;
  }

  async list() {
    await this.load();
    return this.events.filter(hasObjectBox).map(e => this.view(e));
  }

  async get(id) {
    await this.load();
    return this.events.find(e => e.id === id && hasObjectBox(e)) || null;
  }

  async image(id) {
    const event = await this.get(id);
    if (!event) return null;
    if (event.image) return event.image;
    try {
      return await readFile(path.join(this.dir, `${event.id}.jpg`));
    } catch {
      return null;
    }
  }

  async markEnrolled(id, enrolled) {
    const event = await this.get(id);
    if (!event) return null;
    event.enrolled = {...enrolled, at: new Date(this.now()).toISOString()};
    await this.persist();
    return this.view(event);
  }

  async ignore(id) {
    await this.load();
    const index = this.events.findIndex(e => e.id === id);
    if (index < 0) return false;
    const [event] = this.events.splice(index, 1);
    await this.removeImage(event);
    await this.persist();
    return true;
  }
}
