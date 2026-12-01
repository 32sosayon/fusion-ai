'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createLocalModels, recommendedModels, validateModel } = require('../src/local-models');

test('recomienda tres modelos según la memoria disponible', () => {
  assert.equal(recommendedModels(4 * 1024 ** 3).length, 3);
  assert.notDeepEqual(recommendedModels(4 * 1024 ** 3), recommendedModels(32 * 1024 ** 3));
});

test('rechaza nombres de modelo que no sean identificadores de Ollama', () => {
  assert.throws(() => validateModel('http://otro-servidor'), /inválido/);
  assert.throws(() => validateModel('../secret'), /inválido/);
});

test('inicia una sola descarga por modelo y registra su finalización', async () => {
  let pulls = 0;
  const manager = createLocalModels(async (url, options) => {
    if (url.endsWith('/api/tags')) return { ok: true, json: async () => ({ models: [] }) };
    pulls += 1;
    assert.equal(JSON.parse(options.body).model, 'qwen3:4b');
    return { ok: true, body: [Buffer.from('{"status":"success"}\n')] };
  });
  manager.pull('qwen3:4b');
  manager.pull('qwen3:4b');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(pulls, 1);
  assert.equal((await manager.status()).jobs[0].state, 'installed');
});
