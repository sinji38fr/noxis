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

function harness({enabled = true, cooldownMs = 40} = {}) {
  const reports = [];
  let emit = null;
  const detector = new MotionDetector({
    enabled,
    channels: [2],
    sensitivity: 1,
    cooldownMs,
    reportUrl: 'http://monitoring.test/monitoring/api/v1/report',
    clientProvider: async () => ({username: 'u', password: 'p'}),
    frameSource: (channel, onFrame, signal) => new Promise(resolve => {
      emit = f => detector.onFrame(channel, f);
      signal.addEventListener('abort', resolve, {once: true});
    }),
    snapshotFn: async () => ({jpeg: Buffer.from([255, 216, 255, 217])}),
    fetchImpl: async (url, options) => { reports.push({url, options}); return {ok: true, status: 202}; },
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
