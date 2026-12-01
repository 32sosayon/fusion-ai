'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MODEL_CATALOG,
  PACKS,
  validateModelName,
  ollamaRootFromBaseUrl,
  createPullManager,
} = require('../src/models');

test('el catálogo tiene al menos 3 modelos abiertos y cada pack tiene 3', () => {
  assert.ok(MODEL_CATALOG.length >= 3);
  for (const pack of Object.values(PACKS)) {
    assert.equal(pack.length, 3);
    for (const name of pack) {
      assert.ok(MODEL_CATALOG.some((m) => m.id === name), `${name} debe estar en el catálogo`);
    }
  }
});

test('validateModelName acepta nombres de Ollama y rechaza inyecciones', () => {
  assert.equal(validateModelName(' qwen2.5:3b '), 'qwen2.5:3b');
  assert.equal(validateModelName('mistral:7b'), 'mistral:7b');
  assert.equal(validateModelName('../../etc'), '');
  assert.equal(validateModelName('a b'), '');
  assert.equal(validateModelName(42), '');
});

test('ollamaRootFromBaseUrl quita /v1 y barras finales', () => {
  assert.equal(ollamaRootFromBaseUrl(), 'http://127.0.0.1:11434');
  assert.equal(ollamaRootFromBaseUrl('http://10.0.0.5:11434/v1/'), 'http://10.0.0.5:11434');
});

test('el gestor descarga en cola y reporta progreso con un Ollama simulado', async () => {
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    const lines = [
      { status: 'pulling manifest' },
      { status: 'downloading', total: 100, completed: 50 },
      { status: 'success' },
    ];
    const text = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
    const bytes = new TextEncoder().encode(text);
    let sent = false;
    return {
      ok: true,
      status: 200,
      body: {
        getReader() {
          return {
            async read() {
              if (sent) return { done: true, value: undefined };
              sent = true;
              return { done: false, value: bytes };
            },
          };
        },
      },
    };
  };
  const manager = createPullManager({ getBaseUrl: () => 'http://127.0.0.1:11434/v1', fetchImpl: fakeFetch });
  manager.enqueue(['qwen2.5:0.5b', 'llama3.2:1b']);

  for (let i = 0; i < 50; i += 1) {
    if (manager.snapshot().every((j) => j.status === 'done' || j.status === 'error')) break;
    await new Promise((r) => setImmediate(r));
  }
  const jobs = manager.snapshot();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'http://127.0.0.1:11434/api/pull');
  assert.equal(calls[0].body.name, 'qwen2.5:0.5b');
  assert.ok(jobs.every((j) => j.status === 'done'), JSON.stringify(jobs));
  assert.equal(jobs[0].percent, 100);
});

test('un nombre no válido no crea trabajos', () => {
  const manager = createPullManager({ fetchImpl: async () => { throw new Error('no debería llamarse'); } });
  assert.equal(manager.enqueue(['no válido con espacios']).length, 0);
  assert.equal(manager.snapshot().length, 0);
});
