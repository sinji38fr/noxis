import test from 'node:test';
import assert from 'node:assert/strict';
import {changedPercent, MotionDetector, FRAME_SIZE} from '../motion.mjs';

const frame = (value = 0) => Buffer.alloc(FRAME_SIZE, value);
const withBlock = (start, size, value = 200) => {
  const f = frame(0);
  f.fill(value, start, start + size);
  return f;
};
const wait = ms => new Promise(r => setTimeout(r, ms));

test('diff: identical frames and sub-threshold noise stay at zero', () => {
  assert.equal(changedPercent(frame(100), frame(100)), 0);
  assert.equal(changedPercent(frame(100), frame(120)), 0); // écart 20 <= seuil 25
  assert.equal(changedPercent(null, frame(0)), 0);
});

test('diff: a moved block reports its share of the image', () => {
  const pct = changedPercent(frame(0), withBlock(0, 1440));
  assert.ok(Math.abs(pct - 10) < 0.01, `expected ~10%, got ${pct}`);
});

function harness({enabled = true, cooldownMs = 40, fetchImpl, frameSource} = {}) {
  const reports = [];
  let emit = null;
  const detector = new MotionDetector({
    enabled,
    channels: [2],
    sensitivity: 1,
    cooldownMs,
    reportUrl: 'http://monitoring.test/monitoring/api/v1/report',
    clientProvider: async () => ({username: 'u', password: 'p'}),
    frameSource: frameSource || ((channel, onFrame, signal) => new Promise(resolve => {
      emit = f => detector.onFrame(channel, f);
      signal.addEventListener('abort', resolve, {once: true});
    })),
    snapshotFn: async () => ({jpeg: Buffer.from([255, 216, 255, 217])}),
    fetchImpl: fetchImpl || (async (url, options) => { reports.push({url, options}); return {ok: true, status: 202}; }),
    nameProvider: async () => [{channel: 2, name: 'Portail'}],
    logger: {log() {}, warn() {}}
  });
  return {detector, reports, emit: f => emit(f)};
}

test('detector: confirmed motion sends one multipart warn, calm sends ok', async () => {
  const {detector, reports, emit} = harness();
  assert.equal(detector.start(), true);
  await emit(frame(0));                 // référence
  await emit(withBlock(0, 1000));       // streak 1
  assert.equal(reports.length, 0);
  await emit(withBlock(2000, 1000));    // streak 2 -> warn
  assert.equal(reports.length, 1);
  const form = reports[0].options.body;
  assert.ok(form instanceof FormData);
  const metadata = JSON.parse(form.get('metadata'));
  assert.equal(metadata.server, 'noxis');
  assert.equal(metadata.check, 'camera-2');
  assert.equal(metadata.status, 'warn');
  assert.match(metadata.title, /Portail/);
  assert.equal(metadata.data.channel, 2);
  assert.ok(metadata.data.changed_pct > 1);
  assert.ok(form.get('media') instanceof Blob);
  // Mouvement continu pendant l'alerte : pas de second warn (cooldown).
  await emit(withBlock(4000, 1000));
  await emit(withBlock(6000, 1000));
  assert.equal(reports.length, 1);
  // Calme pendant le cooldown -> retour ok en JSON, une seule fois.
  await wait(90);
  assert.equal(reports.length, 2);
  const ok = JSON.parse(reports[1].options.body);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.check, 'camera-2');
  await detector.stop();
});

test('detector: global day/night switch is ignored', async () => {
  const {detector, reports, emit} = harness();
  detector.start();
  await emit(frame(0));
  await emit(frame(200)); // 100 % changé d'un coup
  await emit(frame(200));
  assert.equal(reports.length, 0);
  await detector.stop();
});

test('detector: disabled means no stream and no report', async () => {
  const {detector, reports} = harness({enabled: false});
  assert.equal(detector.start(), false);
  await wait(10);
  assert.equal(reports.length, 0);
  await detector.stop();
});

test('status: disabled detector reports enabled=false and no scan', async () => {
  const {detector} = harness({enabled: false});
  detector.start();
  const status = detector.status();
  assert.equal(status.enabled, false);
  assert.equal(status.running, false);
  assert.equal(status.channels.length, 1);
  assert.equal(status.channels[0].channel, 2);
  assert.equal(status.channels[0].state, 'disabled');
  assert.equal(status.channels[0].scanning, false);
  assert.equal(status.channels[0].lastFrameAt, null);
  assert.equal(status.channels[0].lastReport, null);
  await detector.stop();
});

test('status: scanning, then alert with last motion and successful report', async () => {
  const {detector, emit} = harness();
  detector.start();
  let status = detector.status();
  assert.equal(status.enabled, true);
  assert.equal(status.running, true);
  assert.ok(status.startedAt);
  assert.equal(status.channels[0].state, 'starting');
  await emit(frame(0));
  status = detector.status();
  assert.equal(status.channels[0].state, 'scanning');
  assert.equal(status.channels[0].scanning, true);
  assert.ok(status.channels[0].lastFrameAt);
  await emit(withBlock(0, 1000));
  await emit(withBlock(2000, 1000)); // warn
  status = detector.status();
  assert.equal(status.channels[0].state, 'alert');
  assert.equal(status.channels[0].alerting, true);
  assert.ok(status.channels[0].lastMotionAt);
  assert.ok(status.channels[0].lastMotionPct > 1);
  assert.equal(status.channels[0].lastReport.status, 'warn');
  assert.equal(status.channels[0].lastReport.ok, true);
  assert.equal(status.channels[0].lastReport.error, null);
  assert.equal(status.channels[0].lastReport.photo, true);
  await detector.stop();
  assert.equal(detector.status().running, false);
  assert.equal(detector.status().channels[0].state, 'stopped');
});

test('status: failed report and stream error are visible', async () => {
  let calls = 0;
  const {detector, emit} = harness({
    fetchImpl: async () => { calls++; throw new Error('fetch failed'); }
  });
  detector.start();
  await emit(frame(0));
  await emit(withBlock(0, 1000));
  await emit(withBlock(2000, 1000));
  assert.equal(calls, 1);
  const failed = detector.status().channels[0];
  assert.equal(failed.lastReport.ok, false);
  assert.equal(failed.lastReport.status, 'warn');
  assert.match(failed.lastReport.error, /fetch failed/);
  await detector.stop();

  const broken = harness({
    frameSource: async () => { throw new Error('NVR injoignable'); }
  });
  broken.detector.start();
  await wait(30);
  const reconnecting = broken.detector.status().channels[0];
  assert.equal(reconnecting.state, 'reconnecting');
  assert.equal(reconnecting.scanning, false);
  assert.match(reconnecting.lastError, /NVR injoignable/);
  await broken.detector.stop();
});
