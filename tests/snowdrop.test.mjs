import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {SnowdropClient, normalizeSnowdropUrl, normalizeSnowdropResult} from '../snowdrop.mjs';
import {MotionDetector, FRAME_SIZE} from '../motion.mjs';

const jpeg = Buffer.from([255, 216, 255, 217]);
const silent = {log() {}, warn() {}};

// Faux serveur Snowdrop : répond selon le mode, capture la requête reçue.
function fakeSnowdrop(mode) {
  const seen = {requests: 0, contentType: null, body: ''};
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      seen.requests++;
      seen.contentType = req.headers['content-type'];
      seen.body = Buffer.concat(chunks).toString('latin1');
      if (mode === 'slow') return; // ne répond jamais : timeout côté client
      if (mode === 'error') { res.writeHead(500); res.end('boom'); return; }
      res.writeHead(200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify({
        description: 'Un homme devant le portail, un colis à la main.',
        objects: [],
        known: mode === 'unknown' ? [] : [{name: 'Olivier', kind: 'personne', confidence: 0.87}],
        known_status: mode === 'unknown' ? 'unknown' : 'recognized',
        unknown_persons: mode === 'unknown' ? 1 : 0,
        known_candidates: mode === 'unknown'
          ? [{name: 'Alice', kind: 'personne', confidence: 0.5, recognized: false, uncertain: false}]
          : [{name: 'Olivier', kind: 'personne', confidence: 0.87, recognized: true, uncertain: false}],
        tags: ['homme', 'portail', 'colis'],
        model: {description: 'qwen', objects: 'yolox-tiny', known: 'siglip2'},
        timings_ms: {known: 120, description: 1800},
        warnings: []
      }));
    });
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () =>
      resolve({server, seen, url: `http://127.0.0.1:${server.address().port}`}));
  });
}

test('snowdrop: url normalization, empty/off disables', () => {
  assert.equal(normalizeSnowdropUrl(''), '');
  assert.equal(normalizeSnowdropUrl('off'), '');
  assert.equal(normalizeSnowdropUrl(' http://snowdrop:8790/ '), 'http://snowdrop:8790');
  assert.throws(() => normalizeSnowdropUrl('ftp://x'));
});

test('snowdrop: result normalization tolerates junk fields', () => {
  const result = normalizeSnowdropResult({
    description: '  Une voiture. ',
    known: [{name: 'Voiture du voisin', kind: 'voiture', confidence: '0.7'}, {name: ''}, null],
    tags: ['voiture', 42, ''],
    timings_ms: {description: 900, autre: 'x'},
    warnings: ['description indisponible: test']
  });
  assert.equal(result.description, 'Une voiture.');
  assert.deepEqual(result.known, [{name: 'Voiture du voisin', kind: 'voiture', confidence: 0.7}]);
  assert.deepEqual(result.tags, ['voiture']);
  assert.deepEqual(result.timings_ms, {description: 900});
  assert.equal(result.warnings.length, 1);
});

test('snowdrop client: success sends multipart image and parses known + description', async () => {
  const {server, seen, url} = await fakeSnowdrop('ok');
  try {
    const client = new SnowdropClient({url, timeoutMs: 2000, logger: silent});
    const result = await client.analyze(jpeg);
    assert.equal(seen.requests, 1);
    assert.match(seen.contentType, /multipart\/form-data/);
    assert.match(seen.body, /name="image"/);
    assert.match(seen.body, /name="objects"\r\n\r\nfalse/);
    assert.equal(result.known[0].name, 'Olivier');
    assert.match(result.description, /portail/);
    assert.equal(client.status().last.ok, true);
    assert.deepEqual(client.status().last.known, ['Olivier']);
  } finally { server.close(); }
});

test('snowdrop client: network failure and HTTP error return null, never throw', async () => {
  const {server, url} = await fakeSnowdrop('error');
  try {
    const client = new SnowdropClient({url, timeoutMs: 2000, logger: silent});
    assert.equal(await client.analyze(jpeg), null);
    assert.equal(client.status().last.ok, false);
    assert.match(client.status().last.error, /HTTP 500/);
  } finally { server.close(); }
  const dead = new SnowdropClient({url: 'http://127.0.0.1:1', timeoutMs: 1000, logger: silent});
  assert.equal(await dead.analyze(jpeg), null);
  assert.equal(dead.status().last.ok, false);
});

test('snowdrop client: short timeout returns null quickly', async () => {
  const {server, url} = await fakeSnowdrop('slow');
  try {
    const client = new SnowdropClient({url, timeoutMs: 300, logger: silent});
    const started = Date.now();
    assert.equal(await client.analyze(jpeg), null);
    assert.ok(Date.now() - started < 3000, 'le timeout doit couper court');
    assert.match(client.status().last.error, /timeout/);
  } finally { server.closeAllConnections?.(); server.close(); }
});

// Intégration détecteur : le rapport monitoring est enrichi, ou inchangé
// si Snowdrop échoue. L'image envoyée à Snowdrop est la non-annotée.
function detectorWith(snowdropUrl, reports) {
  return new MotionDetector({
    channels: [2], sensitivity: 1, cooldownMs: 40, annotate: false,
    reportUrl: 'http://monitoring.test/monitoring/api/v1/report',
    snowdropUrl, snowdropTimeoutMs: 2000,
    clientProvider: async () => ({username: 'u', password: 'p'}),
    frameSource: (channel, onFrame, signal) => new Promise(resolve =>
      signal.addEventListener('abort', resolve, {once: true})),
    snapshotFn: async () => ({jpeg}),
    objectDetector: {
      enabled: true, filter: true,
      detect: async () => {
        const person = {class: 'person', label: 'personne', confidence: 0.9,
          box: {x: 10, y: 20, width: 80, height: 200}};
        return {detections: [person], wanted: [person], inferenceMs: 42};
      },
      status: () => ({enabled: true, loaded: true, classes: ['person'], filter: true})
    },
    fetchImpl: async (url, options) => {
      if (String(url).includes('/analyze')) return fetch(url, options); // vrai faux serveur
      reports.push({url, options});
      return {ok: true, status: 202};
    },
    nameProvider: async () => [{channel: 2, name: 'Portail'}],
    logger: silent
  });
}

const frame = (value = 0) => Buffer.alloc(FRAME_SIZE, value);
const withBlock = (start, size) => { const f = frame(0); f.fill(200, start, start + size); return f; };

async function triggerWarn(detector) {
  detector.start();
  await detector.onFrame(2, frame(0));
  await detector.onFrame(2, withBlock(0, 1000));
  await detector.onFrame(2, withBlock(2000, 1000));
  await detector.stop();
}

test('detector + snowdrop: warn enriched with known entity and description', async () => {
  const {server, seen, url} = await fakeSnowdrop('ok');
  const reports = [];
  try {
    const detector = detectorWith(url, reports);
    await triggerWarn(detector);
    assert.equal(seen.requests, 1);
    assert.equal(reports.length, 1);
    const metadata = JSON.parse(reports[0].options.body.get('metadata'));
    assert.equal(metadata.title, 'Olivier — Portail');
    assert.match(metadata.message, /Reconnu : Olivier/);
    assert.match(metadata.message, /colis à la main/);
    assert.match(metadata.message, /% de l'image a changé/);
    assert.equal(metadata.data.channel, 2);
    assert.ok(metadata.data.changed_pct > 1);
    assert.equal(metadata.data.snowdrop.known[0].name, 'Olivier');
    assert.deepEqual(metadata.data.snowdrop.tags, ['homme', 'portail', 'colis']);
    assert.equal(metadata.data.snowdrop.timings_ms.description, 1800);
    const status = detector.status();
    assert.equal(status.snowdrop.enabled, true);
    assert.equal(status.channels[0].lastSnowdrop.ok, true);
  } finally { server.close(); }
});

test('detector + snowdrop down: warn unchanged, error visible in status', async () => {
  const reports = [];
  const detector = detectorWith('http://127.0.0.1:1', reports);
  await triggerWarn(detector);
  assert.equal(reports.length, 1); // l'alerte part quand même
  const metadata = JSON.parse(reports[0].options.body.get('metadata'));
  assert.match(metadata.title, /Personne détectée — Portail/); // inchangé sans Snowdrop
  assert.equal(metadata.data.snowdrop, undefined);
  const status = detector.status();
  assert.equal(status.channels[0].lastSnowdrop.ok, false);
  assert.ok(status.channels[0].lastSnowdrop.error);
  assert.equal(status.channels[0].lastReport.ok, true);
});

test('detector + snowdrop off: no call, no enrichment', async () => {
  const reports = [];
  const detector = detectorWith('off', reports);
  await triggerWarn(detector);
  assert.equal(reports.length, 1);
  const metadata = JSON.parse(reports[0].options.body.get('metadata'));
  assert.equal(metadata.data.snowdrop, undefined);
  assert.equal(detector.status().snowdrop.enabled, false);
});

test('detector: event kept for assisted enrollment, raw image and snowdrop verdict', async () => {
  const {server, url} = await fakeSnowdrop('ok');
  const reports = [];
  try {
    const detector = detectorWith(url, reports);
    await triggerWarn(detector);
    const events = await detector.events.list();
    assert.equal(events.length, 1);
    assert.equal(events[0].camera, 'Portail');
    assert.equal(events[0].known[0].name, 'Olivier');
    assert.match(events[0].description, /portail/);
    assert.equal(events[0].enrolled, null); // jamais d'auto-enrôlement
    assert.ok((await detector.events.image(events[0].id)).length > 0);
  } finally { server.close(); }
});

test('detector + snowdrop unknown person: explicit Personne inconnue, no false name', async () => {
  const {server, url} = await fakeSnowdrop('unknown');
  const reports = [];
  try {
    const detector = detectorWith(url, reports);
    await triggerWarn(detector);
    const metadata = JSON.parse(reports[0].options.body.get('metadata'));
    assert.equal(metadata.title, 'Personne inconnue — Portail');
    assert.match(metadata.message, /Personne inconnue/);
    assert.doesNotMatch(metadata.message, /Reconnu : Alice/);
    assert.equal(metadata.data.snowdrop.known_status, 'unknown');
    assert.equal(metadata.data.snowdrop.unknown_persons, 1);
    assert.equal(metadata.data.snowdrop.known_candidates[0].name, 'Alice');
    const events = await detector.events.list();
    assert.equal(events[0].known_status, 'unknown');
    assert.equal(events[0].unknown_persons, 1);
  } finally { server.close(); }
});

test('snowdrop normalization: unknown status and candidates', () => {
  const result = normalizeSnowdropResult({
    description: 'Une personne.', known: [], known_status: 'uncertain',
    unknown_persons: 1,
    known_candidates: [{name: 'Alice', kind: 'personne', confidence: 0.8, uncertain: true}]
  });
  assert.equal(result.known_status, 'uncertain');
  assert.equal(result.unknown_persons, 1);
  assert.equal(result.known_candidates[0].uncertain, true);
});
