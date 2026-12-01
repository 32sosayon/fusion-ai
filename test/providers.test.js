'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  callProvider,
  normalizeMessages,
  checkUrl,
  keyFor,
  baseUrlFor,
  providerList,
  ValidationError,
  ProviderError,
} = require('../src/providers');

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

test('OpenAI-compatible: envía Bearer, modelo y lee choices', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init, body: JSON.parse(init.body) };
    return jsonResponse(200, { choices: [{ message: { content: '  hola  ' } }] });
  };
  const text = await callProvider({
    id: 'groq',
    model: 'mi-modelo',
    messages: [{ role: 'user', content: 'hi' }],
    apiKey: 'k-123456',
    fetchImpl,
  });
  assert.equal(text, 'hola');
  assert.equal(seen.url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(seen.init.headers.authorization, 'Bearer k-123456');
  assert.equal(seen.body.model, 'mi-modelo');
  assert.deepEqual(seen.body.messages, [{ role: 'user', content: 'hi' }]);
});

test('Ollama no envía cabecera Authorization y usa URL local por defecto', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, headers: init.headers };
    return jsonResponse(200, { choices: [{ message: { content: 'ok' } }] });
  };
  await callProvider({ id: 'ollama', model: 'llama3.2:1b', messages: [{ role: 'user', content: 'x' }], fetchImpl });
  assert.equal(seen.url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(seen.headers.authorization, undefined);
});

test('Anthropic: separa el system, fusiona roles consecutivos y lee bloques de texto', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, headers: init.headers, body: JSON.parse(init.body) };
    return jsonResponse(200, { content: [{ type: 'text', text: 'Respuesta' }, { type: 'tool_use' }, { type: 'text', text: '!' }] });
  };
  const text = await callProvider({
    id: 'anthropic',
    model: 'claude-haiku-5-5',
    apiKey: 'sk-ant-test-1234',
    fetchImpl,
    messages: [
      { role: 'system', content: 'Sé breve' },
      { role: 'user', content: 'uno' },
      { role: 'user', content: 'dos' },
      { role: 'assistant', content: 'tres' },
    ],
  });
  assert.equal(text, 'Respuesta!');
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen.headers['x-api-key'], 'sk-ant-test-1234');
  assert.equal(seen.headers['anthropic-version'], '2023-06-01');
  assert.equal(seen.body.system, 'Sé breve');
  assert.deepEqual(seen.body.messages, [
    { role: 'user', content: 'uno\n\ndos' },
    { role: 'assistant', content: 'tres' },
  ]);
});

test('Anthropic: si la conversación empieza en asistente, antepone un turno de usuario', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = JSON.parse(init.body);
    return jsonResponse(200, { content: [{ type: 'text', text: 'ok' }] });
  };
  await callProvider({
    id: 'anthropic',
    model: 'm',
    apiKey: 'sk-ant-xxxx',
    fetchImpl,
    messages: [{ role: 'assistant', content: 'previo' }, { role: 'user', content: 'nuevo' }],
  });
  assert.equal(seen.messages[0].role, 'user');
  assert.equal(seen.messages.at(-1).content, 'nuevo');
});

test('los errores HTTP no revelan la clave', async () => {
  const secret = 'gsk_SUPERSECRETO_987654';
  const fetchImpl = async () => jsonResponse(401, { error: { message: `Invalid key ${secret}` } });
  await assert.rejects(
    callProvider({ id: 'groq', model: 'm', apiKey: secret, fetchImpl, messages: [{ role: 'user', content: 'x' }] }),
    (err) => {
      assert.ok(err instanceof ProviderError);
      assert.match(err.message, /HTTP 401/);
      assert.equal(err.message.includes(secret), false);
      return true;
    },
  );
});

test('falta la clave en un proveedor que la necesita', async () => {
  await assert.rejects(
    callProvider({ id: 'openai', model: 'm', messages: [{ role: 'user', content: 'x' }] }),
    /Falta la clave de ChatGPT/,
  );
});

test('respuesta sin texto se reporta como error', async () => {
  const fetchImpl = async () => jsonResponse(200, { choices: [{ message: { content: null } }] });
  await assert.rejects(
    callProvider({ id: 'ollama', model: 'm', messages: [{ role: 'user', content: 'x' }], fetchImpl }),
    /respuesta vacía/,
  );
});

test('red caída: mensaje legible', async () => {
  const fetchImpl = async () => {
    throw new TypeError('fetch failed');
  };
  await assert.rejects(
    callProvider({ id: 'ollama', model: 'm', messages: [{ role: 'user', content: 'x' }], fetchImpl }),
    (err) => err instanceof ProviderError && /no se pudo conectar/.test(err.message),
  );
});

test('tiempo de espera agotado se reporta como ProviderError', async () => {
  const fetchImpl = async () => {
    const e = new Error('timeout');
    e.name = 'TimeoutError';
    throw e;
  };
  await assert.rejects(
    callProvider({ id: 'ollama', model: 'm', messages: [{ role: 'user', content: 'x' }], fetchImpl }),
    /tiempo de espera agotado/,
  );
});

test('validaciones: rol, contenido y lista vacía', () => {
  assert.throws(() => normalizeMessages([]), ValidationError);
  assert.throws(() => normalizeMessages([{ role: 'root', content: 'x' }]), ValidationError);
  assert.throws(() => normalizeMessages([{ role: 'user', content: 5 }]), ValidationError);
  assert.throws(() => normalizeMessages([{ role: 'user', content: 'x'.repeat(30001) }]), ValidationError);
  assert.throws(() => normalizeMessages(Array.from({ length: 101 }, () => ({ role: 'user', content: 'x' }))), ValidationError);
  assert.deepEqual(normalizeMessages([{ role: 'user', content: 'ok', extra: 1 }]), [{ role: 'user', content: 'ok' }]);
});

test('checkUrl solo acepta http y https y quita barras finales', () => {
  assert.equal(checkUrl('https://ejemplo.com/v1/'), 'https://ejemplo.com/v1');
  assert.throws(() => checkUrl('file:///etc/passwd'), ValidationError);
  assert.throws(() => checkUrl('no es url'), ValidationError);
});

test('la clave guardada en la app tiene prioridad sobre la variable de entorno', () => {
  const env = { GROQ_API_KEY: 'from-env' };
  assert.equal(keyFor({ keys: { groq: 'from-app' } }, 'groq', env), 'from-app');
  assert.equal(keyFor({ keys: {} }, 'groq', env), 'from-env');
  assert.equal(keyFor({ keys: {} }, 'ollama', env), '');
  assert.equal(keyFor({ keys: {} }, '__proto__', env), '');
});

test('URL personalizada sobreescribe la de Ollama', () => {
  assert.equal(baseUrlFor({ baseUrls: { ollama: 'http://192.168.1.5:11434/v1' } }, 'ollama'), 'http://192.168.1.5:11434/v1');
  assert.equal(baseUrlFor({ baseUrls: {} }, 'ollama'), 'http://127.0.0.1:11434/v1');
});

test('providerList marca "lista" solo con clave (o URL en proveedores sin clave)', () => {
  const list = providerList({ keys: { groq: 'gsk_123456' }, baseUrls: {} }, {});
  const groq = list.find((p) => p.id === 'groq');
  const openai = list.find((p) => p.id === 'openai');
  const ollama = list.find((p) => p.id === 'ollama');
  const custom = list.find((p) => p.id === 'custom');
  assert.equal(groq.ready, true);
  assert.equal(openai.ready, false);
  assert.equal(ollama.ready, true);
  assert.equal(custom.ready, false);
  assert.equal(JSON.stringify(list).includes('gsk_123456'), false, 'la lista nunca debe incluir claves');
});
