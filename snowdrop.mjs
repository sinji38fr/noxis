// Client Snowdrop : service local d'analyse d'images (description libre,
// entités connues). Appelé uniquement sur événement de mouvement confirmé,
// avec l'image non annotée. Tout échec est non bloquant côté appelant :
// l'alerte monitoring part avec le comportement habituel.

const clean = (value, max = 500) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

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
  return {
    description: clean(payload.description, 1000),
    known,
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
        description: result.description || null
      };
      return result;
    } catch (error) {
      const message = error?.name === 'TimeoutError' || error?.name === 'AbortError'
        ? `timeout après ${Math.round(this.timeoutMs / 1000)} s`
        : String(error.message || error).slice(0, 200);
      this.last = {at, ok: false, error: message, known: [], description: null};
      this.logger.warn?.(`Snowdrop injoignable ou en erreur (${message}), alerte sans enrichissement`);
      return null;
    }
  }
}
