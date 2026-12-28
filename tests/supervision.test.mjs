import test from 'node:test';
import assert from 'node:assert/strict';
import {MotionDetector, FRAME_SIZE, FRAME_WIDTH} from '../motion.mjs';
import {normalizeSchedule, normalizeAbsence, scheduleActiveAt,
  absenceActiveAt, SupervisionStore} from '../supervision.mjs';

const at = (h, m = 0, day = 28) => new Date(2026, 11, day, h, m); // heure locale

test('supervision: normal range, start included, end excluded', () => {
  const day = {mode: 'range', start: '08:00', end: '18:30'};
  assert.equal(scheduleActiveAt(day, at(7, 59)), false);
  assert.equal(scheduleActiveAt(day, at(8, 0)), true);
  assert.equal(scheduleActiveAt(day, at(12, 0)), true);
  assert.equal(scheduleActiveAt(day, at(18, 29)), true);
  assert.equal(scheduleActiveAt(day, at(18, 30)), false);
  assert.equal(scheduleActiveAt(day, at(23, 0)), false);
});

test('supervision: range crossing midnight (night 22:00 -> 06:00)', () => {
  const night = {mode: 'range', start: '22:00', end: '06:00'};
  assert.equal(scheduleActiveAt(night, at(21, 59)), false);
  assert.equal(scheduleActiveAt(night, at(22, 0)), true);
  assert.equal(scheduleActiveAt(night, at(23, 59)), true);
  assert.equal(scheduleActiveAt(night, at(0, 0)), true);
  assert.equal(scheduleActiveAt(night, at(5, 59)), true);
  assert.equal(scheduleActiveAt(night, at(6, 0)), false);
  assert.equal(scheduleActiveAt(night, at(12, 0)), false);
});

test('supervision: always mode (and missing schedule) supervises anytime', () => {
  for (const schedule of [{mode: 'always'}, null, undefined]) {
    assert.equal(scheduleActiveAt(schedule, at(3, 0)), true);
    assert.equal(scheduleActiveAt(schedule, at(15, 0)), true);
  }
});

test('supervision: schedule validation rejects bad input clearly', () => {
  assert.deepEqual(normalizeSchedule({mode: 'always'}), {mode: 'always'});
  assert.deepEqual(normalizeSchedule({mode: 'range', start: '22:00', end: '06:00'}),
    {mode: 'range', start: '22:00', end: '06:00'});
  assert.throws(() => normalizeSchedule({mode: 'range', start: '22:00', end: '22:00'}), /doivent différer/);
  assert.throws(() => normalizeSchedule({mode: 'range', start: '25:00', end: '06:00'}), /HH:MM/);
  assert.throws(() => normalizeSchedule({mode: 'range', start: '22h', end: '06:00'}), /HH:MM/);
  assert.throws(() => normalizeSchedule({mode: 'range', end: '06:00'}), /HH:MM/);
  assert.throws(() => normalizeSchedule({mode: 'sometimes'}), /Mode de supervision invalide/);
  assert.throws(() => normalizeSchedule(null), /invalide/);
  // Rechargement tolérant : entrée du disque invalide = retour à toujours.
  assert.deepEqual(normalizeSchedule({mode: 'range', start: 'x', end: 'y'}, {tolerant: true}),
    {mode: 'always'});
});

test('supervision: absence validation, window, future and past', () => {
  const absence = normalizeAbsence({start: at(10, 0, 28).toISOString(), end: at(10, 0, 30).toISOString()});
  assert.equal(absenceActiveAt(absence, at(9, 59, 28)), false); // future
  assert.equal(absenceActiveAt(absence, at(10, 0, 28)), true);  // début inclus
  assert.equal(absenceActiveAt(absence, at(23, 0, 29)), true);
  assert.equal(absenceActiveAt(absence, at(10, 0, 30)), false); // fin exclue
  assert.equal(absenceActiveAt(absence, at(12, 0, 31)), false); // passée
  assert.equal(absenceActiveAt(null, at(12, 0)), false);
  assert.equal(normalizeAbsence(null), null);
  assert.throws(() => normalizeAbsence({start: at(10, 0, 30).toISOString(), end: at(10, 0, 28).toISOString()}),
    /fin doit être après le début/);
  assert.throws(() => normalizeAbsence({start: 'demain', end: at(10, 0, 30).toISOString()}), /invalides/);
  assert.throws(() => normalizeAbsence({}), /invalides/);
});

test('supervision: store persists schedules + absence and reloads', async () => {
  let saved = null;
  const writeStateFn = async (name, data) => { assert.equal(name, 'motion-supervision'); saved = data; };
  const store = new SupervisionStore({logger: {warn() {}}, persistent: true,
    readStateFn: async () => ({}), writeStateFn});
  assert.deepEqual(store.schedule(2), {mode: 'always'}); // défaut sans config
  await store.setSchedule(2, {mode: 'range', start: '22:00', end: '06:00'});
  await store.setAbsence({start: at(10, 0, 28).toISOString(), end: at(10, 0, 30).toISOString()});
  assert.equal(saved.schedules[2].start, '22:00');
  assert.ok(saved.absence.start);
  const reloaded = new SupervisionStore({logger: {warn() {}}, persistent: true,
    readStateFn: async () => saved, writeStateFn});
  await reloaded.load();
  assert.deepEqual(reloaded.schedule(2), {mode: 'range', start: '22:00', end: '06:00'});
  assert.equal(reloaded.absenceActive(at(12, 0, 29)), true);
  // Décision complète : hors plage mais absence active = supervisé ;
  // absence passée = retour à la plage seule.
  assert.equal(reloaded.supervisedAt(2, at(12, 0, 29)), true);
  assert.equal(reloaded.supervisedAt(2, at(12, 0, 31)), false);
  assert.equal(reloaded.supervisedAt(2, at(23, 0, 31)), true);
  // État présenté : absence terminée non présentée.
  assert.equal(reloaded.state(at(12, 0, 29)).absence.active, true);
  assert.equal(reloaded.state(at(12, 0, 31)).absence, null);
  // Annulation de l'absence et retour à toujours : fichier nettoyé.
  await reloaded.setAbsence(null);
  await reloaded.setSchedule(2, {mode: 'always'});
  assert.deepEqual(saved, {schedules: {}, absence: null});
  assert.equal(reloaded.supervisedAt(2, at(12, 0)), true);
});

const frame = (value = 0) => Buffer.alloc(FRAME_SIZE, value);
const withRect = (x, y, w, h, value = 200) => {
  const f = frame(0);
  for (let row = y; row < y + h; row++) f.fill(value, row * FRAME_WIDTH + x, row * FRAME_WIDTH + x + w);
  return f;
};

function harness() {
  const reports = [];
  const events = [];
  let current = at(12, 0);
  const supervisionStore = new SupervisionStore({logger: {warn() {}}, persistent: false,
    readStateFn: async () => ({}), writeStateFn: async () => {}});
  const person = {class: 'person', label: 'personne', confidence: 0.9,
    box: {x: 10, y: 10, width: 40, height: 80}};
  const detector = new MotionDetector({
    enabled: true, channels: [2], sensitivity: 1, cooldownMs: 40,
    reportUrl: 'http://monitoring.test/monitoring/api/v1/report',
    clientProvider: async () => ({username: 'u', password: 'p'}),
    frameSource: (channel, onFrame, signal) => new Promise(resolve => {
      signal.addEventListener('abort', resolve, {once: true});
    }),
    snapshotFn: async () => ({jpeg: Buffer.from([255, 216, 255, 217])}),
    annotate: false, snowdropUrl: '', supervisionStore,
    objectDetector: {enabled: true, filter: true,
      status: () => ({enabled: true, filter: true}),
      detect: async () => ({detections: [person], wanted: [person], rejected: [], inferenceMs: 1})},
    eventStore: {add: async event => { events.push(event); }},
    fetchImpl: async (url, options) => { reports.push({url, options}); return {ok: true, status: 202}; },
    nameProvider: async () => [{channel: 2, name: 'Portail'}],
    logger: {log() {}, warn() {}},
    now: () => current.getTime()
  });
  const move = async () => {
    await detector.onFrame(2, frame(0));
    await detector.onFrame(2, withRect(10, 10, 20, 15));
    await detector.onFrame(2, withRect(30, 10, 20, 15));
  };
  return {detector, reports, events, supervisionStore,
    setNow: date => { current = date; }, move};
}

test('detector: outside the camera range, no alert and no event; inside, unchanged', async () => {
  const {detector, reports, events, supervisionStore, setNow, move} = harness();
  await supervisionStore.setSchedule(2, {mode: 'range', start: '22:00', end: '06:00'});
  detector.start();
  setNow(at(12, 0)); // hors plage nuit
  await move();
  assert.equal(reports.length, 0);
  assert.equal(events.length, 0);
  let status = detector.status();
  assert.equal(status.channels[0].state, 'offhours');
  assert.deepEqual(
    {mode: status.channels[0].supervision.mode, supervised: status.channels[0].supervision.supervised},
    {mode: 'range', supervised: false});
  setNow(at(23, 0)); // dans la plage
  await move();
  assert.equal(reports.length, 1);
  assert.equal(events.length, 1);
  status = detector.status();
  assert.equal(status.channels[0].supervision.supervised, true);
  await detector.stop();
});

test('detector: away mode forces supervision outside the range, then releases', async () => {
  const {detector, reports, events, supervisionStore, setNow, move} = harness();
  await supervisionStore.setSchedule(2, {mode: 'range', start: '22:00', end: '06:00'});
  await supervisionStore.setAbsence(
    {start: at(10, 0, 28).toISOString(), end: at(10, 0, 30).toISOString()});
  detector.start();
  setNow(at(9, 0, 28)); // absence future, hors plage : rien
  await move();
  assert.equal(reports.length, 0);
  setNow(at(12, 0, 29)); // absence active, hors plage : forcé
  await move();
  assert.equal(reports.length, 1);
  assert.equal(events.length, 1);
  const status = detector.status();
  assert.equal(status.supervision.absence.active, true);
  assert.equal(status.channels[0].supervision.absenceForced, true);
  setNow(at(12, 0, 31)); // absence passée : retour à la plage, rien à midi
  await move();
  assert.equal(reports.length, 1);
  assert.equal(detector.status().supervision.absence, null);
  // Annulation en pleine absence : retour immédiat aux plages.
  await supervisionStore.setAbsence(
    {start: at(10, 0, 31).toISOString(), end: new Date(2027, 0, 2, 10, 0).toISOString()});
  setNow(at(12, 0, 31));
  assert.equal(detector.status().channels[0].supervision.supervised, true);
  await supervisionStore.setAbsence(null);
  assert.equal(detector.status().channels[0].supervision.supervised, false);
  await detector.stop();
});

test('detector: always mode is the unchanged default', async () => {
  const {detector, reports, events, setNow, move} = harness();
  detector.start();
  setNow(at(12, 0));
  await move();
  assert.equal(reports.length, 1);
  assert.equal(events.length, 1);
  assert.deepEqual(detector.status().channels[0].supervision,
    {mode: 'always', supervised: true, absenceForced: false});
  await detector.stop();
});
