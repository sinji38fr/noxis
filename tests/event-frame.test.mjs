import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('events: red crop frame overlay when a box exists, note otherwise', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8');
  // Cadre créé uniquement si la boîte de l'objet détecté est présente.
  assert.match(app, /const box=event\.object\?\.box;/);
  assert.match(app, /frame\.className='event-crop-frame'/);
  // Positionnement relatif en pourcentage des dimensions naturelles :
  // aligné quelle que soit la taille d'affichage de la vignette.
  assert.match(app, /box\.x\/img\.naturalWidth\*100/);
  assert.match(app, /box\.width\/img\.naturalWidth\*100/);
  assert.match(app, /box\.y\/img\.naturalHeight\*100/);
  assert.match(app, /box\.height\/img\.naturalHeight\*100/);
  // Sans boîte : pas de cadre, mention explicite.
  assert.match(app, /event\.object\?\.box\?'eventCrop':'eventNoBox'/);
  assert.match(app, /non proposé à l’apprentissage/);
  assert.match(app, /o\.filter\?'motionFilterOn':'motionFilterOff'/);
  assert.match(css, /\.event-thumb-wrap\{position:relative/);
  assert.match(css, /\.event-crop-frame\{position:absolute;border:3px solid #ff2b2b/);
});
