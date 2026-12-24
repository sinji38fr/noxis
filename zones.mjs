import {randomBytes} from 'node:crypto';
import {config} from './config.mjs';
import {readState, writeState} from './storage.mjs';

// Zones de détection de mouvement par caméra : rectangles définis dans
// l'interface sur l'image de la caméra, en coordonnées relatives (0..1)
// pour rester valables quelle que soit la résolution. Sans zone active,
// la détection couvre toute l'image, comme avant. Avec des zones actives,
// seules les différences à l'intérieur comptent, et le pourcentage est
// rapporté à la surface des zones (union, sans double compte des
// recouvrements) pour garder une sensibilité comparable.
//
// Persistance : <NOXIS_DATA_DIR>/motion-zones.json, comme cameras.json.
// Sans NOXIS_DATA_DIR, les zones vivent en mémoire et sont perdues au
// redémarrage (l'interface le signale).

export const MAX_ZONES_PER_CAMERA = 16;
const MIN_SIZE = 0.02; // ~3 px sur la frame grise 160x90

const clamp01 = v => Math.min(1, Math.max(0, v));
const round4 = v => Math.round(v * 10000) / 10000;

// Valide et normalise une liste de zones venue de l'interface ou du disque.
// Lève une erreur lisible si une zone est invalide (sauf en mode tolérant,
// pour le rechargement depuis le disque : les zones invalides sont écartées).
export function normalizeZones(input, {tolerant = false} = {}) {
  if (!Array.isArray(input)) {
    if (tolerant) return [];
    throw new Error('Zones invalides : liste attendue.');
  }
  if (input.length > MAX_ZONES_PER_CAMERA) {
    if (!tolerant) throw new Error(`Trop de zones : ${MAX_ZONES_PER_CAMERA} maximum par caméra.`);
    input = input.slice(0, MAX_ZONES_PER_CAMERA);
  }
  const zones = [];
  const seenIds = new Set();
  for (const raw of input) {
    try {
      if (!raw || typeof raw !== 'object') throw new Error('Zone invalide.');
      const nums = [raw.x, raw.y, raw.width, raw.height].map(Number);
      if (nums.some(v => !Number.isFinite(v))) throw new Error('Coordonnées de zone invalides.');
      let [x, y, width, height] = nums;
      // Rectangle dessiné dans n'importe quel sens : on remet en ordre.
      if (width < 0) { x += width; width = -width; }
      if (height < 0) { y += height; height = -height; }
      x = clamp01(x); y = clamp01(y);
      width = Math.min(width, 1 - x); height = Math.min(height, 1 - y);
      if (width < MIN_SIZE || height < MIN_SIZE) throw new Error('Zone trop petite.');
      let id = typeof raw.id === 'string' && /^[a-z0-9-]{1,40}$/i.test(raw.id) ? raw.id : '';
      if (!id || seenIds.has(id)) id = randomBytes(6).toString('hex');
      seenIds.add(id);
      zones.push({
        id,
        name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '',
        enabled: raw.enabled !== false,
        x: round4(x), y: round4(y), width: round4(width), height: round4(height)
      });
    } catch (error) {
      if (!tolerant) throw error;
    }
  }
  return zones;
}

export class ZoneStore {
  constructor({logger = console, readStateFn = readState, writeStateFn = writeState,
      persistent = !!config.dataDir} = {}) {
    this.logger = logger;
    this.readStateFn = readStateFn;
    this.writeStateFn = writeStateFn;
    this.persistent = persistent;
    this.byChannel = new Map(); // channel -> zones normalisées
    this.loaded = null;
  }

  async load() {
    if (!this.loaded) {
      this.loaded = (async () => {
        try {
          const raw = await this.readStateFn('motion-zones', {});
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            for (const [channel, zones] of Object.entries(raw)) {
              const n = Number(channel);
              if (Number.isInteger(n) && n >= 1 && n <= 64) {
                const normalized = normalizeZones(zones, {tolerant: true});
                if (normalized.length) this.byChannel.set(n, normalized);
              }
            }
          }
        } catch (error) {
          this.logger.warn?.(`Zones de détection : fichier illisible (${error.message}), on repart sans zone`);
        }
      })();
    }
    return this.loaded;
  }

  // Zones d'une caméra (copie), [] si aucune : détection pleine image.
  zones(channel) {
    return (this.byChannel.get(channel) || []).map(z => ({...z}));
  }

  activeZones(channel) {
    return this.zones(channel).filter(z => z.enabled);
  }

  all() {
    const out = {};
    for (const [channel, zones] of [...this.byChannel.entries()].sort((a, b) => a[0] - b[0])) {
      if (zones.length) out[channel] = zones.map(z => ({...z}));
    }
    return out;
  }

  // Remplace les zones d'une caméra et persiste. Retourne les zones
  // normalisées telles qu'enregistrées.
  async set(channel, input) {
    await this.load();
    const zones = normalizeZones(input);
    if (zones.length) this.byChannel.set(channel, zones);
    else this.byChannel.delete(channel);
    await this.writeStateFn('motion-zones', this.all());
    return zones.map(z => ({...z}));
  }
}
