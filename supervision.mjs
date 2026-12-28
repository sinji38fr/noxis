import {config} from './config.mjs';
import {readState, writeState} from './storage.mjs';

// Tranches horaires de supervision par caméra + mode absence « Surveille
// tout ».
//
// Par caméra : mode « always » (défaut, comportement historique) ou mode
// « range » avec une plage d'heures HH:MM → HH:MM, pouvant traverser
// minuit (ex. 22:00 → 06:00). Hors plage, la caméra ne déclenche ni
// alerte ni événement récent. Les heures sont interprétées en heure
// locale du conteneur (variable TZ du compose, Europe/Paris par défaut).
//
// Mode absence : une période date+heure de début → date+heure de fin
// pendant laquelle TOUTES les caméras supervisent 24 h/24, par-dessus
// leurs plages horaires. Avant le début et après la fin, retour
// automatique aux plages par caméra, sans action.
//
// Persistance : <NOXIS_DATA_DIR>/motion-supervision.json, comme
// motion-zones.json. Sans NOXIS_DATA_DIR, mémoire seule, perdue au
// redémarrage (l'interface le signale).

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const DEFAULT_SCHEDULE = Object.freeze({mode: 'always'});

const minutesOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// Valide et normalise une tranche horaire venue de l'interface ou du
// disque. Lève une erreur lisible si invalide (sauf mode tolérant, pour
// le rechargement : on retombe alors sur « toujours »).
export function normalizeSchedule(input, {tolerant = false} = {}) {
  try {
    if (!input || typeof input !== 'object') throw new Error('Tranche horaire invalide.');
    if (input.mode === 'always') return {mode: 'always'};
    if (input.mode !== 'range') throw new Error('Mode de supervision invalide : « always » ou « range » attendu.');
    const {start, end} = input;
    if (typeof start !== 'string' || !TIME_RE.test(start) ||
        typeof end !== 'string' || !TIME_RE.test(end)) {
      throw new Error('Heures invalides : format HH:MM attendu (ex. 22:00).');
    }
    if (start === end) {
      throw new Error('Plage horaire invalide : l’heure de début et l’heure de fin doivent différer (pour surveiller tout le temps, choisis « Toujours »).');
    }
    return {mode: 'range', start, end};
  } catch (error) {
    if (!tolerant) throw error;
    return {mode: 'always'};
  }
}

// La caméra supervise-t-elle à l'instant donné, selon sa seule tranche ?
// Plage traversant minuit : 22:00 → 06:00 couvre 22:00-23:59 et 00:00-05:59.
// Début inclus, fin exclue.
export function scheduleActiveAt(schedule, date = new Date()) {
  if (!schedule || schedule.mode !== 'range') return true;
  const now = date.getHours() * 60 + date.getMinutes();
  const start = minutesOf(schedule.start);
  const end = minutesOf(schedule.end);
  return start < end ? (now >= start && now < end) : (now >= start || now < end);
}

// Valide et normalise une période d'absence {start, end} en dates ISO.
// null = pas d'absence. Lève une erreur lisible si invalide.
export function normalizeAbsence(input, {tolerant = false} = {}) {
  try {
    if (input === null || input === undefined) return null;
    if (typeof input !== 'object') throw new Error('Période d’absence invalide.');
    const start = new Date(input.start);
    const end = new Date(input.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
      throw new Error('Dates d’absence invalides : date et heure de début et de fin attendues.');
    }
    if (end.getTime() <= start.getTime()) {
      throw new Error('Période d’absence invalide : la fin doit être après le début.');
    }
    return {start: start.toISOString(), end: end.toISOString()};
  } catch (error) {
    if (!tolerant) throw error;
    return null;
  }
}

export function absenceActiveAt(absence, date = new Date()) {
  if (!absence) return false;
  const t = date.getTime();
  return t >= Date.parse(absence.start) && t < Date.parse(absence.end);
}

export class SupervisionStore {
  constructor({logger = console, readStateFn = readState, writeStateFn = writeState,
      persistent = !!config.dataDir} = {}) {
    this.logger = logger;
    this.readStateFn = readStateFn;
    this.writeStateFn = writeStateFn;
    this.persistent = persistent;
    this.byChannel = new Map(); // channel -> tranche normalisée (range seulement)
    this.absencePeriod = null;  // {start, end} ISO ou null
    this.loaded = null;
  }

  async load() {
    if (!this.loaded) {
      this.loaded = (async () => {
        try {
          const raw = await this.readStateFn('motion-supervision', {});
          if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
            const schedules = raw.schedules && typeof raw.schedules === 'object' ? raw.schedules : {};
            for (const [channel, schedule] of Object.entries(schedules)) {
              const n = Number(channel);
              if (Number.isInteger(n) && n >= 1 && n <= 64) {
                const normalized = normalizeSchedule(schedule, {tolerant: true});
                if (normalized.mode === 'range') this.byChannel.set(n, normalized);
              }
            }
            this.absencePeriod = normalizeAbsence(raw.absence, {tolerant: true});
          }
        } catch (error) {
          this.logger.warn?.(`Supervision : fichier illisible (${error.message}), on repart en mode toujours`);
        }
      })();
    }
    return this.loaded;
  }

  // Tranche d'une caméra (copie) ; « always » si rien n'est configuré.
  schedule(channel) {
    const schedule = this.byChannel.get(channel);
    return schedule ? {...schedule} : {mode: 'always'};
  }

  schedules() {
    const out = {};
    for (const [channel, schedule] of [...this.byChannel.entries()].sort((a, b) => a[0] - b[0])) {
      out[channel] = {...schedule};
    }
    return out;
  }

  absence() {
    return this.absencePeriod ? {...this.absencePeriod} : null;
  }

  absenceActive(date = new Date()) {
    return absenceActiveAt(this.absencePeriod, date);
  }

  // Décision complète pour une caméra à un instant donné : l'absence
  // active force la supervision, sinon la tranche de la caméra décide.
  supervisedAt(channel, date = new Date()) {
    if (this.absenceActive(date)) return true;
    return scheduleActiveAt(this.schedule(channel), date);
  }

  // État consultable par l'interface et l'API. Une absence déjà terminée
  // n'est plus présentée (retour automatique aux plages).
  state(date = new Date()) {
    const absence = this.absencePeriod && Date.parse(this.absencePeriod.end) > date.getTime()
      ? {...this.absencePeriod, active: this.absenceActive(date)}
      : null;
    return {persistent: this.persistent, schedules: this.schedules(), absence};
  }

  async persist() {
    await this.writeStateFn('motion-supervision',
      {schedules: this.schedules(), absence: this.absence()});
  }

  // Remplace la tranche d'une caméra et persiste. « always » efface
  // l'entrée : le défaut ne laisse pas de trace dans le fichier.
  async setSchedule(channel, input) {
    await this.load();
    const schedule = normalizeSchedule(input);
    if (schedule.mode === 'range') this.byChannel.set(channel, schedule);
    else this.byChannel.delete(channel);
    await this.persist();
    return {...schedule};
  }

  // Programme (ou annule avec null) la période d'absence et persiste.
  async setAbsence(input) {
    await this.load();
    this.absencePeriod = normalizeAbsence(input);
    await this.persist();
    return this.absence();
  }
}
