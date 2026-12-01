'use strict';

/**
 * Sustituye al servidor Node dentro de la app Android (WebView).
 * Expone window.fusionApi(path, { method, body }) con las mismas rutas /api que server.js.
 */

const CONFIG_KEY = 'fusion-ai:native-config';
const DEFAULT_OLLAMA = 'http://127.0.0.1:11434';
const TIMEOUT_MS = 120000;
const MAX_TARGETS = 5;
const MAX_ANSWER_CHARS = 8000;
const MODEL_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,198}$/;

const PROVIDERS = {
  openai: { name: 'ChatGPT (OpenAI)', type: 'openai', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini', needsKey: true, free: false, local: false },
  anthropic: { name: 'Claude (Anthropic)', type: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-haiku-5-5', needsKey: true, free: false, local: false },
  gemini: { name: 'Gemini (plan gratis)', type: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultModel: 'gemini-2.5-flash', needsKey: true, free: true, local: false },
  groq: { name: 'Groq (plan gratis)', type: 'openai', baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile', needsKey: true, free: true, local: false },
  openrouter: { name: 'OpenRouter (modelos :free)', type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'meta-llama/llama-3.3-70b-instruct:free', needsKey: true, free: true, local: false },
  ollama: { name: 'Ollama (local, sin internet)', type: 'openai', baseUrl: `${DEFAULT_OLLAMA}/v1`, defaultModel: 'qwen2.5:3b', needsKey: false, free: true, local: true, overridable: true },
  custom: { name: 'Endpoint propio (compatible OpenAI)', type: 'openai', baseUrl: null, defaultModel: '', needsKey: false, free: false, local: false, overridable: true },
};

const CATALOG = [
  { id: 'qwen2.5:3b', name: 'Qwen 2.5 (3B)', sizeGB: 1.9, ramGB: 4, description: 'Muy fuerte en español, programación y seguimiento de instrucciones.' },
  { id: 'llama3.2:3b', name: 'Llama 3.2 (3B)', sizeGB: 2.0, ramGB: 4, description: 'Modelo abierto de Meta: rápido, equilibrado y sólido en chat general.' },
  { id: 'deepseek-r1:1.5b', name: 'DeepSeek R1 (1.5B)', sizeGB: 1.1, ramGB: 3, description: 'Especialista en razonamiento paso a paso y síntesis de respuestas.' },
  { id: 'qwen2.5:1.5b', name: 'Qwen 2.5 (1.5B)', sizeGB: 1.0, ramGB: 2, description: 'Versión ligera para Android; gran nivel en español.' },
  { id: 'llama3.2:1b', name: 'Llama 3.2 (1B)', sizeGB: 1.3, ramGB: 2, description: 'Ultra rápido en teléfonos con poca RAM.' },
  { id: 'gemma2:2b', name: 'Gemma 2 (2B)', sizeGB: 1.6, ramGB: 4, description: 'Modelo abierto de Google con excelente redacción.' },
  { id: 'qwen2.5-coder:3b', name: 'Qwen 2.5 Coder (3B)', sizeGB: 1.9, ramGB: 4, description: 'Optimizado para generar, revisar y explicar código.' },
  { id: 'phi3:mini', name: 'Phi-3 Mini (3.8B)', sizeGB: 2.2, ramGB: 6, description: 'Modelo compacto de Microsoft con buena lógica.' },
  { id: 'qwen2.5:0.5b', name: 'Qwen 2.5 (0.5B)', sizeGB: 0.4, ramGB: 1, description: 'El más liviano para casi cualquier teléfono.' },
];

const PACKS = {
  standard: ['qwen2.5:3b', 'llama3.2:3b', 'deepseek-r1:1.5b'],
  light: ['qwen2.5:1.5b', 'llama3.2:1b', 'deepseek-r1:1.5b'],
};

const jobs = new Map();
let pullQueue = Promise.resolve();

function readConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(CONFIG_KEY)) || {};
    return { keys: raw.keys || {}, baseUrls: raw.baseUrls || {} };
  } catch {
    return { keys: {}, baseUrls: {} };
  }
}

function writeConfig(cfg) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

function keyFor(id) {
  return readConfig().keys[id] || '';
}

function baseUrlFor(id) {
  return readConfig().baseUrls[id] || (PROVIDERS[id] && PROVIDERS[id].baseUrl) || '';
}

function ollamaRoot() {
  const raw = baseUrlFor('ollama') || `${DEFAULT_OLLAMA}/v1`;
  return raw.replace(/\/+$/, '').replace(/\/v1$/i, '');
}

function fetchWithTimeout(url, opts = {}, ms = TIMEOUT_MS) {
  return fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
}

async function parseOk(res, name, secret) {
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    // no es JSON
  }
  if (!res.ok) {
    let detail = data?.error?.message ?? data?.error ?? data?.message ?? raw;
    if (typeof detail !== 'string') detail = JSON.stringify(detail);
    if (secret) detail = detail.split(secret).join('[clave oculta]');
    throw new Error(`${name}: HTTP ${res.status} – ${String(detail).slice(0, 300)}`);
  }
  if (!data || typeof data !== 'object') throw new Error(`${name}: la respuesta no es JSON válido`);
  return data;
}

async function callProvider(id, model, messages) {
  const spec = PROVIDERS[id];
  if (!spec) throw new Error(`Proveedor desconocido: ${id}`);
  const apiKey = keyFor(id);
  if (spec.needsKey && !apiKey) throw new Error(`Falta la clave de ${spec.name}`);
  const root = baseUrlFor(id);
  if (!root) throw new Error(`Falta la URL de ${spec.name}`);
  try {
    if (spec.type === 'anthropic') {
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const msgs = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
      const body = { model, max_tokens: 2048, messages: msgs.length ? msgs : [{ role: 'user', content: 'Hola' }] };
      if (system) body.system = system;
      const res = await fetchWithTimeout(`${root}/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify(body),
      });
      const data = await parseOk(res, spec.name, apiKey);
      const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
      if (!text) throw new Error(`${spec.name}: respuesta vacía`);
      return text;
    }
    const headers = { 'content-type': 'application/json' };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    const res = await fetchWithTimeout(`${root}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, messages }),
    });
    const data = await parseOk(res, spec.name, apiKey);
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error(`${spec.name}: respuesta vacía`);
    return text.trim();
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw new Error(`${spec.name}: tiempo de espera agotado`);
    if (err instanceof TypeError) throw new Error(`${spec.name}: no se pudo conectar (red o CORS del proveedor)`);
    throw err;
  }
}

async function runOne(target, messages) {
  const started = Date.now();
  try {
    const text = await callProvider(target.provider, target.model, messages);
    return { provider: target.provider, model: target.model, ok: true, text, ms: Date.now() - started };
  } catch (err) {
    return { provider: target.provider, model: target.model, ok: false, error: String(err.message || err).slice(0, 400), ms: Date.now() - started };
  }
}

async function synthesize(messages, results, synth) {
  const question = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const answers = results.filter((r) => r.ok);
  if (answers.length === 0) {
    return { provider: synth.provider, model: synth.model, ok: false, error: 'Ningún modelo respondió; no hay nada que fusionar.', ms: 0 };
  }
  const body = answers
    .map((r, i) => {
      const text = r.text.length > MAX_ANSWER_CHARS ? `${r.text.slice(0, MAX_ANSWER_CHARS)}…` : r.text;
      return `### Respuesta ${i + 1} (${r.provider} · ${r.model})\n${text}`;
    })
    .join('\n\n');
  const prompt = [
    {
      role: 'system',
      content:
        'Eres el sintetizador de un panel de modelos de IA. Escribe UNA sola respuesta final: conserva lo correcto, corrige errores evidentes, elimina repeticiones y di brevemente si los modelos se contradicen en algo importante. No describas este proceso. Responde en el mismo idioma que la pregunta.',
    },
    { role: 'user', content: `Pregunta del usuario:\n${question}\n\nRespuestas de los modelos:\n\n${body}` },
  ];
  return runOne(synth, prompt);
}

function providerList() {
  return Object.entries(PROVIDERS).map(([id, spec]) => {
    const hasKey = !!keyFor(id);
    const baseUrl = baseUrlFor(id);
    return {
      id,
      name: spec.name,
      free: spec.free,
      local: spec.local,
      needsKey: spec.needsKey,
      overridable: !!spec.overridable,
      hasKey,
      baseUrl,
      defaultModel: spec.defaultModel,
      ready: spec.needsKey ? hasKey && !!baseUrl : !!baseUrl,
    };
  });
}

async function listOllama() {
  try {
    const res = await fetchWithTimeout(`${ollamaRoot()}/api/tags`, {}, 4000);
    if (!res.ok) return { running: false, models: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    const models = (data.models || []).map((m) => ({ name: m.name || m.model, sizeBytes: m.size || 0 }));
    return { running: true, models, error: null };
  } catch (err) {
    return { running: false, models: [], error: err.message || 'sin conexión' };
  }
}

function enqueue(names) {
  const out = [];
  for (const raw of names) {
    const name = typeof raw === 'string' ? raw.trim() : '';
    if (!MODEL_NAME_RE.test(name)) continue;
    const existing = jobs.get(name);
    if (existing && (existing.status === 'queued' || existing.status === 'downloading')) {
      out.push(existing);
      continue;
    }
    const job = { name, status: 'queued', percent: 0, detail: 'En cola…', error: null };
    jobs.set(name, job);
    out.push(job);
    pullQueue = pullQueue.then(() => pullOne(job));
  }
  return out;
}

async function pullOne(job) {
  job.status = 'downloading';
  job.detail = 'Conectando con Ollama…';
  try {
    const res = await fetch(`${ollamaRoot()}/api/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: job.name, stream: true }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        let evt;
        try {
          evt = JSON.parse(line);
        } catch {
          continue;
        }
        if (evt.error) throw new Error(evt.error);
        if (evt.total > 0 && typeof evt.completed === 'number') {
          job.percent = Math.min(100, Math.round((evt.completed / evt.total) * 100));
        }
        if (evt.status) job.detail = evt.status;
      }
    }
    job.status = 'done';
    job.percent = 100;
    job.detail = 'Listo para usar';
  } catch (err) {
    job.status = 'error';
    job.error = err.message || 'Error al descargar';
    job.detail = job.error;
  }
}

function jsonRes(status, obj) {
  return { status, body: obj };
}

async function route(method, path, body) {
  if (method === 'GET' && path === '/api/health') return jsonRes(200, { ok: true, version: 'android' });
  if (method === 'GET' && path === '/api/providers') return jsonRes(200, { providers: providerList() });
  if (method === 'GET' && path === '/api/config') {
    const cfg = readConfig();
    const keys = {};
    for (const [id, spec] of Object.entries(PROVIDERS)) {
      if (!spec.needsKey) continue;
      keys[id] = { configured: !!cfg.keys[id], source: cfg.keys[id] ? 'app' : null };
    }
    return jsonRes(200, { keys, baseUrls: { ...cfg.baseUrls } });
  }
  if (method === 'PUT' && path === '/api/config') {
    const cfg = readConfig();
    for (const [id, value] of Object.entries(body.keys || {})) {
      if (!PROVIDERS[id] || !PROVIDERS[id].needsKey) return jsonRes(400, { error: `Este proveedor no usa clave: ${id}` });
      if (value === null || value === '') delete cfg.keys[id];
      else if (typeof value === 'string' && /^[\x21-\x7e]{4,500}$/.test(value.trim())) cfg.keys[id] = value.trim();
      else return jsonRes(400, { error: `Clave no válida para ${PROVIDERS[id].name}` });
    }
    for (const [id, value] of Object.entries(body.baseUrls || {})) {
      if (!PROVIDERS[id] || !PROVIDERS[id].overridable) return jsonRes(400, { error: `Este proveedor no admite URL propia: ${id}` });
      if (value === null || value === '') delete cfg.baseUrls[id];
      else {
        try {
          const u = new URL(String(value).trim());
          if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error();
          cfg.baseUrls[id] = u.toString().replace(/\/+$/, '');
        } catch {
          return jsonRes(400, { error: 'URL no válida' });
        }
      }
    }
    writeConfig(cfg);
    return route('GET', '/api/config');
  }
  if (method === 'POST' && path === '/api/chat') {
    const messages = (body.messages || []).filter((m) => m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string');
    if (messages.length === 0) return jsonRes(400, { error: 'No hay mensajes que enviar' });
    const targets = (body.targets || []).slice(0, MAX_TARGETS).map((t) => ({
      provider: t.provider,
      model: (t.model || '').trim() || PROVIDERS[t.provider]?.defaultModel || '',
    }));
    if (targets.length === 0) return jsonRes(400, { error: 'Elige al menos un modelo' });
    const results = await Promise.all(targets.map((t) => runOne(t, messages)));
    if (body.mode !== 'fuse') return jsonRes(200, { mode: 'compare', results, fused: null });
    const s = body.synthesizer || {};
    const fused = await synthesize(messages, results, { provider: s.provider, model: (s.model || '').trim() || PROVIDERS[s.provider]?.defaultModel || '' });
    return jsonRes(200, { mode: 'fuse', results, fused });
  }
  if (method === 'GET' && path === '/api/runtime') {
    return jsonRes(200, {
      platform: { os: 'android', arch: 'arm64', isTermux: false, isWindows: false, isAndroid: true },
      ollamaInstalled: null,
      ollama: await listOllama(),
    });
  }
  if (method === 'POST' && path === '/api/runtime/setup') {
    return jsonRes(200, {
      ok: false,
      action: 'manual',
      command: 'pkg update -y && pkg install -y ollama && ollama serve &',
      message: 'Instala Ollama en Termux: pkg update -y && pkg install -y ollama && OLLAMA_ORIGINS="*" ollama serve &',
    });
  }
  if (method === 'GET' && path === '/api/models') {
    return jsonRes(200, { catalog: CATALOG, packs: PACKS, ollama: await listOllama(), jobs: [...jobs.values()] });
  }
  if (method === 'GET' && path === '/api/models/jobs') return jsonRes(200, { jobs: [...jobs.values()] });
  if (method === 'POST' && path === '/api/models/pull') {
    let names = [];
    if (body && body.pack && PACKS[body.pack]) names = PACKS[body.pack];
    else if (body && Array.isArray(body.models)) names = body.models;
    else if (body && body.model) names = [body.model];
    const list = enqueue(names);
    if (list.length === 0) return jsonRes(400, { error: 'Indica al menos un modelo válido para descargar' });
    return jsonRes(202, { jobs: list });
  }
  if (method === 'DELETE' && path === '/api/models') {
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!MODEL_NAME_RE.test(name)) return jsonRes(400, { error: 'Nombre de modelo no válido' });
    const res = await fetch(`${ollamaRoot()}/api/delete`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) return jsonRes(res.status, { error: `No se pudo eliminar ${name}: HTTP ${res.status}` });
    return jsonRes(200, { ok: true, name });
  }
  return jsonRes(404, { error: 'Ruta no encontrada' });
}

if (location.hostname === 'appassets.androidplatform.net') {
  window.fusionApi = async function fusionApi(path, { method, body } = {}) {
    const verb = method || (body !== undefined ? 'POST' : 'GET');
    const { status, body: data } = await route(verb, path.split('?')[0], body);
    if (status >= 400) throw new Error(data.error || `Error ${status}`);
    return data;
  };
}
