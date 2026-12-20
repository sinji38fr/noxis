import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// La config est lue à l'import depuis process.env : on la relit dans un
// processus fils pour chaque combinaison de variables.
function readConfig(vars) {
  const env = {...process.env};
  for (const name of ['MOTION_ENABLED', 'MOTION_OBJECTS_ENABLED', 'MOTION_ANNOTATE',
    'MOTION_OBJECT_FILTER', 'MONITOR_REPORT_URL']) delete env[name];
  Object.assign(env, vars);
  const script = `import('./config.mjs').then(({config}) => console.log(JSON.stringify({
    motionEnabled: config.motionEnabled,
    motionObjectsEnabled: config.motionObjectsEnabled,
    motionAnnotate: config.motionAnnotate,
    motionObjectFilter: config.motionObjectFilter,
    monitorReportUrl: config.monitorReportUrl
  })));`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script],
    {cwd: root, env, encoding: 'utf8'});
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim());
}

test('config: détection, objets et filtrage strict activés par défaut quand les variables sont absentes', () => {
  const config = readConfig({});
  assert.equal(config.motionEnabled, true);
  assert.equal(config.motionObjectsEnabled, true);
  assert.equal(config.motionAnnotate, true);
  assert.equal(config.motionObjectFilter, true);
  assert.equal(config.monitorReportUrl, 'http://monitoring:8080/monitoring/api/v1/report');
});

test('config: MOTION_ENABLED=false explicite désactive complètement la détection', () => {
  const config = readConfig({MOTION_ENABLED: 'false'});
  assert.equal(config.motionEnabled, false);
});

test('config: MOTION_OBJECTS_ENABLED=false explicite désactive la V2 en gardant la V1', () => {
  const config = readConfig({MOTION_OBJECTS_ENABLED: 'false'});
  assert.equal(config.motionObjectsEnabled, false);
  assert.equal(config.motionEnabled, true);
});

test('config: true explicite reste activé pour les deux variables', () => {
  const config = readConfig({MOTION_ENABLED: 'true', MOTION_OBJECTS_ENABLED: 'true'});
  assert.equal(config.motionEnabled, true);
  assert.equal(config.motionObjectsEnabled, true);
});

test('config: MOTION_OBJECT_FILTER=false explicite désactive le filtrage strict', () => {
  assert.equal(readConfig({MOTION_OBJECT_FILTER: 'false'}).motionObjectFilter, false);
  assert.equal(readConfig({MOTION_OBJECT_FILTER: 'true'}).motionObjectFilter, true);
});
