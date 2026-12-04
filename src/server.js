'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  PROVIDERS,
  ValidationError,
  callProvider,
  normalizeMessages,
  checkUrl,
  keyFor,
  baseUrlFor,
  providerList,
} = require('./providers');
const { MAX_TARGETS, runTargets, synthesize } = require('./fusion');
const { DEFAULT_DATA_DIR, loadConfig, saveConfig } = require('./config');
const {
  MODEL_CATALOG,
  PACKS,
  validateModelName,
  detectPlatform,
  listOllamaModels,
  deleteOllamaModel,
  checkOllamaBinary,
  startOrInstallOllama,
  createPullManager,
} = require('./models');
const { version: VERSION } = require('../package.json');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 1024 * 1024;
const LOOPBACK_BINDS = new Set(['127.0.0.1', 'localhost', '::1']);
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "connect-src 'self'; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    if (!type.startsWith('application/json')) {
      reject(new HttpError(415, 'Se esperaba JSON (Content-Type: application/json)'));
      return;
    }
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (chunk) => {
      if (tooBig) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooBig = true;
        reject(new HttpError(413, 'Petición demasiado grande'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooBig) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'));
      } catch {
        reject(new HttpError(400, 'JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function parseTarget(t) {
  if (!t || typeof t !== 'object') throw new ValidationError('Modelo no válido');
  if (typeof t.provider !== 'string' || !Object.hasOwn(PROVIDERS, t.provider)) {
    throw new ValidationError('Proveedor desconocido');
  }
  const typed = typeof t.model === 'string' ? t.model.trim() : '';
  const model = typed || PROVIDERS[t.provider].defaultModel;
  if (!model) throw new ValidationError('Falta el modelo');
  if (t.provider === 'central' && model !== PROVIDERS.central.defaultModel) {
    throw new ValidationError('Central solo admite el modelo 32-sosayon.');
  }
  if (model.length > 200) throw new ValidationError('Nombre de modelo demasiado largo');
  return { provider: t.provider, model };
}

function parseTargets(list) {
  if (!Array.isArray(list) || list.length === 0) throw new ValidationError('Elige al menos un modelo');
  if (list.length > MAX_TARGETS) throw new ValidationError(`Máximo ${MAX_TARGETS} modelos a la vez`);
  return list.map(parseTarget);
}

function publicConfig(cfg, env) {
  const keys = {};
  for (const [id, spec] of Object.entries(PROVIDERS)) {
    if (!spec.needsKey) continue;
    const saved = Boolean(cfg.keys[id]);
    const fromEnv = !saved && Boolean(keyFor(cfg, id, env));
    keys[id] = { configured: saved || fromEnv, source: saved ? 'app' : fromEnv ? 'variable de entorno' : null };
  }
  return { keys, baseUrls: { ...cfg.baseUrls } };
}

function applyConfigUpdate(cfg, body) {
  if (!body || typeof body !== 'object') throw new ValidationError('Cuerpo inválido');
  const next = { keys: { ...cfg.keys }, baseUrls: { ...cfg.baseUrls } };

  for (const [id, value] of Object.entries(body.keys || {})) {
    if (!Object.hasOwn(PROVIDERS, id) || !PROVIDERS[id].needsKey) {
      throw new ValidationError(`Este proveedor no usa clave: ${id}`);
    }
    if (value === null || value === '') {
      delete next.keys[id];
    } else if (typeof value === 'string' && /^[\x21-\x7e]{4,500}$/.test(value.trim())) {
      next.keys[id] = value.trim();
    } else {
      throw new ValidationError(`Clave no válida para ${PROVIDERS[id].name}`);
    }
  }

  for (const [id, value] of Object.entries(body.baseUrls || {})) {
    if (!Object.hasOwn(PROVIDERS, id) || !PROVIDERS[id].overridable) {
      throw new ValidationError(`Este proveedor no admite URL propia: ${id}`);
    }
    if (value === null || value === '') {
      delete next.baseUrls[id];
    } else if (typeof value === 'string') {
      next.baseUrls[id] = checkUrl(value.trim());
    } else {
      throw new ValidationError('URL no válida');
    }
  }
  return next;
}

function createServer(options = {}) {
  const host = options.host ?? '127.0.0.1';
  const dataDir = options.dataDir ?? DEFAULT_DATA_DIR;
  const configFile = path.join(dataDir, 'config.json');
  const token = options.token || '';
  const call = options.callProvider ?? callProvider;
  const env = options.env ?? process.env;
  const logger = options.logger ?? console;
  const loopbackOnly = LOOPBACK_BINDS.has(host);
  const fetchImpl = options.fetchImpl ?? fetch;
  const pullManager = createPullManager({
    getBaseUrl: () => baseUrlFor(loadConfig(configFile), 'ollama'),
    fetchImpl,
  });

  if (!loopbackOnly && !token) {
    throw new Error('Para escuchar en la red hace falta un token (usa --lan o --token)');
  }

  function deps(cfg) {
    return {
      call,
      resolveKey: (id) => keyFor(cfg, id, env),
      resolveBaseUrl: (id) => baseUrlFor(cfg, id, env),
    };
  }

  function authorized(req) {
    if (!token) return true;
    const header = req.headers.authorization || '';
    const given = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
    const expected = Buffer.from(token);
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  }

  // Protección frente a DNS rebinding cuando el servidor solo escucha en local.
  function hostAllowed(req) {
    if (!loopbackOnly) return true;
    const raw = String(req.headers.host || '');
    const name = raw.startsWith('[') ? raw.slice(0, raw.indexOf(']') + 1) : raw.split(':')[0];
    return LOCAL_HOSTNAMES.has(name.toLowerCase());
  }

  async function chat(body) {
    if (!body || typeof body !== 'object') throw new ValidationError('Cuerpo inválido');
    const messages = normalizeMessages(body.messages);
    const targets = parseTargets(body.targets);
    const mode = body.mode === 'fuse' ? 'fuse' : 'compare';
    const centralSelected = targets.some((target) => target.provider === 'central');
    const synthesizer = mode === 'fuse' ? parseTarget(body.synthesizer) : null;
    if ((centralSelected && (targets.length !== 1 || mode !== 'compare')) || synthesizer?.provider === 'central') {
      throw new ValidationError('Selecciona únicamente 32 Sosayon Central en modo Comparar. No se llamó a ningún proveedor.');
    }
    const d = deps(loadConfig(configFile));
    const results = await runTargets({ targets, messages, ...d });
    if (mode === 'compare') return { mode, results, fused: null };
    const fused = await synthesize({ messages, results, synthesizer, ...d });
    return { mode, results, fused };
  }

  async function handleApi(req, res, pathname) {
    const route = `${req.method} ${pathname}`;
    if (route === 'GET /api/health') return sendJson(res, 200, { ok: true, version: VERSION });
    if (route === 'GET /api/providers') {
      return sendJson(res, 200, { providers: providerList(loadConfig(configFile), env) });
    }
    if (route === 'GET /api/config') {
      return sendJson(res, 200, publicConfig(loadConfig(configFile), env));
    }
    if (route === 'PUT /api/config') {
      const body = await readJson(req);
      const cfg = applyConfigUpdate(loadConfig(configFile), body);
      saveConfig(configFile, cfg);
      return sendJson(res, 200, publicConfig(cfg, env));
    }
    if (route === 'POST /api/chat') {
      return sendJson(res, 200, await chat(await readJson(req)));
    }
    if (route === 'GET /api/runtime') {
      const cfg = loadConfig(configFile);
      const [ollamaInstalled, ollama] = await Promise.all([
        checkOllamaBinary(),
        listOllamaModels({ baseUrl: baseUrlFor(cfg, 'ollama'), fetchImpl }),
      ]);
      return sendJson(res, 200, {
        platform: detectPlatform(),
        ollamaInstalled: Boolean(ollamaInstalled),
        ollama,
      });
    }
    if (route === 'POST /api/runtime/setup') {
      return sendJson(res, 200, await startOrInstallOllama());
    }
    if (route === 'GET /api/models') {
      const cfg = loadConfig(configFile);
      const ollama = await listOllamaModels({ baseUrl: baseUrlFor(cfg, 'ollama'), fetchImpl });
      return sendJson(res, 200, {
        catalog: MODEL_CATALOG,
        packs: PACKS,
        ollama,
        jobs: pullManager.snapshot(),
      });
    }
    if (route === 'GET /api/models/jobs') {
      return sendJson(res, 200, { jobs: pullManager.snapshot() });
    }
    if (route === 'POST /api/models/pull') {
      const body = await readJson(req);
      let names = [];
      if (body && typeof body.pack === 'string' && Object.hasOwn(PACKS, body.pack)) {
        names = PACKS[body.pack];
      } else if (body && Array.isArray(body.models)) {
        names = body.models;
      } else if (body && typeof body.model === 'string') {
        names = [body.model];
      }
      const valid = names.map(validateModelName).filter(Boolean);
      if (valid.length === 0) throw new ValidationError('Indica al menos un modelo válido para descargar');
      const jobs = pullManager.enqueue(valid);
      return sendJson(res, 202, { jobs });
    }
    if (route === 'DELETE /api/models') {
      const body = await readJson(req);
      const name = validateModelName(body?.name);
      if (!name) throw new ValidationError('Nombre de modelo no válido');
      const cfg = loadConfig(configFile);
      const result = await deleteOllamaModel({ name, baseUrl: baseUrlFor(cfg, 'ollama'), fetchImpl });
      return sendJson(res, 200, result);
    }
    return sendJson(res, 404, { error: 'Ruta no encontrada' });
  }

  async function serveStatic(req, res, pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return sendJson(res, 400, { error: 'Ruta inválida' });
    }
    if (rel === '/') rel = '/index.html';
    const file = path.resolve(PUBLIC_DIR, `.${rel}`);
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return sendJson(res, 403, { error: 'Prohibido' });
    let stat;
    try {
      stat = await fs.promises.stat(file);
    } catch {
      return sendJson(res, 404, { error: 'No encontrado' });
    }
    if (!stat.isFile()) return sendJson(res, 404, { error: 'No encontrado' });
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'content-length': stat.size,
      'cache-control': 'no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
    return undefined;
  }

  async function handle(req, res) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (!hostAllowed(req)) return sendJson(res, 403, { error: 'Host no permitido' });
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      if (!authorized(req)) return sendJson(res, 401, { error: 'Token de acceso no válido' });
      return handleApi(req, res, url.pathname);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { error: 'Método no permitido' });
    }
    return serveStatic(req, res, url.pathname);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      if (err instanceof ValidationError) return sendJson(res, 400, { error: err.message });
      logger.error('[fusion-ai] error interno:', err && err.message);
      return sendJson(res, 500, { error: 'Error interno del servidor' });
    });
  });
  return server;
}

function start(options = {}) {
  const server = createServer(options);
  return new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once('error', onError);
    server.listen(options.port ?? 8787, options.host ?? '127.0.0.1', () => {
      server.off('error', onError);
      resolve(server);
    });
  });
}

module.exports = { createServer, start, MAX_BODY_BYTES };
