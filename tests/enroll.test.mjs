import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp, rm, readdir} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {EventStore, MAX_EVENTS, hasObjectBox} from '../events.mjs';
import {SnowdropClient, slugifyEntityName, validEntitySlug} from '../snowdrop.mjs';
import {config} from '../config.mjs';
import {createApp, exportsManager} from '../web.mjs';

const jpeg = Buffer.from([255, 216, 255, 217]);
const silent = {log() {}, warn() {}};
const person = {class: 'person', label: 'personne', confidence: 0.9, box: {x: 10, y: 20, width: 80, height: 200}};

test('events: bounded retention, newest first, ignore and enrolled marking', async () => {
  const store = new EventStore({dataDir: '', maxEvents: 3, logger: silent});
  for (let i = 0; i < 5; i++) {
    await store.add({channel: 1, camera: `Cam ${i}`, object: person, jpeg});
  }
  const list = await store.list();
  assert.equal(list.length, 3);
  assert.equal(list[0].camera, 'Cam 4');
  assert.equal(list[0].image, undefined); // jamais l'image dans la liste
  assert.ok((await store.image(list[0].id)).equals(jpeg));
  const marked = await store.markEnrolled(list[0].id, {slug: 'olivier', name: 'Olivier', kind: 'personne'});
  assert.equal(marked.enrolled.slug, 'olivier');
  assert.equal(await store.ignore(list[1].id), true);
  assert.equal((await store.list()).length, 2);
  assert.equal(await store.ignore('0'.repeat(16)), false);
  assert.equal(await store.add({channel: 1, object: person, jpeg: null}), null);
  // Sans zone détectée : jamais d'événement enrôlable.
  assert.equal(await store.add({channel: 1, camera: 'Sans zone', jpeg}), null);
  assert.equal(await store.add({channel: 1, object: {class: 'person'}, jpeg}), null);
  assert.equal(hasObjectBox({object: person}), true);
  assert.equal(hasObjectBox({object: null}), false);
  assert.equal(MAX_EVENTS, 20);
});

test('events: persisted in dataDir and reloaded after restart', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'noxis-events-'));
  try {
    const store = new EventStore({dataDir: dir, logger: silent});
    const event = await store.add({
      channel: 2, camera: 'Portail', changedPct: 3.2,
      object: person,
      snowdrop: {known: [], description: 'Un homme.'}, jpeg
    });
    const reopened = new EventStore({dataDir: dir, logger: silent});
    const list = await reopened.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, event.id);
    assert.equal(list[0].description, 'Un homme.');
    assert.ok((await reopened.image(event.id)).equals(jpeg));
    await reopened.ignore(event.id);
    const files = await readdir(path.join(dir, 'motion-events'));
    assert.ok(!files.includes(`${event.id}.jpg`));
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('events: legacy event without detected area is dropped on load', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'noxis-events-legacy-'));
  try {
    const {mkdir, writeFile} = await import('node:fs/promises');
    await mkdir(path.join(dir, 'motion-events'), {recursive: true});
    const legacy = {id: 'a'.repeat(16), at: new Date().toISOString(), channel: 1,
      camera: 'Portail', object: null, known: [], enrolled: null};
    const kept = {...legacy, id: 'b'.repeat(16), object: person};
    await writeFile(path.join(dir, 'motion-events', 'index.json'),
      JSON.stringify([legacy, kept]));
    const store = new EventStore({dataDir: dir, logger: silent});
    const list = await store.list();
    assert.deepEqual(list.map(e => e.id), [kept.id]);
    assert.equal(await store.get(legacy.id), null); // pas enrôlable
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('entity slug: slugify French names, reject traversal', () => {
  assert.equal(slugifyEntityName('Voiture du voisin'), 'voiture-du-voisin');
  assert.equal(slugifyEntityName('Élise'), 'elise');
  assert.equal(slugifyEntityName('../../etc'), 'etc');
  assert.equal(slugifyEntityName('!!!'), '');
  assert.equal(validEntitySlug('olivier'), true);
  assert.equal(validEntitySlug('../olivier'), false);
  assert.equal(validEntitySlug('a/b'), false);
  assert.equal(validEntitySlug(''), false);
});

// Faux Snowdrop : /known en GET et POST, capture la dernière requête.
function fakeSnowdrop() {
  const seen = {posts: []};
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      res.writeHead(req.method === 'POST' ? 201 : 200, {'Content-Type': 'application/json'});
      if (req.method === 'GET') {
        res.end(JSON.stringify({known: [
          {slug: 'olivier', name: 'Olivier', kind: 'personne', references: 3, ready: true}
        ]}));
      } else {
        seen.posts.push({url: req.url, body});
        const slug = decodeURIComponent(req.url.split('/').pop());
        res.end(JSON.stringify({ok: true, added: 1, created: slug !== 'olivier',
          entity: {slug, name: slug, kind: 'personne', references: 4, ready: true}, known: []}));
      }
    });
  });
  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () =>
      resolve({server, seen, url: `http://127.0.0.1:${server.address().port}/snowdrop`}));
  });
}

test('snowdrop client: listKnown and enroll multipart', async () => {
  const {server, seen, url} = await fakeSnowdrop();
  try {
    const client = new SnowdropClient({url, timeoutMs: 2000, logger: silent});
    const entities = await client.listKnown();
    assert.deepEqual(entities, [{slug: 'olivier', name: 'Olivier', kind: 'personne', references: 3, ready: true}]);
    const entity = await client.enroll('voiture-du-voisin', jpeg, {name: 'Voiture du voisin', kind: 'véhicule'});
    assert.equal(entity.slug, 'voiture-du-voisin');
    assert.equal(seen.posts[0].url, '/snowdrop/known/voiture-du-voisin');
    assert.match(seen.posts[0].body, /name="image"/);
    assert.match(seen.posts[0].body, /name="kind"\r\n\r\nvéhicule/);
    await assert.rejects(() => client.enroll('../evil', jpeg), /invalide/);
    const off = new SnowdropClient({url: 'off', logger: silent});
    await assert.rejects(() => off.listKnown(), /non configurée/);
    await assert.rejects(() => off.enroll('olivier', jpeg), /non configurée/);
  } finally { server.close(); }
});

test('web: events list, image, enroll existing + new, ignore, duplicate refused', async () => {
  const {server: snowServer, seen, url} = await fakeSnowdrop();
  const previousToken = config.apiToken;
  config.apiToken = 'synthetic-token';
  const store = new EventStore({dataDir: '', logger: silent});
  const first = await store.add({channel: 1, camera: 'Portail', object: person, jpeg,
    snowdrop: {known: [{name: 'Olivier', kind: 'personne', confidence: 0.8}], description: 'Un homme.'}});
  const second = await store.add({channel: 1, camera: 'Portail', object: person, jpeg});
  const third = await store.add({channel: 2, camera: 'Jardin', object: person, jpeg});
  const motionDetector = {
    status: () => ({enabled: true}),
    events: store,
    snowdrop: new SnowdropClient({url, timeoutMs: 2000, logger: silent})
  };
  const app = createApp({clientProvider: async () => ({records: new Map()}), motionDetector});
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const headers = {Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json'};
  const post = (route, body) => fetch(base + route, {method: 'POST', headers, body: JSON.stringify(body)});
  try {
    // Sans authentification : refusé comme le reste de l'interface.
    assert.equal((await fetch(base + '/api/motion/events')).status, 401);
    const data = await (await fetch(base + '/api/motion/events', {headers})).json();
    assert.equal(data.snowdropEnabled, true);
    assert.equal(data.events.length, 3);
    assert.equal(data.entities[0].slug, 'olivier');
    const image = await fetch(`${base}/api/motion/events/${first.id}/image`, {headers});
    assert.equal(image.status, 200);
    assert.ok(Buffer.from(await image.arrayBuffer()).equals(jpeg));
    // Entité existante par slug.
    const enrolled = await post(`/api/motion/events/${first.id}/enroll`, {slug: 'olivier'});
    assert.equal(enrolled.status, 200);
    assert.equal((await enrolled.json()).event.enrolled.slug, 'olivier');
    // Doublon refusé.
    assert.equal((await post(`/api/motion/events/${first.id}/enroll`, {slug: 'olivier'})).status, 409);
    // Nouvelle entité : nom libre slugifié + type validé.
    const created = await post(`/api/motion/events/${second.id}/enroll`,
      {name: 'Voiture du voisin', kind: 'véhicule'});
    assert.equal(created.status, 200);
    assert.equal(seen.posts.at(-1).url, '/snowdrop/known/voiture-du-voisin');
    assert.equal((await post(`/api/motion/events/${third.id}/enroll`,
      {name: 'X', kind: 'inconnu'})).status, 400);
    assert.equal((await post(`/api/motion/events/${third.id}/enroll`,
      {slug: '../evil'})).status, 400);
    // Ignorer retire l'événement.
    assert.equal((await post(`/api/motion/events/${third.id}/ignore`, {})).status, 200);
    const after = await (await fetch(base + '/api/motion/events', {headers})).json();
    assert.equal(after.events.length, 2);
  } finally {
    config.apiToken = previousToken;
    await new Promise(r => app.close(r));
    snowServer.close();
  }
});

test('web: snowdrop off explains itself, enroll refused, events still listed', async () => {
  const previousToken = config.apiToken;
  config.apiToken = 'synthetic-token';
  const store = new EventStore({dataDir: '', logger: silent});
  const event = await store.add({channel: 1, camera: 'Portail', object: person, jpeg});
  const motionDetector = {
    status: () => ({enabled: true}),
    events: store,
    snowdrop: new SnowdropClient({url: 'off', logger: silent})
  };
  const app = createApp({clientProvider: async () => ({records: new Map()}), motionDetector});
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const headers = {Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json'};
  try {
    const data = await (await fetch(base + '/api/motion/events', {headers})).json();
    assert.equal(data.snowdropEnabled, false);
    assert.equal(data.events.length, 1);
    const refused = await fetch(`${base}/api/motion/events/${event.id}/enroll`,
      {method: 'POST', headers, body: JSON.stringify({slug: 'olivier'})});
    assert.equal(refused.status, 503);
    assert.equal((await store.list())[0].enrolled, null); // événement conservé
  } finally {
    config.apiToken = previousToken;
    await new Promise(r => app.close(r));
  }
});

test.after(() => exportsManager.close());

test('snowdrop client: enroll sends event box for cropping', async () => {
  const {server, seen, url} = await fakeSnowdrop();
  try {
    const client = new SnowdropClient({url, timeoutMs: 2000, logger: silent});
    await client.enroll('olivier', jpeg, {
      box: {x: 100, y: 10, width: 60, height: 80}, label: 'person'});
    assert.match(seen.posts[0].body, /name="box"\r\n\r\n\[100,10,160,90\]/);
    assert.match(seen.posts[0].body, /name="label"\r\n\r\nperson/);
  } finally { server.close(); }
});
