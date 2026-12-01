'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { MAX_TARGETS, runTargets, synthesize } = require('../src/fusion');

const noKeys = () => '';
const noUrls = () => '';

test('runTargets: respuestas correctas y errores aislados por modelo', async () => {
  const call = async ({ id, model }) => {
    if (id === 'bad') throw new Error('boom');
    return `hola desde ${id}/${model}`;
  };
  const results = await runTargets({
    targets: [
      { provider: 'good', model: 'm1' },
      { provider: 'bad', model: 'm2' },
    ],
    messages: [{ role: 'user', content: 'hi' }],
    call,
    resolveKey: noKeys,
    resolveBaseUrl: noUrls,
  });
  assert.equal(results[0].ok, true);
  assert.equal(results[0].text, 'hola desde good/m1');
  assert.equal(results[1].ok, false);
  assert.equal(results[1].error, 'boom');
});

test('runTargets pasa la clave y la URL resueltas por proveedor', async () => {
  const seen = [];
  await runTargets({
    targets: [{ provider: 'groq', model: 'm' }],
    messages: [{ role: 'user', content: 'x' }],
    call: async (args) => {
      seen.push(args);
      return 'ok';
    },
    resolveKey: (id) => `key-${id}`,
    resolveBaseUrl: (id) => `url-${id}`,
  });
  assert.equal(seen[0].apiKey, 'key-groq');
  assert.equal(seen[0].baseUrl, 'url-groq');
});

test('runTargets nunca ejecuta más de MAX_TARGETS modelos', async () => {
  let calls = 0;
  const targets = Array.from({ length: MAX_TARGETS + 3 }, (_, i) => ({ provider: `p${i}`, model: 'm' }));
  await runTargets({
    targets,
    messages: [{ role: 'user', content: 'x' }],
    call: async () => {
      calls += 1;
      return 'ok';
    },
    resolveKey: noKeys,
    resolveBaseUrl: noUrls,
  });
  assert.equal(calls, MAX_TARGETS);
});

test('synthesize envía las respuestas válidas al sintetizador y devuelve su texto', async () => {
  let prompt;
  const results = [
    { provider: 'a', model: 'ma', ok: true, text: 'respuesta A' },
    { provider: 'b', model: 'mb', ok: false, error: 'caído' },
    { provider: 'c', model: 'mc', ok: true, text: 'respuesta C' },
  ];
  const fused = await synthesize({
    messages: [{ role: 'user', content: '¿Qué es 2+2?' }],
    results,
    synthesizer: { provider: 'anthropic', model: 'claude' },
    call: async ({ messages }) => {
      prompt = messages;
      return 'cuatro';
    },
    resolveKey: noKeys,
    resolveBaseUrl: noUrls,
  });
  assert.equal(fused.ok, true);
  assert.equal(fused.text, 'cuatro');
  assert.equal(prompt[0].role, 'system');
  const userText = prompt[1].content;
  assert.match(userText, /¿Qué es 2\+2\?/);
  assert.match(userText, /respuesta A/);
  assert.match(userText, /respuesta C/);
  assert.equal(userText.includes('caído'), false, 'los errores no se envían al sintetizador');
});

test('synthesize sin respuestas válidas no llama al modelo', async () => {
  let called = false;
  const fused = await synthesize({
    messages: [{ role: 'user', content: 'x' }],
    results: [{ provider: 'a', model: 'm', ok: false, error: 'e' }],
    synthesizer: { provider: 'b', model: 'n' },
    call: async () => {
      called = true;
      return 'nunca';
    },
    resolveKey: noKeys,
    resolveBaseUrl: noUrls,
  });
  assert.equal(called, false);
  assert.equal(fused.ok, false);
});
