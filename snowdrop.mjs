// Client Snowdrop : service local d'analyse d'images (description libre,
// entités connues). Appelé uniquement sur événement de mouvement confirmé,
// avec l'image non annotée. Tout échec est non bloquant côté appelant :
// l'alerte monitoring part avec le comportement habituel.

const clean = (value, max = 500) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

// Slug d'entité : nom du dossier chez Snowdrop. Même règle que côté
// Snowdrop (slug_ok), pour rejeter toute traversée de répertoire avant
// même l'appel.
export const ENTITY_SLUG = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const ENTITY_KINDS = ['personne', 'véhicule', 'animal', 'autre'];

export function slugifyEntityName(name) {
  const slug = String(name ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/, '');
  return ENTITY_SLUG.test(slug) && !slug.includes('..') ? slug : '';
}

export function validEntitySlug(slug) {
  return typeof slug === 'string' && ENTITY_SLUG.test(slug) && !slug.includes('..');
}

export function normalizeSnowdropUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw || ['off', 'false', 'no', 'none'].includes(raw.toLowerCase())) return '';
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Invalid SNOWDROP_URL');
  return url.toString().replace(/\/+$/, '');
}

export function normalizeSnowdropResult(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('réponse Snowdrop illisible');
  const known = (Array.isArray(payload.known) ? payload.known : [])
    .filter(k => k && clean(k.name, 120))
    .slice(0, 10)
    .map(k => ({
      name: clean(k.name, 120),
      kind: clean(k.kind, 60) || null,
      confidence: Number.isFinite(Number(k.confidence)) ? Number(k.confidence) : null
    }));
  const tags = (Array.isArray(payload.tags) ? payload.tags : [])
    .map(t => clean(t, 60)).filter(Boolean).slice(0, 20);
  const timings = {};
  if (payload.timings_ms && typeof payload.timings_ms === 'object') {
    for (const [key, value] of Object.entries(payload.timings_ms)) {
      if (Number.isFinite(Number(value))) timings[clean(key, 40)] = Number(value);
    }
  }
  const warnings = (Array.isArray(payload.warnings) ? payload.warnings : [])
    .map(w => clean(w, 300)).filter(Boolean).slice(0, 5);
  const candidates = (Array.isArray(payload.known_candidates) ? payload.known_candidates : [])
    .filter(k => k && clean(k.name, 120))
    .slice(0, 5)
    .map(k => ({
      name: clean(k.name, 120),
      kind: clean(k.kind, 60) || null,
      confidence: Number.isFinite(Number(k.confidence)) ? Number(k.confidence) : null,
      recognized: k.recognized === true,
      uncertain: k.uncertain === true
    }));
  const status = clean(payload.known_status, 40);
  return {
    description: clean(payload.description, 1000),
    known,
    known_status: ['recognized', 'recognized_and_unknown', 'uncertain',
      'unknown', 'none', 'not_requested'].includes(status) ? status : null,
    unknown_persons: Number.isFinite(Number(payload.unknown_persons))
      ? Math.max(0, Math.trunc(Number(payload.unknown_persons))) : 0,
    known_candidates: candidates,
    tags,
    timings_ms: timings,
    warnings
  };
}

export class SnowdropClient {
  constructor({url = '', timeoutMs = 10000, fetchImpl = fetch, logger = console} = {}) {
    this.url = normalizeSnowdropUrl(url);
    this.timeoutMs = Math.min(60000, Math.max(500, Number(timeoutMs) || 10000));
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.last = null; // {at, ok, error, known, description}
  }

  get enabled() { return !!this.url; }

  status() {
    return {
      enabled: this.enabled,
      url: this.url || null,
      timeoutS: Math.round(this.timeoutMs / 1000),
      last: this.last
    };
  }

  // Analyse une image JPEG. Retourne le résultat normalisé, ou null en cas
  // d'échec (réseau, timeout, HTTP, JSON illisible) : jamais d'exception.
  async analyze(jpeg, {now = Date.now} = {}) {
    if (!this.enabled || !jpeg?.length) return null;
    const at = new Date(now()).toISOString();
    try {
      const form = new FormData();
      form.append('image', new Blob([jpeg], {type: 'image/jpeg'}), 'evenement.jpg');
      // Les objets sont déjà détectés localement par YOLOX : on ne demande
      // à Snowdrop que la description et les entités connues.
      form.append('objects', 'false');
      form.append('description', 'true');
      form.append('known', 'true');
      form.append('langue', 'français');
      const response = await this.fetchImpl(`${this.url}/analyze`, {
        method: 'POST', body: form, signal: AbortSignal.timeout(this.timeoutMs)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = normalizeSnowdropResult(await response.json());
      this.last = {
        at, ok: true,
        error: result.warnings.length ? result.warnings.join(' ; ') : null,
        known: result.known.map(k => k.name),
        known_status: result.known_status,
        unknown_persons: result.unknown_persons,
        description: result.description || null
      };
      return result;
    } catch (error) {
      const message = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? `timeout après ${Math.round(this.timeoutMs / 1000)} s`
        : String(error.message || error).slice(0, 200);
      this.last = {at, ok: false, error: message, known: [], known_status: null, unknown_persons: 0, description: null};
      this.logger.warn?.(`Snowdrop injoignable ou en erreur (${message}), alerte sans enrichissement`);
      return null;
    }
  }

  // Entités connues de Snowdrop : [{slug, name, kind, references, ready}].
  // Lève en cas d'échec : l'appelant affiche l'erreur, l'événement reste.
  async listKnown() {
    if (!this.enabled) throw new Error('Snowdrop non configurée (SNOWDROP_URL vide ou off)');
    const response = await this.fetchImpl(`${this.url}/known`, {
      signal: AbortSignal.timeout(this.timeoutMs)
    });
    if (!response.ok) throw new Error(`Snowdrop : HTTP ${response.status}`);
    const payload = await response.json();
    const list = Array.isArray(payload?.known) ? payload.known : [];
    return list
      .filter(e => e && clean(e.name, 120))
      .slice(0, 200)
      .map(e => ({
        // Anciennes versions de Snowdrop sans slug : on retombe sur le nom
        // slugifié, ce qui reste correct si le dossier porte ce nom.
        slug: validEntitySlug(e.slug) ? e.slug : slugifyEntityName(e.name),
        name: clean(e.name, 120),
        kind: clean(e.kind, 60) || 'entité',
        references: Number.isFinite(Number(e.references)) ? Number(e.references) : 0,
        ready: e.ready !== false
      }))
      .filter(e => e.slug);
  }

  // Enrôle une image comme photo de référence d'une entité, après
  // confirmation humaine dans la page noxis. POST {url}/known/<slug>,
  // multipart champ image ; name/kind seulement pour une nouvelle entité
  // (Snowdrop ne réécrit pas entity.json d'une entité existante).
  // Retourne l'entité renvoyée par Snowdrop ; lève en cas d'échec.
  async enroll(slug, jpeg, {name = '', kind = ''} = {}) {
    if (!this.enabled) throw new Error('Snowdrop non configurée (SNOWDROP_URL vide ou off)');
    if (!validEntitySlug(slug)) throw new Error('Nom d’entité invalide');
    if (!jpeg?.length) throw new Error('Image absente');
    const form = new FormData();
    form.append('image', new Blob([jpeg], {type: 'image/jpeg'}), 'evenement.jpg');
    if (name) form.append('name', clean(name, 120));
    if (kind) form.append('kind', clean(kind, 60));
    let response;
    try {
      response = await this.fetchImpl(`${this.url}/known/${encodeURIComponent(slug)}`, {
        method: 'POST', body: form, signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (error) {
      const message = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? `Snowdrop : timeout après ${Math.round(this.timeoutMs / 1000)} s`
        : `Snowdrop injoignable (${String(error.message || error).slice(0, 160)})`;
      throw new Error(message);
    }
    let payload = null;
    try { payload = await response.json(); } catch { /* réponse non JSON */ }
    if (!response.ok) {
      throw new Error(`Snowdrop : ${clean(payload?.error, 200) || `HTTP ${response.status}`}`);
    }
    const entity = payload?.entity && typeof payload.entity === 'object' ? payload.entity : {};
    return {
      slug: validEntitySlug(entity.slug) ? entity.slug : slug,
      name: clean(entity.name, 120) || clean(name, 120) || slug,
      kind: clean(entity.kind, 60) || clean(kind, 60) || 'entité',
      references: Number.isFinite(Number(entity.references)) ? Number(entity.references) : null,
      added: Number.isFinite(Number(payload?.added)) ? Number(payload.added) : 1
    };
  }
}
