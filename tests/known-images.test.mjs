import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {EventStore} from '../events.mjs';
import {SnowdropClient, validReferenceFilename} from '../snowdrop.mjs';
import {config} from '../config.mjs';
import {createApp, exportsManager} from '../web.mjs';

const jpeg = Buffer.from([255, 216, 255, 217]);
const silent = {log() {}, warn() {}};

test('reference filename: accept image names, reject traversal', () => {
  assert.equal(validReferenceFilename('ref-2026-12-20.jpg'), true);
  assert.equal(validReferenceFilename('mauvaise photo é.jpg'), true);
  assert.equal(validReferenceFilename('photo.PNG'), true);
  assert.equal(validReferenceFilename('../secret.jpg'), false);
  assert.equal(validReferenceFilename('..\\secret.jpg'), false);
  assert.equal(validReferenceFilename('a/b.jpg'), false);
  assert.equal(validReferenceFilename('..jpg'), false);
  assert.equal(validReferenceFilename('.hidden.jpg'), false);
  assert.equal(validReferenceFilename('entity.json'), false);
  assert.equal(validReferenceFilename('sans-extension'), false);
  assert.equal(validReferenceFilename(''), false);
});

// Faux Snowdrop au contrat images de référence :
// GET/DELETE {url}/known/<slug>/images[/<fichier>], état en mémoire.
function fakeSnowdrop() {
  const state = {
    alice: ['ref-1.jpg', 'mauvaise photo.jpg'],
    olivier: ['ref-1.png']
  };
  const names = {alice: 'Alice', olivier: 'Olivier'};
  const seen = {requests: []};
  const known = () => Object.keys(state).map(slug => ({
    slug, name: names[slug], kind: 'personne',
    references: state[slug].length, ready: true
  }));
  const server = http.createServer((req, res) => {
    seen.requests.push(`${req.method} ${req.url}`);
    const parts = req.url.split('/').filter(Boolean).map(decodeURIComponent);
    // ['snowdrop', 'known', slug, 'images', fichier?]
    const slug = parts[2];
    const file = parts[4];
    const json = (status, payload) => {
      res.writeHead(status, {'Content-Type': 'application/json'});
      res.end(JSON.stringify(payload));
    };
    if (slug === 'boom') return json(500, {error: 'panne simulée'});
    if (!state[slug]) return json(404, {error: 'entité introuvable'});
    if (req.method === 'GET' && !file) {
      return json(200, {slug, images: state[slug].map(name => ({
        file: name, size: jpeg.length, modified_at: '2026-12-20T19:00:00Z'
      }))});
    }
    if (!state[slug].includes(file)) return json(404, {error: 'image introuvable'});
    if (req.method === 'GET') {
      // Le .png est servi sans type image : le client doit retomber sur
      // l'extension plutôt que relayer un type arbitraire.
      res.writeHead(200, {'Content-Type':
        file.endsWith('.png') ? 'application/octet-stream' : 'image/jpeg'});
      return res.end(jpeg);
    }
    if (req.method === 'DELETE') {
      state[slug] = state[slug].filter(name => name !== file);
      return json(200, {ok: true, deleted: file, slug, known: known()});
    }
    return json(405, {error: 'méthode refusée'});
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () =>
      resolve({server, seen, state,
        url: `http://127.0.0.1:${server.address().port}/snowdrop`}));
  });
}

test('snowdrop client: list, fetch and delete reference images', async () => {
  const {server, seen, state, url} = await fakeSnowdrop();
  try {
    const client = new SnowdropClient({url, timeoutMs: 2000, logger: silent});
    const listed = await client.listReferenceImages('alice');
    assert.equal(listed.slug, 'alice');
    assert.deepEqual(listed.images.map(i => i.file),
      ['ref-1.jpg', 'mauvaise photo.jpg']);
    assert.equal(listed.images[0].size, jpeg.length);
    assert.equal(listed.images[0].modified_at, '2026-12-20T19:00:00Z');

    const image = await client.referenceImage('alice', 'mauvaise photo.jpg');
    assert.ok(image.bytes.equals(jpeg));
    assert.equal(image.contentType, 'image/jpeg');
    assert.ok(seen.requests.includes(
      'GET /snowdrop/known/alice/images/mauvaise%20photo.jpg'));
    const png = await client.referenceImage('olivier', 'ref-1.png');
    assert.equal(png.contentType, 'image/png');

    const deleted = await client.deleteReferenceImage('alice', 'mauvaise photo.jpg');
    assert.equal(deleted.ok, true);
    assert.equal(deleted.deleted, 'mauvaise photo.jpg');
    assert.equal(deleted.slug, 'alice');
    assert.equal(deleted.known.find(e => e.slug === 'alice').references, 1);
    assert.deepEqual(state.alice, ['ref-1.jpg']);
    assert.ok(seen.requests.some(r => r.startsWith('DELETE /snowdrop/known/alice/images/')));
  } finally { server.close(); }
});

test('snowdrop client: reference image errors and traversal rejected locally', async () => {
  const {server, seen, url} = await fakeSnowdrop();
  try {
    const client = new SnowdropClient({url, timeoutMs: 2000, logger: silent});
    await assert.rejects(() => client.listReferenceImages('inconnue'),
      error => error.status === 404 && /entité introuvable/.test(error.message));
    await assert.rejects(() => client.referenceImage('alice', 'absente.jpg'),
      error => error.status === 404);
    await assert.rejects(() => client.deleteReferenceImage('boom', 'ref-1.jpg'),
      error => error.status === 500 && /panne simulée/.test(error.message));
    const before = seen.requests.length;
    await assert.rejects(() => client.listReferenceImages('../alice'), /invalide/);
    await assert.rejects(() => client.referenceImage('alice', '../secret.jpg'), /invalide/);
    await assert.rejects(() => client.deleteReferenceImage('alice', 'a/b.jpg'), /invalide/);
    await assert.rejects(() => client.deleteReferenceImage('alice', 'entity.json'), /invalide/);
    assert.equal(seen.requests.length, before); // rien n'est parti chez Snowdrop
    const off = new SnowdropClient({url: 'off', logger: silent});
    await assert.rejects(() => off.listReferenceImages('alice'), /non configurée/);
    await assert.rejects(() => off.referenceImage('alice', 'ref-1.jpg'), /non configurée/);
    await assert.rejects(() => off.deleteReferenceImage('alice', 'ref-1.jpg'), /non configurée/);
  } finally { server.close(); }
});

async function webApp(snowdropUrl) {
  const previousToken = config.apiToken;
  config.apiToken = 'synthetic-token';
  const motionDetector = {
    status: () => ({enabled: true}),
    events: new EventStore({dataDir: '', logger: silent}),
    snowdrop: new SnowdropClient({url: snowdropUrl, timeoutMs: 2000, logger: silent})
  };
  const app = createApp({clientProvider: async () => ({records: new Map()}), motionDetector});
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  return {
    base: `http://127.0.0.1:${app.address().port}`,
    headers: {Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json'},
    async close() {
      config.apiToken = previousToken;
      await new Promise(r => app.close(r));
    }
  };
}

test('web: known reference images list, thumbnail, delete, traversal refused', async () => {
  const {server: snowServer, seen, state, url} = await fakeSnowdrop();
  const {base, headers, close} = await webApp(url);
  try {
    // Même authentification que l'enrôlement.
    assert.equal((await fetch(base + '/api/motion/known/alice/images')).status, 401);
    assert.equal((await fetch(base + '/api/motion/known/alice/images/ref-1.jpg')).status, 401);

    const listed = await (await fetch(base + '/api/motion/known/alice/images', {headers})).json();
    assert.equal(listed.slug, 'alice');
    assert.deepEqual(listed.images.map(i => i.file),
      ['ref-1.jpg', 'mauvaise photo.jpg']);

    const thumb = await fetch(
      base + '/api/motion/known/alice/images/' + encodeURIComponent('mauvaise photo.jpg'),
      {headers});
    assert.equal(thumb.status, 200);
    assert.equal(thumb.headers.get('content-type'), 'image/jpeg');
    assert.ok(Buffer.from(await thumb.arrayBuffer()).equals(jpeg));

    const deleted = await fetch(
      base + '/api/motion/known/alice/images/' + encodeURIComponent('mauvaise photo.jpg') + '/delete',
      {method: 'POST', headers, body: '{}'});
    assert.equal(deleted.status, 200);
    const payload = await deleted.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.deleted, 'mauvaise photo.jpg');
    assert.equal(payload.known.find(e => e.slug === 'alice').references, 1);
    assert.deepEqual(state.alice, ['ref-1.jpg']);
    const after = await (await fetch(base + '/api/motion/known/alice/images', {headers})).json();
    assert.deepEqual(after.images.map(i => i.file), ['ref-1.jpg']);

    // Entité ou image absente : 404 propre, erreur Snowdrop : 502.
    assert.equal((await fetch(base + '/api/motion/known/inconnue/images', {headers})).status, 404);
    assert.equal((await fetch(base + '/api/motion/known/alice/images/absente.jpg', {headers})).status, 404);
    const boom = await fetch(base + '/api/motion/known/boom/images', {headers});
    assert.equal(boom.status, 502);
    assert.match((await boom.json()).error, /panne simulée/);

    // Traversées encodées : rejetées côté noxis, jamais transmises.
    const before = seen.requests.length;
    for (const route of [
      '/api/motion/known/..%2Falice/images',
      '/api/motion/known/alice/images/..%2F..%2Fsecret.jpg',
      '/api/motion/known/alice/images/%2e%2e%2fsecret.jpg',
      '/api/motion/known/alice/images/entity.json'
    ]) {
      assert.equal((await fetch(base + route, {headers})).status, 400, route);
    }
    const traversalDelete = await fetch(
      base + '/api/motion/known/alice/images/..%2Fsecret.jpg/delete',
      {method: 'POST', headers, body: '{}'});
    assert.equal(traversalDelete.status, 400);
    assert.equal(seen.requests.length, before);
    assert.deepEqual(state.alice, ['ref-1.jpg']); // rien de supprimé
  } finally {
    await close();
    snowServer.close();
  }
});

test('web: snowdrop off explains itself on reference image routes', async () => {
  const {base, headers, close} = await webApp('off');
  try {
    for (const [route, options] of [
      ['/api/motion/known/alice/images', {}],
      ['/api/motion/known/alice/images/ref-1.jpg', {}],
      ['/api/motion/known/alice/images/ref-1.jpg/delete',
        {method: 'POST', body: '{}'}]
    ]) {
      const response = await fetch(base + route, {headers, ...options});
      assert.equal(response.status, 503, route);
      assert.match((await response.json()).error, /SNOWDROP_URL/);
    }
  } finally { await close(); }
});

test.after(() => exportsManager.close());
