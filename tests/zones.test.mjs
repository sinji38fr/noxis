import test from 'node:test';
import assert from 'node:assert/strict';
import {changedBoxInZones, MotionDetector, FRAME_SIZE, FRAME_WIDTH} from '../motion.mjs';
import {normalizeZones, ZoneStore, MAX_ZONES_PER_CAMERA} from '../zones.mjs';

const frame = (value = 0) => Buffer.alloc(FRAME_SIZE, value);
const withRect = (x, y, w, h, value = 200) => {
  const f = frame(0);
  for (let row = y; row < y + h; row++) f.fill(value, row * FRAME_WIDTH + x, row * FRAME_WIDTH + x + w);
  return f;
};
const zone = (x, y, width, height, extra = {}) =>
  ({id: 'z1', name: 'Portail', enabled: true, x, y, width, height, ...extra});

test('zones: motion inside the zone triggers, outside is ignored', () => {
  // Zone = quart haut-gauche (80x45 px).
  const zones = [zone(0, 0, 0.5, 0.5)];
  const inside = changedBoxInZones(frame(0), withRect(10, 10, 20, 10), zones);
  assert.ok(inside);
  assert.deepEqual({x: inside.x, y: inside.y, width: inside.width, height: inside.height},
    {x: 10, y: 10, width: 20, height: 10});
  assert.equal(inside.zone.name, 'Portail');
  // Même mouvement, mais hors zone : rien.
  assert.equal(changedBoxInZones(frame(0), withRect(100, 60, 20, 10), zones), null);
  // À cheval sur le bord : seule la partie dans la zone compte.
  const partial = changedBoxInZones(frame(0), withRect(70, 10, 20, 10), zones);
  assert.deepEqual({x: partial.x, width: partial.width}, {x: 70, width: 10});
});

test('zones: percent is relative to zone area, not the whole image', () => {
  const zones = [zone(0, 0, 0.5, 0.5)]; // 80x45 = 3600 px, quart de l'image
  const box = changedBoxInZones(frame(0), withRect(0, 0, 36, 10), zones); // 360 px changés
  assert.ok(Math.abs(box.pct - 10) < 0.01, `expected ~10% of zone, got ${box.pct}`);
  // Recouvrements : l'union compte une fois, pas double.
  const overlap = changedBoxInZones(frame(0), withRect(0, 0, 36, 10),
    [zone(0, 0, 0.5, 0.5), zone(0, 0, 0.5, 0.5, {id: 'z2', name: 'Bis'})]);
  assert.ok(Math.abs(overlap.pct - 10) < 0.01, `overlap double-counted: ${overlap.pct}`);
});

test('zones: no zone or only disabled zones = full image, as before', () => {
  const moved = withRect(100, 60, 20, 10);
  for (const zones of [[], null, undefined, [zone(0, 0, 0.5, 0.5, {enabled: false})]]) {
    const box = changedBoxInZones(frame(0), moved, zones);
    assert.ok(box, 'full-frame motion must still be seen');
    assert.equal(box.zone, null);
    assert.ok(Math.abs(box.pct - 200 / FRAME_SIZE * 100) < 0.01);
  }
});

test('zones: the zone with most changed pixels is named', () => {
  const zones = [zone(0, 0, 0.5, 1, {id: 'left', name: 'Gauche'}),
    zone(0.5, 0, 0.5, 1, {id: 'right', name: 'Droite'})];
  const both = withRect(10, 10, 10, 10);
  for (let row = 10; row < 40; row++) both.fill(200, row * FRAME_WIDTH + 100, row * FRAME_WIDTH + 130);
  const box = changedBoxInZones(frame(0), both, zones);
  assert.equal(box.zone.id, 'right');
  assert.equal(box.zone.name, 'Droite');
});

test('zones: normalization clamps, reorders, rejects tiny or invalid', () => {
  const [z] = normalizeZones([{x: 0.8, y: 0.9, width: -0.3, height: 0.5, name: '  Cour  '}]);
  assert.deepEqual({x: z.x, y: z.y, width: z.width, height: z.height, name: z.name, enabled: z.enabled},
    {x: 0.5, y: 0.9, width: 0.3, height: 0.1, name: 'Cour', enabled: true});
  assert.ok(z.id);
  assert.throws(() => normalizeZones([{x: 0, y: 0, width: 0.01, height: 0.5}]), /trop petite/);
  assert.throws(() => normalizeZones([{x: 'a', y: 0, width: 0.5, height: 0.5}]), /invalides/);
  assert.throws(() => normalizeZones('nope'), /liste attendue/);
  assert.throws(() => normalizeZones(Array.from({length: MAX_ZONES_PER_CAMERA + 1},
    () => ({x: 0, y: 0, width: 0.5, height: 0.5}))), /maximum/);
  // Rechargement tolérant : les zones invalides du disque sont écartées.
  assert.equal(normalizeZones([{x: 0, y: 0, width: 0.5, height: 0.5}, {bad: 1}, null],
    {tolerant: true}).length, 1);
});

test('zones: store persists through read/write state and reloads', async () => {
  let saved = null;
  const writeStateFn = async (name, data) => { assert.equal(name, 'motion-zones'); saved = data; };
  const store = new ZoneStore({logger: {warn() {}}, persistent: true,
    readStateFn: async () => ({}), writeStateFn});
  const zones = await store.set(2, [{x: 0.1, y: 0.2, width: 0.3, height: 0.4, name: 'Portail'}]);
  assert.equal(zones.length, 1);
  assert.equal(saved[2][0].name, 'Portail');
  assert.equal(store.activeZones(2).length, 1);
  assert.deepEqual(store.zones(3), []);
  // Nouveau store relisant le même fichier : zones retrouvées.
  const reloaded = new ZoneStore({logger: {warn() {}}, persistent: true,
    readStateFn: async () => saved, writeStateFn});
  await reloaded.load();
  assert.equal(reloaded.zones(2)[0].name, 'Portail');
  // Suppression : liste vide = plus de zone, fichier nettoyé.
  await store.set(2, []);
  assert.deepEqual(saved, {});
  assert.deepEqual(store.zones(2), []);
});

function harness(zones) {
  const reports = [];
  let emit = null;
  const zoneStore = new ZoneStore({logger: {warn() {}}, persistent: false,
    readStateFn: async () => ({}), writeStateFn: async () => {}});
  const detector = new MotionDetector({
    enabled: true, channels: [2], sensitivity: 1, cooldownMs: 40,
    reportUrl: 'http://monitoring.test/monitoring/api/v1/report',
    clientProvider: async () => ({username: 'u', password: 'p'}),
    frameSource: (channel, onFrame, signal) => new Promise(resolve => {
      emit = f => detector.onFrame(channel, f);
      signal.addEventListener('abort', resolve, {once: true});
    }),
    snapshotFn: async () => ({jpeg: Buffer.from([255, 216, 255, 217])}),
    annotate: false, snowdropUrl: '', zoneStore,
    objectDetector: {enabled: false, status: () => ({enabled: false})},
    fetchImpl: async (url, options) => { reports.push({url, options}); return {ok: true, status: 202}; },
    nameProvider: async () => [{channel: 2, name: 'Portail'}],
    logger: {log() {}, warn() {}}
  });
  return {detector, reports, zoneStore, emit: f => emit(f), zones};
}

test('detector: motion outside zones never alerts, inside names the zone', async () => {
  const {detector, reports, zoneStore, emit} = harness();
  await zoneStore.set(2, [{x: 0, y: 0, width: 0.5, height: 0.5, name: 'Entrée'}]);
  detector.start();
  await emit(frame(0));
  await emit(withRect(100, 60, 40, 25));  // hors zone
  await emit(withRect(110, 60, 40, 25));  // hors zone encore : aucun streak
  assert.equal(reports.length, 0);
  await emit(withRect(10, 10, 20, 15));   // dans la zone, streak 1
  await emit(withRect(30, 10, 20, 15));   // streak 2 -> warn
  assert.equal(reports.length, 1);
  const metadata = JSON.parse(reports[0].options.body.get('metadata'));
  assert.equal(metadata.data.motion_zone.name, 'Entrée');
  assert.match(metadata.message, /zone « Entrée »/);
  // État : zones visibles par caméra.
  const status = detector.status();
  assert.equal(status.channels[0].zones.length, 1);
  assert.equal(status.channels[0].zones[0].name, 'Entrée');
  assert.equal(status.zonesPersistent, false);
  await detector.stop();
});
