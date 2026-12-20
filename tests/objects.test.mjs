import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {decodeYolox, nms, parseObjectClasses, ObjectDetector,
  COCO_CLASSES, MODEL_INPUT} from '../objects.mjs';
import {MotionDetector, FRAME_SIZE} from '../motion.mjs';

// Sortie YOLOX synthétique : toutes les lignes à confiance nulle sauf celles
// qu'on remplit. Ligne i de la grille stride 8 : x = i % 52, y = i / 52.
function syntheticOutput(entries) {
  const rows = 52 * 52 + 26 * 26 + 13 * 13;
  const output = new Float32Array(rows * 85);
  for (const {row, cx, cy, w, h, objectness, classIndex, classScore} of entries) {
    const o = row * 85;
    output[o] = cx; output[o + 1] = cy;
    output[o + 2] = Math.log(w); output[o + 3] = Math.log(h);
    output[o + 4] = objectness;
    output[o + 5 + classIndex] = classScore;
  }
  return output;
}

test('decode: une personne est décodée, traduite et replacée dans l’image', () => {
  // Grille stride 8, cellule (10, 20) -> centre modèle ((10+0.5)*8, (20+0.5)*8)
  // ratio 0.65 (640 -> 416) : centre image (129, 252), taille 20*8/0.65=246.
  const output = syntheticOutput([
    {row: 20 * 52 + 10, cx: 0.5, cy: 0.5, w: 20, h: 30, objectness: 0.9, classIndex: 0, classScore: 0.95}
  ]);
  const detections = decodeYolox(output, {ratio: 0.65, imageWidth: 640, imageHeight: 360, minConfidence: 0.5});
  assert.equal(detections.length, 1);
  assert.equal(detections[0].class, 'person');
  assert.equal(detections[0].label, 'personne');
  assert.ok(Math.abs(detections[0].confidence - 0.855) < 0.001);
  assert.ok(Math.abs(detections[0].box.x - (129 - 123)) <= 2);
  assert.ok(Math.abs(detections[0].box.width - 246) <= 2);
});

test('decode: confiance sous le seuil et sortie vide donnent rien', () => {
  const output = syntheticOutput([
    {row: 0, cx: 0, cy: 0, w: 10, h: 10, objectness: 0.6, classIndex: 2, classScore: 0.7}
  ]);
  assert.equal(decodeYolox(output, {minConfidence: 0.5}).length, 0); // 0.42 < 0.5
  assert.equal(decodeYolox(new Float32Array(0)).length, 0);
  assert.equal(decodeYolox(null).length, 0);
});

test('nms: les doublons de même classe sont supprimés, pas les autres classes', () => {
  const box = {x: 10, y: 10, width: 100, height: 100};
  const kept = nms([
    {class: 'person', confidence: 0.9, box},
    {class: 'person', confidence: 0.8, box: {x: 15, y: 12, width: 100, height: 100}},
    {class: 'dog', confidence: 0.7, box},
    {class: 'person', confidence: 0.6, box: {x: 300, y: 10, width: 50, height: 50}}
  ]);
  assert.equal(kept.length, 3);
  assert.equal(kept[0].confidence, 0.9);
});

test('classes: noms COCO et libellés français acceptés, défaut sinon', () => {
  assert.deepEqual(parseObjectClasses('person,voiture,chien'), ['person', 'car', 'dog']);
  assert.ok(parseObjectClasses('').includes('person'));
  assert.ok(parseObjectClasses('nimportequoi').includes('person'));
  assert.equal(COCO_CLASSES.length, 80);
});

function fakeDetector({detections = [], filter = false, fail = false} = {}) {
  return {
    enabled: true, filter,
    async detect() {
      if (fail) return null;
      const wanted = detections.filter(d => d.class === 'person');
      return {detections, wanted, inferenceMs: 42};
    },
    status: () => ({enabled: true, loaded: true, model: 'yolox-tiny', classes: ['person'],
      minConfidence: 0.5, filter, lastError: null, lastDetection: null})
  };
}

const frame = (value = 0) => Buffer.alloc(FRAME_SIZE, value);
const withBlock = (start, size) => { const f = frame(0); f.fill(200, start, start + size); return f; };

function harness(objectDetector) {
  const reports = [];
  let emit = null;
  const detector = new MotionDetector({
    enabled: true, channels: [2], sensitivity: 1, cooldownMs: 40,
    reportUrl: 'http://monitoring.test/report',
    clientProvider: async () => ({username: 'u', password: 'p'}),
    frameSource: (channel, onFrame, signal) => new Promise(resolve => {
      emit = f => detector.onFrame(channel, f, Buffer.from([255, 216, 255, 217]));
      signal.addEventListener('abort', resolve, {once: true});
    }),
    snapshotFn: async () => ({jpeg: Buffer.from([255, 216, 255, 217])}),
    annotate: false, objectDetector, snowdropUrl: '',
    fetchImpl: async (url, options) => { reports.push(options); return {ok: true, status: 202}; },
    nameProvider: async () => [{channel: 2, name: 'Portail'}],
    logger: {log() {}, warn() {}}
  });
  return {detector, reports, emit: f => emit(f)};
}

async function trigger({emit}) {
  await emit(frame(0));
  await emit(withBlock(0, 1000));
  await emit(withBlock(2000, 1000));
}

test('intégration: alerte enrichie avec l’objet détecté', async () => {
  const person = {class: 'person', label: 'personne', confidence: 0.92, box: {x: 10, y: 20, width: 80, height: 200}};
  const h = harness(fakeDetector({detections: [person]}));
  h.detector.start();
  await trigger(h);
  assert.equal(h.reports.length, 1);
  const metadata = JSON.parse(h.reports[0].body.get('metadata'));
  assert.match(metadata.title, /Personne détectée — Portail/);
  assert.match(metadata.message, /personne \(confiance 92 %\)/);
  assert.equal(metadata.data.objects[0].class, 'person');
  assert.equal(metadata.data.inference_ms, 42);
  assert.equal(h.detector.status().channels[0].lastObject.objects[0].label, 'personne');
  await h.detector.stop();
});

test('intégration: filtrage désactivé, alerte quand même mais aucun événement enrôlable sans zone', async () => {
  const h = harness(fakeDetector({detections: [], filter: false}));
  h.detector.start();
  await trigger(h);
  assert.equal(h.reports.length, 1);
  const metadata = JSON.parse(h.reports[0].body.get('metadata'));
  assert.match(metadata.message, /Objet non identifié/);
  // Sans boîte détectée : jamais proposé dans les événements récents.
  assert.deepEqual(await h.detector.events.list(), []);
  await h.detector.stop();
});

test('intégration: filtre strict, aucun objet voulu = pas d’alerte ni de ok', async () => {
  const h = harness(fakeDetector({detections: [], filter: true}));
  h.detector.start();
  await trigger(h);
  assert.equal(h.reports.length, 0);
  assert.deepEqual(await h.detector.events.list(), []); // ni événement récent
  await new Promise(r => setTimeout(r, 90));
  assert.equal(h.reports.length, 0); // pas de ok orphelin
  await h.detector.stop();
});

test('intégration: échec du modèle = repli V1, alerte envoyée', async () => {
  const h = harness(fakeDetector({fail: true}));
  h.detector.start();
  await trigger(h);
  assert.equal(h.reports.length, 1);
  const metadata = JSON.parse(h.reports[0].body.get('metadata'));
  assert.match(metadata.title, /Mouvement détecté/);
  assert.deepEqual(await h.detector.events.list(), []); // pas de zone, pas d'enrôlement
  await h.detector.stop();
});

test('ObjectDetector: désactivé ou modèle absent = null sans exception', async () => {
  const off = new ObjectDetector({enabled: false, logger: {warn() {}}});
  assert.equal(await off.detect(Buffer.from([1, 2, 3])), null);
  const missing = new ObjectDetector({
    enabled: true, modelPath: '/nonexistent/yolox_tiny.onnx',
    imageSizeFn: () => ({width: 640, height: 360}),
    preprocessFn: async () => new Float32Array(3 * MODEL_INPUT * MODEL_INPUT),
    logger: {warn() {}}
  });
  assert.equal(await missing.detect(Buffer.from([255, 216, 255, 217])), null);
  assert.ok(missing.status().lastError);
  assert.equal(missing.status().loaded, false);
});

// Inférence réelle si le modèle est présent localement (build Docker ou
// MOTION_OBJECT_MODEL) ; ignorée sinon, les tests ne dépendent pas du réseau.
const modelPath = process.env.MOTION_OBJECT_MODEL || '/app/models/yolox_tiny.onnx';
test('inférence réelle YOLOX sur image générée', {skip: !existsSync(modelPath)}, async () => {
  const jpeg = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=gray:s=640x360', '-frames:v', '1',
    '-f', 'image2pipe', '-c:v', 'mjpeg', 'pipe:1']).stdout;
  const {jpegSize} = await import('../motion.mjs');
  const detector = new ObjectDetector({
    enabled: true, modelPath, imageSizeFn: jpegSize,
    classes: ['person'], minConfidence: 0.5, logger: {warn() {}}
  });
  const result = await detector.detect(jpeg);
  assert.ok(result, 'le modèle doit se charger et répondre');
  assert.ok(Array.isArray(result.detections));
  assert.equal(result.wanted.length, 0); // image unie : aucune personne
  assert.ok(result.inferenceMs >= 0);
  assert.equal(detector.status().loaded, true);
});

test('personBoxPlausible: immense et très large rejetées, assise acceptée', async () => {
  const {personBoxPlausible} = await import('../objects.mjs');
  assert.equal(personBoxPlausible({x: 100, y: 20, width: 80, height: 220}, 640, 360).ok, true);
  assert.equal(personBoxPlausible({x: 100, y: 100, width: 160, height: 160}, 640, 360).ok, true); // assise
  assert.equal(personBoxPlausible({x: 10, y: 10, width: 620, height: 340}, 640, 360).ok, false); // immense
  assert.equal(personBoxPlausible({x: 10, y: 100, width: 500, height: 120}, 640, 360).ok, false); // très large
  assert.equal(personBoxPlausible({x: 10, y: 10, width: 12, height: 24}, 640, 360).ok, false); // minuscule
});

test('ObjectDetector: boîte personne immense écartée des objets voulus', async () => {
  const output = syntheticOutput([
    // Personne immense couvrant presque tout le cadre 640x360.
    {row: 26 * 52 + 26, cx: 0.5, cy: 0.5, w: 78, h: 42, objectness: 0.95, classIndex: 0, classScore: 0.95}
  ]);
  const detector = new ObjectDetector({
    enabled: true,
    imageSizeFn: () => ({width: 640, height: 360}),
    preprocessFn: async () => new Float32Array(3 * MODEL_INPUT * MODEL_INPUT),
    sessionFactory: async () => ({
      ort: {Tensor: class { constructor(type, data, dims) { this.data = data; this.dims = dims; } }},
      session: {
        inputNames: ['images'], outputNames: ['output'],
        run: async () => ({output: {data: output}})
      }
    }),
    logger: {warn() {}}
  });
  const result = await detector.detect(Buffer.from([255, 216, 255, 217]));
  assert.equal(result.detections.length, 1);
  assert.equal(result.wanted.length, 0);
  assert.equal(result.rejected.length, 1);
  assert.match(result.rejected[0].reason, /trop/);
});
