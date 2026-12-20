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

// Nom de fichier d'une image de référence chez Snowdrop : un seul segment,
// extension image, aucune traversée (ni séparateur, ni « .. », ni fichier
// caché). Les espaces et accents des photos déposées à la main restent
// acceptés ; l'appelant encode le nom dans l'URL.
const REFERENCE_IMAGE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;
export function validReferenceFilename(file) {
  return typeof file === 'string'
    && file.length >= 5 && file.length <= 255
    && !file.startsWith('.') && !file.includes('..')
    && !/[\u0000-\u001f\u007f/\\]/.test(file)
    && REFERENCE_IMAGE.test(file);
}

const IMAGE_CONTENT_TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif'
};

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

  #assertEnabled() {
    if (!this.enabled) throw new Error('Snowdrop non configurée (SNOWDROP_URL vide ou off)');
  }

  // Appel Snowdrop avec timeout et erreurs propres : le message reprend
  // l'erreur JSON de Snowdrop quand elle existe, et error.status porte le
  // statut HTTP amont (404 entité/image introuvable…) pour l'appelant.
  async #request(path, options = {}) {
    this.#assertEnabled();
    let response;
    try {
      response = await this.fetchImpl(`${this.url}${path}`, {
        ...options, signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (error) {
      const message = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? `Snowdrop : timeout après ${Math.round(this.timeoutMs / 1000)} s`
        : `Snowdrop injoignable (${String(error.message || error).slice(0, 160)})`;
      throw new Error(message);
    }
    if (!response.ok) {
      let payload = null;
      try { payload = await response.json(); } catch { /* réponse non JSON */ }
      const error = new Error(`Snowdrop : ${clean(payload?.error, 200) || `HTTP ${response.status}`}`);
      error.status = response.status;
      throw error;
    }
    return response;
  }

  async #requestJson(path, options = {}) {
    const response = await this.#request(path, options);
    try { return await response.json(); }
    catch { throw new Error('Snowdrop : réponse illisible'); }
  }

  #normalizeKnown(list) {
    return (Array.isArray(list) ? list : [])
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

  // Entités connues de Snowdrop : [{slug, name, kind, references, ready}].
  // Lève en cas d'échec : l'appelant affiche l'erreur, l'événement reste.
  async listKnown() {
    const payload = await this.#requestJson('/known');
    return this.#normalizeKnown(payload?.known);
  }

  #referencePath(slug, file) {
    if (!validEntitySlug(slug)) throw new Error('Nom d’entité invalide');
    if (file !== undefined && !validReferenceFilename(file)) {
      throw new Error('Nom d’image de référence invalide');
    }
    return `/known/${encodeURIComponent(slug)}/images`
      + (file === undefined ? '' : `/${encodeURIComponent(file)}`);
  }

  // Images de référence d'une entité :
  // {slug, images: [{file, size, modified_at}]}.
  async listReferenceImages(slug) {
    const payload = await this.#requestJson(this.#referencePath(slug));
    const images = (Array.isArray(payload?.images) ? payload.images : [])
      .filter(image => image && validReferenceFilename(image.file))
      .slice(0, 500)
      .map(image => ({
        file: image.file,
        size: Number.isFinite(Number(image.size)) ? Number(image.size) : null,
        modified_at: clean(image.modified_at, 60) || null,
        // true = recadrage mémorisé, false = image entière sans
        // détection, null = ancienne référence pleine image.
        cropped: image.cropped === true ? true
          : image.cropped === false ? false : null
      }));
    return {slug: validEntitySlug(payload?.slug) ? payload.slug : slug, images};
  }

  // Contenu d'une image de référence : {bytes, contentType}. Le type est
  // validé image/* (repli sur l'extension) pour ne jamais relayer autre
  // chose qu'une image dans la page noxis.
  async referenceImage(slug, file) {
    const response = await this.#request(this.#referencePath(slug, file));
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error('Snowdrop : image de référence vide');
    if (bytes.length > 25 * 1024 * 1024) {
      throw new Error('Snowdrop : image de référence trop volumineuse');
    }
    const declared = clean(response.headers?.get?.('content-type'), 100)
      .split(';')[0].trim().toLowerCase();
    const fallback = IMAGE_CONTENT_TYPES[file.split('.').pop().toLowerCase()]
      || 'application/octet-stream';
    return {bytes, contentType: declared.startsWith('image/') ? declared : fallback};
  }

  // Supprime une image de référence (mauvaise qualité, confusion…) après
  // confirmation humaine dans la page noxis. Retourne
  // {ok, deleted, slug, known} avec les entités à jour de Snowdrop.
  async deleteReferenceImage(slug, file) {
    const payload = await this.#requestJson(this.#referencePath(slug, file),
      {method: 'DELETE'});
    return {
      ok: payload?.ok !== false,
      deleted: validReferenceFilename(payload?.deleted) ? payload.deleted : file,
      slug: validEntitySlug(payload?.slug) ? payload.slug : slug,
      known: this.#normalizeKnown(payload?.known)
    };
  }

  // Enrôle une image comme photo de référence d'une entité, après
  // confirmation humaine dans la page noxis. POST {url}/known/<slug>,
  // multipart champ image ; name/kind seulement pour une nouvelle entité
  // (Snowdrop ne réécrit pas entity.json d'une entité existante).
  // Retourne l'entité renvoyée par Snowdrop ; lève en cas d'échec.
  async enroll(slug, jpeg, {name = '', kind = '', box = null, label = ''} = {}) {
    if (!this.enabled) throw new Error('Snowdrop non configurée (SNOWDROP_URL vide ou off)');
    if (!validEntitySlug(slug)) throw new Error('Nom d’entité invalide');
    if (!jpeg?.length) throw new Error('Image absente');
    const form = new FormData();
    form.append('image', new Blob([jpeg], {type: 'image/jpeg'}), 'evenement.jpg');
    if (name) form.append('name', clean(name, 120));
    if (kind) form.append('kind', clean(kind, 60));
    // Boîte de l'objet de l'événement : Snowdrop recadre dessus avant
    // de mémoriser, la référence n'est pas l'image complète.
    // Boîte noxis {x,y,width,height} ou [x1,y1,x2,y2] : Snowdrop
    // attend [x1,y1,x2,y2] en pixels de l'image envoyée.
    const corners = Array.isArray(box) && box.length === 4
        && box.every(v => Number.isFinite(Number(v)))
      ? box.map(Number)
      : box && [box.x, box.y, box.width, box.height]
          .every(v => Number.isFinite(Number(v)))
        ? [Number(box.x), Number(box.y),
           Number(box.x) + Number(box.width),
           Number(box.y) + Number(box.height)]
        : null;
    if (corners) {
      form.append('box', JSON.stringify(corners));
      if (label) form.append('label', clean(label, 40));
    }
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
      added: Number.isFinite(Number(payload?.added)) ? Number(payload.added) : 1,
      cropped: Number.isFinite(Number(payload?.cropped)) ? Number(payload.cropped) : null
    };
  }
}
