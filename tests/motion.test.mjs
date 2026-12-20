import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {changedPercent, changedBox, unionBox, scaleBox, jpegSize, annotateJpeg,
  MotionDetector, FRAME_SIZE, FRAME_WIDTH} from '../motion.mjs';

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

function harness({enabled = true, cooldownMs = 40, fetchImpl, frameSource, snapshotFn, annotate, annotateFn, snowdropUrl = ''} = {}) {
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
    snapshotFn: snapshotFn || (async () => ({jpeg: Buffer.from([255, 216, 255, 217])})),
    annotate, annotateFn, snowdropUrl,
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

// Bloc rectangulaire dans une frame grise, coordonnées 160x90.
const withRect = (x, y, w, h, value = 200) => {
  const f = frame(0);
  for (let row = y; row < y + h; row++) f.fill(value, row * FRAME_WIDTH + x, row * FRAME_WIDTH + x + w);
  return f;
};

test('box: bounding box of changed pixels, union across frames', () => {
  assert.equal(changedBox(frame(0), frame(0)), null);
  const box = changedBox(frame(0), withRect(10, 20, 30, 15));
  assert.deepEqual({x: box.x, y: box.y, width: box.width, height: box.height},
    {x: 10, y: 20, width: 30, height: 15});
  assert.ok(Math.abs(box.pct - (30 * 15) / FRAME_SIZE * 100) < 0.01);
  const moved = changedBox(withRect(10, 20, 30, 15), withRect(50, 20, 30, 15));
  assert.deepEqual({x: moved.x, width: moved.width}, {x: 10, width: 70}); // ancienne + nouvelle position
  const union = unionBox(box, changedBox(frame(0), withRect(100, 60, 10, 10)));
  assert.deepEqual({x: union.x, y: union.y, width: union.width, height: union.height},
    {x: 10, y: 20, width: 100, height: 50});
});

test('box: scaled to the sent image with margin, full-frame box skipped', () => {
  const scaled = scaleBox({x: 40, y: 45, width: 16, height: 9}, 640, 360);
  assert.deepEqual(scaled, {x: 154, y: 174, width: 76, height: 48}); // x4, marge 6
  assert.equal(scaleBox({x: 0, y: 0, width: 160, height: 90}, 640, 360), null);
  assert.equal(scaleBox(null, 640, 360), null);
  const edge = scaleBox({x: 0, y: 0, width: 10, height: 10}, 640, 360);
  assert.equal(edge.x, 0);
  assert.equal(edge.y, 0);
});

function makeJpeg(width = 640, height = 360) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin',
    '-f', 'lavfi', '-i', `color=c=gray:size=${width}x${height}`, '-frames:v', '1',
    '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1'], {maxBuffer: 8 * 1024 * 1024});
  assert.equal(result.status, 0, 'ffmpeg requis pour générer le JPEG de test');
  return result.stdout;
}

test('annotate: red box drawn, result stays a valid JPEG of same size', async () => {
  const jpeg = makeJpeg();
  assert.deepEqual(jpegSize(jpeg), {width: 640, height: 360});
  const annotated = await annotateJpeg(jpeg, {x: 40, y: 45, width: 16, height: 9});
  assert.notDeepEqual(annotated, jpeg);
  assert.deepEqual(jpegSize(annotated), {width: 640, height: 360});
  // Boîte pleine image ou JPEG invalide : image d'origine inchangée.
  assert.equal(await annotateJpeg(jpeg, {x: 0, y: 0, width: 160, height: 90}), jpeg);
  const invalid = Buffer.from([255, 216, 255, 217]);
  assert.equal(await annotateJpeg(invalid, {x: 1, y: 1, width: 5, height: 5}), invalid);
});

test('detector: warn image comes from the buffer at motion time, annotated', async () => {
  const buffered = makeJpeg();
  let snapshotCalls = 0;
  const {detector, reports, emit} = harness({
    snapshotFn: async () => { snapshotCalls++; return {jpeg: makeJpeg(320, 180)}; }
  });
  detector.start();
  await emit(frame(0));
  detector.addImage(2, buffered);           // image couleur du flux, au moment du passage
  await emit(withRect(10, 10, 40, 30));     // streak 1
  await emit(withRect(60, 10, 40, 30));     // streak 2 -> warn
  assert.equal(reports.length, 1);
  assert.equal(snapshotCalls, 0);           // pas de capture après coup
  const media = Buffer.from(await reports[0].options.body.get('media').arrayBuffer());
  assert.deepEqual(jpegSize(media), {width: 640, height: 360}); // image du tampon, pas le snapshot 320
  assert.notDeepEqual(media, buffered);     // zone entourée en rouge
  await detector.stop();
  assert.equal(detector.bufferedImage(2), null); // tampon libéré à l'arrêt
});

test('detector: empty buffer falls back to snapshot, annotate can be off', async () => {
  const snapshot = makeJpeg(320, 180);
  let snapshotCalls = 0;
  const {detector, reports, emit} = harness({
    annotate: false,
    snapshotFn: async () => { snapshotCalls++; return {jpeg: snapshot}; }
  });
  detector.start();
  await emit(frame(0));
  await emit(withRect(10, 10, 40, 30));
  await emit(withRect(60, 10, 40, 30));
  assert.equal(reports.length, 1);
  assert.equal(snapshotCalls, 1);
  const media = Buffer.from(await reports[0].options.body.get('media').arrayBuffer());
  assert.deepEqual(media, snapshot); // ni tampon ni annotation : snapshot tel quel
  await detector.stop();
});
