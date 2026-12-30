import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {JournalStore, localDay} from '../journal.mjs';
import {MotionDetector} from '../motion.mjs';

const jpeg = Buffer.from([255, 216, 255, 217]);
const silent = {log() {}, warn() {}};
const person = {class: 'person', label: 'personne', confidence: 0.92,
  box: {x: 10, y: 20, width: 80, height: 200}, wanted: true};
const cat = {class: 'cat', label: 'chat', confidence: 0.7,
  box: {x: 1, y: 2, width: 30, height: 20}, wanted: false};

test('journal: empty summary is clean', async () => {
  const store = new JournalStore({dataDir: '', logger: silent});
  const summary = await store.summary();
  assert.equal(summary.persistent, false);
  assert.equal(summary.totalEntries, 0);
  assert.deepEqual(summary.totals, {});
  assert.deepEqual(summary.byDay, []);
  assert.deepEqual(summary.entries, []);
  assert.deepEqual(summary.alerts, {sent: 0, filtered: 0, failed: 0});
});

test('journal: entry keeps class, camera, time and image; summary counts per day and class', async () => {
  let now = new Date(2026, 11, 30, 10, 15).getTime();
  const store = new JournalStore({dataDir: '', logger: silent, now: () => now});
  const entry = await store.add({
    channel: 2, camera: 'Portail', changedPct: 3.2,
    zone: {id: 'z1', name: 'Entrée'},
    detections: [person, cat], alert: 'sent',
    alertReason: 'wanted_object', jpeg
  });
  assert.equal(entry.primaryClass, 'person');
  assert.equal(entry.camera, 'Portail');
  assert.equal(entry.day, '2026-12-30');
  assert.equal(entry.hasImage, true);
  assert.equal(entry.image, undefined); // jamais l'image dans la vue
  assert.ok((await store.image(entry.id)).equals(jpeg));

  now = new Date(2026, 11, 29, 23, 5).getTime();
  await store.add({channel: 1, camera: 'Jardin', detections: [],
    alert: 'filtered', alertReason: 'no_wanted_object_strict_filter', jpeg});
  await store.add({channel: 2, camera: 'Portail', detections: [cat],
    alert: 'filtered', alertReason: 'no_wanted_object_strict_filter', jpeg});

  now = new Date(2026, 11, 30, 12, 0).getTime();
  const summary = await store.summary({days: 7});
  assert.equal(summary.totalEntries, 3);
  assert.deepEqual(summary.totals, {person: 1, cat: 2, none: 1});
  assert.deepEqual(summary.alerts, {sent: 1, filtered: 2, failed: 0});
  assert.equal(summary.byDay.length, 2);
  assert.equal(summary.byDay[0].day, '2026-12-30');
  assert.deepEqual(summary.byDay[0].classes, {person: 1, cat: 1});
  assert.equal(summary.byDay[1].day, '2026-12-29');
  assert.deepEqual(summary.byDay[1].classes, {none: 1, cat: 1});

  const filtered = await store.summary({days: 7, channel: 2});
  assert.equal(filtered.totalEntries, 2);
  assert.deepEqual(filtered.totals, {person: 1, cat: 2});
  assert.equal(localDay(new Date(2026, 0, 5, 1, 2)), '2026-01-05');
});

test('journal: retention by age and count deletes expired images', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'noxis-journal-'));
  try {
    let now = new Date(2026, 11, 1, 10, 0).getTime();
    const store = new JournalStore({dataDir: dir, retentionDays: 7,
      maxEntries: 10, logger: silent, now: () => now});
    const old = await store.add({channel: 1, camera: 'Cam', detections: [person],
      alert: 'sent', jpeg});
    now = new Date(2026, 11, 20, 10, 0).getTime();
    const fresh = await store.add({channel: 1, camera: 'Cam', detections: [cat],
      alert: 'filtered', jpeg});
    const summary = await store.summary();
    assert.equal(summary.totalEntries, 1);
    assert.equal(summary.entries[0].id, fresh.id);
    assert.equal(await store.image(old.id), null);
    const files = await readdir(path.join(dir, 'motion-journal'));
    assert.ok(!files.includes(`${old.id}.jpg`));
    assert.ok(files.includes(`${fresh.id}.jpg`));

    // Rechargement après redémarrage : l'entrée fraîche survit.
    const reopened = new JournalStore({dataDir: dir, retentionDays: 7,
      maxEntries: 10, logger: silent, now: () => now});
    assert.equal((await reopened.summary()).totalEntries, 1);
    assert.ok((await reopened.image(fresh.id)).equals(jpeg));

    // Borne en nombre : les plus anciennes partent, images comprises.
    const capped = new JournalStore({dataDir: '', maxEntries: 10,
      logger: silent, now: () => now});
    for (let i = 0; i < 12; i++) {
      await capped.add({channel: 1, camera: `Cam ${i}`, detections: [], jpeg});
    }
    const cappedSummary = await capped.summary({limit: 50});
    assert.equal(cappedSummary.totalEntries, 10);
    assert.equal(cappedSummary.entries[0].camera, 'Cam 11');
  } finally { await rm(dir, {recursive: true, force: true}); }
});

function detectorHarness({analysis, filter = true, fetchImpl} = {}) {
  const reports = [];
  const journal = new JournalStore({dataDir: '', logger: silent});
  const detector = new MotionDetector({
    enabled: true, channels: [2], sensitivity: 1, cooldownMs: 60000,
    reportUrl: 'http://monitoring.test/monitoring/api/v1/report',
    clientProvider: async () => ({username: 'u', password: 'p'}),
    frameSource: async () => {},
    snapshotFn: async () => ({jpeg}),
    objectDetector: {
      enabled: true, filter,
      detect: async () => analysis,
      status: () => ({enabled: true, filter, classes: ['person']})
    },
    snowdrop: {enabled: false, status: () => ({enabled: false})},
    journalStore: journal,
    annotate: false,
    fetchImpl: fetchImpl || (async (url, options) => {
      reports.push({url, options});
      return {ok: true, status: 202};
    }),
    nameProvider: async () => [{channel: 2, name: 'Portail'}],
    logger: silent
  });
  return {detector, reports, journal};
}

test('journal: wanted object alerts exactly as before and is journalled sent', async () => {
  const wanted = {...person};
  delete wanted.wanted;
  const {detector, reports, journal} = detectorHarness({
    analysis: {detections: [wanted], wanted: [wanted], rejected: [], inferenceMs: 12}
  });
  assert.equal(await detector.sendWarn(2, 3.2, null, {id: 'z1', name: 'Entrée'}), true);
  assert.equal(reports.length, 1);
  const metadata = JSON.parse(reports[0].options.body.get('metadata'));
  assert.match(metadata.title, /Personne détectée — Portail/);
  const summary = await journal.summary();
  assert.equal(summary.totalEntries, 1);
  assert.deepEqual(summary.totals, {person: 1});
  const entry = summary.entries[0];
  assert.equal(entry.alert, 'sent');
  assert.equal(entry.alertReason, 'wanted_object');
  assert.equal(entry.camera, 'Portail');
  assert.equal(entry.zone.name, 'Entrée');
  assert.equal(entry.detections[0].confidence, 0.92);
  assert.ok((await journal.image(entry.id)).equals(jpeg));
});

test('journal: strict filter still blocks the alert and journals the filtered episode', async () => {
  const unwanted = {...cat};
  delete unwanted.wanted;
  const {detector, reports, journal} = detectorHarness({
    analysis: {detections: [unwanted], wanted: [], rejected: [], inferenceMs: 9},
    filter: true
  });
  assert.equal(await detector.sendWarn(2, 2.5), false);
  assert.equal(reports.length, 0); // aucune alerte, comme avant
  const summary = await journal.summary();
  assert.equal(summary.totalEntries, 1);
  assert.deepEqual(summary.totals, {cat: 1});
  assert.equal(summary.entries[0].alert, 'filtered');
  assert.equal(summary.entries[0].alertReason, 'no_wanted_object_strict_filter');
  assert.ok((await journal.image(summary.entries[0].id)).equals(jpeg));
});

test('journal: motion without object is journalled as none, alert unchanged', async () => {
  const {detector, reports, journal} = detectorHarness({
    analysis: {detections: [], wanted: [], rejected: [], inferenceMs: 5},
    filter: false
  });
  assert.equal(await detector.sendWarn(2, 4.1), true);
  assert.equal(reports.length, 1);
  const metadata = JSON.parse(reports[0].options.body.get('metadata'));
  assert.match(metadata.message, /Objet non identifié/);
  const summary = await journal.summary();
  assert.deepEqual(summary.totals, {none: 1});
  assert.equal(summary.entries[0].primaryClass, 'none');
  assert.equal(summary.entries[0].alert, 'sent');
});

test('journal: failed report is journalled failed with its reason', async () => {
  const wanted = {...person};
  delete wanted.wanted;
  const {detector, journal} = detectorHarness({
    analysis: {detections: [wanted], wanted: [wanted], rejected: [], inferenceMs: 3},
    fetchImpl: async () => ({ok: false, status: 503})
  });
  assert.equal(await detector.sendWarn(2, 3.0), true);
  const summary = await journal.summary();
  assert.equal(summary.entries[0].alert, 'failed');
  assert.equal(summary.entries[0].alertError, 'HTTP 503');
});
