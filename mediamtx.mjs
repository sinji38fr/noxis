import {config} from './config.mjs';

// Statuts de chemin MediaMTX (version épinglée attendue : 1.22.1,
// bluenviron/mediamtx:1.22.1) pour la vue santé, en lecture seule.
// MediaMTX n'est pas embarqué dans noxis : l'URL de son API de contrôle
// se configure par MEDIAMTX_API_URL (vide = non configuré). Depuis la
// 1.22, GET /v3/paths/list renvoie par chemin readerCount et recording.
// Tout échec donne un état inconnu explicite, jamais une valeur devinée.

export const MEDIAMTX_PINNED_VERSION = '1.22.1';

export class MediaMtxClient {
  constructor({apiUrl = config.mediamtxApiUrl,
    pathTemplate = config.mediamtxPathTemplate,
    timeoutMs = config.mediamtxTimeoutS * 1000,
    fetchImpl = fetch, now = Date.now, cacheMs = 4000} = {}) {
    this.apiUrl = String(apiUrl || '').replace(/\/+$/, '');
    this.pathTemplate = pathTemplate || 'camera-{channel}';
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.cacheMs = cacheMs;
    this.cache = null; // {at, result}
  }

  get configured() { return !!this.apiUrl; }

  pathFor(channel) {
    return this.pathTemplate.replaceAll('{channel}', String(channel));
  }

  unknown(channel, reason) {
    return {channel, path: this.pathFor(channel), state: 'unknown',
      readerCount: null, recording: null, reason};
  }

  // Statuts par canal : {configured, version, channels:[{channel, path,
  // state:'ok'|'unknown', readerCount, recording, reason?}]}.
  async status(channels) {
    const list = Array.isArray(channels) ? channels : [];
    if (!this.configured) {
      return {configured: false, version: MEDIAMTX_PINNED_VERSION,
        channels: list.map(channel => this.unknown(channel, 'not_configured'))};
    }
    if (this.cache && this.now() - this.cache.at < this.cacheMs
        && JSON.stringify(this.cache.channels) === JSON.stringify(list)) {
      return this.cache.result;
    }
    let result;
    try {
      const items = [];
      for (let page = 0; page < 20; page++) {
        const response = await this.fetchImpl(
          `${this.apiUrl}/v3/paths/list?page=${page}&itemsPerPage=100`,
          {signal: AbortSignal.timeout(this.timeoutMs)});
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        const pageItems = Array.isArray(data?.items) ? data.items : null;
        if (!pageItems) throw new Error('réponse MediaMTX illisible');
        items.push(...pageItems);
        const pageCount = Number(data.pageCount);
        if (!Number.isFinite(pageCount) || page + 1 >= pageCount) break;
      }
      const byName = new Map(items.filter(i => i && typeof i.name === 'string')
        .map(i => [i.name, i]));
      result = {configured: true, version: MEDIAMTX_PINNED_VERSION,
        channels: list.map(channel => {
          const path = this.pathFor(channel);
          const item = byName.get(path);
          if (!item) return this.unknown(channel, 'path_not_found');
          const readerCount = Number.isFinite(item.readerCount)
            ? item.readerCount
            : Array.isArray(item.readers) ? item.readers.length : null;
          const recording = typeof item.recording === 'boolean'
            ? item.recording : null;
          if (readerCount === null || recording === null) {
            return {...this.unknown(channel, 'status_fields_missing'),
              readerCount, recording};
          }
          return {channel, path, state: 'ok', readerCount, recording};
        })};
    } catch {
      result = {configured: true, version: MEDIAMTX_PINNED_VERSION,
        channels: list.map(channel => this.unknown(channel, 'unreachable'))};
    }
    this.cache = {at: this.now(), channels: list, result};
    return result;
  }
}
