import {spawn} from 'node:child_process';
import {config} from './config.mjs';
import {ffmpeg} from './media.mjs';
import {captureReplay} from './replay.mjs';
import {takeSnapshot} from './snapshot.mjs';

// Détection de changement (V1) : comparaison de frames grises 160x90 issues du
// flux secondaire, rapport warn/ok vers l'API de monitoring, capture jointe.
// Pleine image, pas de zones ; aucun jeton (réseau local).

export const FRAME_WIDTH = 160;
export const FRAME_HEIGHT = 90;
export const FRAME_SIZE = FRAME_WIDTH * FRAME_HEIGHT;
const PIXEL_THRESHOLD = 25; // écart absolu minimal pour un pixel « changé »
const GLOBAL_CHANGE_PCT = 40; // au-delà : bascule jour/nuit probable, ignorée

// Pourcentage de pixels dont l'écart absolu dépasse le seuil.
export function changedPercent(previous, current, threshold = PIXEL_THRESHOLD) {
  if (!previous || !current || previous.length !== current.length || !current.length) return 0;
  let changed = 0;
  for (let i = 0; i < current.length; i++) {
    if (Math.abs(current[i] - previous[i]) > threshold) changed++;
  }
  return (changed / current.length) * 100;
}

const sleep = (ms, signal) => new Promise(resolve => {
  const timer = setTimeout(resolve, ms);
  timer.unref?.();
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, {once: true});
});

// Source par défaut : flux live secondaire du NVR décodé par ffmpeg en frames
// grises brutes 160x90 à 2 images/seconde.
export function nvrGrayFrameSource({clientProvider, reader = captureReplay} = {}) {
  return async (channel, onGrayFrame, signal) => {
    const client = await clientProvider();
    let decoder, buffer = Buffer.alloc(0);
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
              '-vf', `fps=2,scale=${FRAME_WIDTH}:${FRAME_HEIGHT},format=gray`,
              '-threads', '1', '-f', 'rawvideo', 'pipe:1'],
              {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
            decoder.on('error', () => {});
            decoder.stdin.on('error', () => {});
            decoder.stdout.on('data', chunk => {
              buffer = Buffer.concat([buffer, chunk]);
              while (buffer.length >= FRAME_SIZE) {
                onGrayFrame(buffer.subarray(0, FRAME_SIZE));
                buffer = buffer.subarray(FRAME_SIZE);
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
  }

  state(channel) {
    if (!this.states.has(channel)) {
      this.states.set(channel, {previous: null, streak: 0, alerting: false, lastWarnAt: 0, lastMotionAt: 0, okTimer: null});
    }
    return this.states.get(channel);
  }

  start() {
    if (!this.enabled) return false;
    if (this.controller) return true;
    this.controller = new AbortController();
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
  }

  async runChannel(channel, signal) {
    let backoff = 1000;
    while (!signal.aborted) {
      try {
        await this.frameSource(channel, frame => { this.onFrame(channel, frame).catch(() => {}); }, signal);
        backoff = 1000;
      } catch (error) {
        if (!signal.aborted) this.logger.warn?.(`Mouvement caméra ${channel} : flux interrompu (${error.message}), reconnexion…`);
      }
      if (!signal.aborted) {
        await sleep(backoff, signal);
        backoff = Math.min(backoff * 2, 30000);
      }
    }
  }

  async onFrame(channel, frame) {
    const state = this.state(channel);
    const current = Buffer.from(frame);
    if (!state.previous) { state.previous = current; return; }
    const pct = changedPercent(state.previous, current);
    state.previous = current;
    if (pct > GLOBAL_CHANGE_PCT) { state.streak = 0; return; } // bascule jour/nuit
    if (pct <= this.sensitivity) { state.streak = 0; return; }
    state.streak++;
    state.lastMotionAt = this.now();
    if (state.streak < 2) return; // confirmation sur 2 frames consécutives
    if (state.alerting) { this.scheduleOk(channel); return; }
    if (this.now() - state.lastWarnAt < this.cooldownMs) return; // cooldown anti-spam
    state.alerting = true;
    state.lastWarnAt = this.now();
    this.scheduleOk(channel);
    await this.sendWarn(channel, pct);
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

  async cameraName(channel) {
    try {
      const list = await this.nameProvider?.();
      return list?.find(c => c.channel === channel)?.name || `Camera ${channel}`;
    } catch { return `Camera ${channel}`; }
  }

  async sendWarn(channel, pct) {
    const name = await this.cameraName(channel);
    const metadata = {
      server: 'noxis', check: `camera-${channel}`, status: 'warn',
      title: `Mouvement détecté — ${name}`,
      message: `${pct.toFixed(1)} % de l'image a changé`,
      data: {channel, changed_pct: Math.round(pct * 10) / 10}
    };
    let jpeg = null;
    try {
      const client = await this.clientProvider();
      ({jpeg} = await this.snapshotFn(client, channel));
    } catch (error) {
      this.logger.warn?.(`Mouvement caméra ${channel} : capture impossible (${error.message}), rapport sans photo`);
    }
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
      if (!response.ok) this.logger.warn?.(`Mouvement caméra ${channel} : rapport refusé (HTTP ${response.status})`);
    } catch (error) {
      this.logger.warn?.(`Mouvement caméra ${channel} : envoi du rapport impossible (${error.message})`);
    }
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
      if (!response.ok) this.logger.warn?.(`Mouvement caméra ${channel} : rapport ok refusé (HTTP ${response.status})`);
    } catch (error) {
      this.logger.warn?.(`Mouvement caméra ${channel} : envoi du rapport ok impossible (${error.message})`);
    }
  }
}

export function startMotion(clientProvider, {nameProvider} = {}) {
  const detector = new MotionDetector({clientProvider, nameProvider});
  detector.start();
  return detector;
}
