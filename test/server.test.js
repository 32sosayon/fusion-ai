'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { start, createServer } = require('../src/server');
const { parseArgs } = require('../bin/fusion-ai');

const SILENT = { error() {}, log() {} };

function makeDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-ai-test-'));
}

function request(port, { method = 'GET', path: reqPath = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers: {
          ...(payload !== undefined ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          data += c;
        });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: data }));
      },
    );
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

const json = (r) => JSON.parse(r.text);

async function startLocal(extra = {}) {
  const dataDir = makeDataDir();
  const server = await start({
    host: '127.0.0.1',
    port: 0,
    dataDir,
    env: {},
    logger: SILENT,
    callProvider: async ({ id, model }) => `mock:${id}:${model}`,
    ...extra,
  });
  return { server, port: server.address().port, dataDir };
}

test('sirve la interfaz y bloquea rutas fuera de public/', async (t) => {
  const { server, port } = await startLocal();
  t.after(() => server.close());

  const index = await request(port, { path: '/' });
  assert.equal(index.status, 200);
  assert.match(index.headers['content-type'], /text\/html/);
  assert.match(index.headers['content-security-policy'], /script-src 'self'/);

  const traversal = await request(port, { path: '/..%2F..%2Fpackage.json' });
  assert.notEqual(traversal.status, 200);
  const encoded = await request(port, { path: '/%E0%A4%A' });
  assert.equal(encoded.status, 400);
  assert.equal((await request(port, { path: '/no-existe.js' })).status, 404);
});

test('lista proveedores sin revelar claves', async (t) => {
  const { server, port } = await startLocal();
  t.after(() => server.close());
  const res = await request(port, { path: '/api/providers' });
  assert.equal(res.status, 200);
  const { providers } = json(res);
  assert.ok(providers.some((p) => p.id === 'ollama' && p.free && p.local));
  assert.ok(providers.every((p) => !('key' in p)));
});

test('PUT /api/config guarda la clave pero nunca la devuelve', async (t) => {
  const { server, port, dataDir } = await startLocal();
  t.after(() => server.close());
  const secret = 'gsk_test_clave_1234567890';
  const put = await request(port, { method: 'PUT', path: '/api/config', body: { keys: { groq: secret } } });
  assert.equal(put.status, 200);
  assert.equal(put.text.includes(secret), false);
  assert.equal(json(put).keys.groq.configured, true);

  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
  assert.equal(saved.keys.groq, secret);

  const get = await request(port, { path: '/api/config' });
  assert.equal(get.text.includes(secret), false);

  const cleared = await request(port, { method: 'PUT', path: '/api/config', body: { keys: { groq: null } } });
  assert.equal(json(cleared).keys.groq.configured, false);
});

test('PUT /api/config rechaza claves y URLs no válidas', async (t) => {
  const { server, port } = await startLocal();
  t.after(() => server.close());
  const badKey = await request(port, { method: 'PUT', path: '/api/config', body: { keys: { groq: 'con espacios y saltos\n' } } });
  assert.equal(badKey.status, 400);
  const badProvider = await request(port, { method: 'PUT', path: '/api/config', body: { keys: { ollama: 'abcdefgh' } } });
  assert.equal(badProvider.status, 400);
  const badUrl = await request(port, { method: 'PUT', path: '/api/config', body: { baseUrls: { ollama: 'file:///x' } } });
  assert.equal(badUrl.status, 400);
  // JSON crudo: así "__proto__" llega como propiedad propia (un literal JS lo convertiría en prototipo).
  const proto = await request(port, { method: 'PUT', path: '/api/config', body: '{"keys":{"__proto__":"abcdefgh"}}' });
  assert.equal(proto.status, 400);
});

test('POST /api/chat en modo comparar devuelve una respuesta por modelo', async (t) => {
  const { server, port } = await startLocal();
  t.after(() => server.close());
  const res = await request(port, {
    method: 'POST',
    path: '/api/chat',
    body: {
      mode: 'compare',
      messages: [{ role: 'user', content: 'hola' }],
      targets: [
        { provider: 'ollama', model: 'llama3.2:1b' },
        { provider: 'groq' },
      ],
    },
  });
  assert.equal(res.status, 200);
  const data = json(res);
  assert.equal(data.mode, 'compare');
  assert.equal(data.results.length, 2);
  assert.equal(data.results[0].text, 'mock:ollama:llama3.2:1b');
  assert.equal(data.results[1].model, 'llama-3.3-70b-versatile', 'usa el modelo por defecto si no se indica');
  assert.equal(data.fused, null);
});

test('POST /api/chat en modo fusionar añade la respuesta fusionada', async (t) => {
  const { server, port } = await startLocal({
    callProvider: async ({ id, messages }) => {
      if (id === 'anthropic') return 'FUSION FINAL';
      return `resp de ${id}`;
    },
  });
  t.after(() => server.close());
  const res = await request(port, {
    method: 'POST',
    path: '/api/chat',
    body: {
      mode: 'fuse',
      messages: [{ role: 'user', content: '¿capital de Francia?' }],
      targets: [{ provider: 'ollama', model: 'm' }],
      synthesizer: { provider: 'anthropic', model: 'claude-haiku-5-5' },
    },
  });
  const data = json(res);
  assert.equal(data.fused.ok, true);
  assert.equal(data.fused.text, 'FUSION FINAL');
  assert.equal(data.results[0].text, 'resp de ollama');
});

test('POST /api/chat valida la entrada', async (t) => {
  const { server, port } = await startLocal();
  t.after(() => server.close());
  const cases = [
    { messages: [], targets: [{ provider: 'ollama' }] },
    { messages: [{ role: 'user', content: 'x' }], targets: [] },
    { messages: [{ role: 'user', content: 'x' }], targets: [{ provider: 'nope' }] },
    {
      messages: [{ role: 'user', content: 'x' }],
      targets: Array.from({ length: 6 }, () => ({ provider: 'ollama' })),
    },
  ];
  for (const body of cases) {
    const res = await request(port, { method: 'POST', path: '/api/chat', body });
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
  }
  const notJson = await request(port, { method: 'POST', path: '/api/chat', headers: { 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(notJson.status, 415);
  const broken = await request(port, { method: 'POST', path: '/api/chat', body: '{roto' });
  assert.equal(broken.status, 400);
});

test('cabecera Host ajena se rechaza cuando escucha en local (anti DNS rebinding)', async (t) => {
  const { server, port } = await startLocal();
  t.after(() => server.close());
  const res = await request(port, { path: '/api/health', headers: { host: 'evil.example' } });
  assert.equal(res.status, 403);
  const ok = await request(port, { path: '/api/health' });
  assert.equal(ok.status, 200);
});

test('con token, las rutas /api exigen Bearer correcto', async (t) => {
  const { server, port } = await startLocal({ token: 'token-de-prueba-123' });
  t.after(() => server.close());
  assert.equal((await request(port, { path: '/api/providers' })).status, 401);
  assert.equal((await request(port, { path: '/api/providers', headers: { authorization: 'Bearer nope' } })).status, 401);
  const ok = await request(port, { path: '/api/providers', headers: { authorization: 'Bearer token-de-prueba-123' } });
  assert.equal(ok.status, 200);
  assert.equal((await request(port, { path: '/' })).status, 200, 'la interfaz se sirve para mostrar el login');
});

test('escuchar en la red sin token se niega', () => {
  assert.throws(() => createServer({ host: '0.0.0.0', dataDir: makeDataDir(), logger: SILENT }), /token/);
});

test('CLI: parseArgs interpreta opciones y valida el puerto', () => {
  const opts = parseArgs(['--port', '9000', '--lan', '--token', 'abc']);
  assert.equal(opts.port, 9000);
  assert.equal(opts.host, '0.0.0.0');
  assert.equal(opts.token, 'abc');
  assert.throws(() => parseArgs(['--port', '70000']), /Puerto/);
  assert.throws(() => parseArgs(['--desconocida']), /desconocida/);
  assert.throws(() => parseArgs(['--port']), /Falta el valor/);
});
