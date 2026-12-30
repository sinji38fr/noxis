import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {MediaMtxClient, MEDIAMTX_PINNED_VERSION} from '../mediamtx.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('version MediaMTX épinglée 1.22.1 partout où elle est déclarée', () => {
  assert.equal(MEDIAMTX_PINNED_VERSION, '1.22.1');
  const declared = [];
  for (const file of ['compose.yaml', '.env.example', 'README.md',
    'README.en.md', 'API.md', 'config.mjs', 'mediamtx.mjs']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const match of text.matchAll(/mediamtx[:\s]+(\d+\.\d+\.\d+)/gi)) {
      declared.push([file, match[1]]);
    }
    assert.doesNotMatch(text, /mediamtx[:\s]+1\.21\./i,
      `${file} ne doit plus épingler une ancienne version`);
  }
  assert.ok(declared.length >= 4, 'déclarations trouvées');
  for (const [file, version] of declared) {
    assert.equal(version, '1.22.1', `${file} épingle ${version}`);
  }
});

test('statuts lecteurs et enregistrement par caméra', async () => {
  const urls = [];
  const client = new MediaMtxClient({
    apiUrl: 'http://mediamtx:9997',
    pathTemplate: 'camera-{channel}',
    fetchImpl: async url => {
      urls.push(url);
      return {ok: true, json: async () => ({pageCount: 1, items: [
        {name: 'camera-1', readerCount: 2, recording: true},
        {name: 'camera-2', readerCount: 0, recording: false},
      ]})};
    },
  });
  const status = await client.status([1, 2, 3]);
  assert.equal(status.configured, true);
  assert.equal(status.version, '1.22.1');
  assert.match(urls[0], /\/v3\/paths\/list\?/);
  assert.deepEqual(status.channels[0], {channel: 1, path: 'camera-1',
    state: 'ok', readerCount: 2, recording: true});
  assert.deepEqual(status.channels[1], {channel: 2, path: 'camera-2',
    state: 'ok', readerCount: 0, recording: false});
  // Chemin absent : inconnu explicite, pas de zéro deviné.
  assert.equal(status.channels[2].state, 'unknown');
  assert.equal(status.channels[2].reason, 'path_not_found');
  assert.equal(status.channels[2].readerCount, null);
  assert.equal(status.channels[2].recording, null);
});

test('MediaMTX injoignable ou non configuré : inconnu explicite', async () => {
  const down = new MediaMtxClient({
    apiUrl: 'http://mediamtx:9997',
    fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
  });
  const status = await down.status([1]);
  assert.equal(status.channels[0].state, 'unknown');
  assert.equal(status.channels[0].reason, 'unreachable');
  assert.equal(status.channels[0].readerCount, null);
  assert.equal(status.channels[0].recording, null);

  const off = new MediaMtxClient({apiUrl: '',
    fetchImpl: async () => { throw new Error('ne doit pas être appelé'); }});
  const offStatus = await off.status([1, 2]);
  assert.equal(offStatus.configured, false);
  assert.ok(offStatus.channels.every(c =>
    c.state === 'unknown' && c.reason === 'not_configured'));
});
