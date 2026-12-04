'use strict';

/**
 * Adaptadores de proveedores de IA.
 * Todo usa fetch nativo: cero dependencias, ideal para PC de pocos recursos y Termux.
 */

const { CENTRAL_MODEL, CentralProviderError, centralSettings, centralChat } = require('./central');

const REQUEST_TIMEOUT_MS = 120_000;
const MAX_MESSAGES = 100;
const MAX_CONTENT = 30_000;
const ROLES = new Set(['system', 'user', 'assistant']);

const PROVIDERS = Object.freeze({
  openai: {
    name: 'ChatGPT (OpenAI)',
    type: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyEnv: 'OPENAI_API_KEY',
    needsKey: true,
    free: false,
    local: false,
  },
  anthropic: {
    name: 'Claude (Anthropic)',
    type: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-haiku-5-5',
    keyEnv: 'ANTHROPIC_API_KEY',
    needsKey: true,
    free: false,
    local: false,
  },
  gemini: {
    name: 'Gemini (plan gratis)',
    type: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    keyEnv: 'GEMINI_API_KEY',
    needsKey: true,
    free: true,
    local: false,
  },
  groq: {
    name: 'Groq (plan gratis)',
    type: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    keyEnv: 'GROQ_API_KEY',
    needsKey: true,
    free: true,
    local: false,
  },
  openrouter: {
    name: 'OpenRouter (modelos :free)',
    type: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    keyEnv: 'OPENROUTER_API_KEY',
    needsKey: true,
    free: true,
    local: false,
  },
  ollama: {
    name: 'Ollama (local, sin internet)',
    type: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'llama3.2:1b',
    keyEnv: null,
    needsKey: false,
    free: true,
    local: true,
    overridable: true,
  },
  central: {
    name: '32 Sosayon Central (propio)',
    type: 'central',
    baseUrl: null,
    defaultModel: CENTRAL_MODEL,
    keyEnv: null,
    needsKey: false,
    free: false,
    local: false,
  },
  custom: {
    name: 'Endpoint propio (compatible OpenAI)',
    type: 'openai',
    baseUrl: null,
    defaultModel: '',
    keyEnv: 'CUSTOM_API_KEY',
    needsKey: false,
    free: false,
    local: false,
    overridable: true,
  },
});

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

class ProviderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProviderError';
  }
}

function checkUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ValidationError('URL no válida');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError('La URL debe empezar por http:// o https://');
  }
  return url.toString().replace(/\/+$/, '');
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ValidationError('No hay mensajes que enviar');
  }
  if (messages.length > MAX_MESSAGES) {
    throw new ValidationError(`Máximo ${MAX_MESSAGES} mensajes por petición`);
  }
  return messages.map((m) => {
    if (!m || typeof m !== 'object' || !ROLES.has(m.role) || typeof m.content !== 'string') {
      throw new ValidationError('Mensaje inválido');
    }
    if (m.content.length > MAX_CONTENT) {
      throw new ValidationError(`Cada mensaje puede tener hasta ${MAX_CONTENT} caracteres`);
    }
    return { role: m.role, content: m.content };
  });
}

/** Clave: primero la guardada en la app, luego la variable de entorno del proveedor. */
function keyFor(cfg, id, env = process.env) {
  if (id === 'central') return centralSettings(env).key;
  const spec = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : null;
  if (!spec) return '';
  const saved = cfg && cfg.keys ? cfg.keys[id] : '';
  return saved || (spec.keyEnv ? env[spec.keyEnv] || '' : '');
}

function baseUrlFor(cfg, id, env = process.env) {
  if (id === 'central') return centralSettings(env).baseUrl;
  const spec = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : null;
  if (!spec) return null;
  return (cfg && cfg.baseUrls ? cfg.baseUrls[id] : '') || spec.baseUrl;
}

function providerList(cfg, env = process.env) {
  return Object.entries(PROVIDERS).map(([id, spec]) => {
    if (id === 'central') {
      const opt = centralSettings(env);
      return { id, name: spec.name, free: false, local: opt.local, needsKey: false, overridable: false,
        hasKey: false, baseUrl: '', defaultModel: CENTRAL_MODEL, ready: opt.ready, manualOnly: true, fixedModel: true };
    }
    const hasKey = !!keyFor(cfg, id, env);
    const baseUrl = baseUrlFor(cfg, id) || '';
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

function toAnthropic(messages) {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const out = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += `\n\n${m.content}`;
    else out.push({ role, content: m.content });
  }
  if (out.length === 0) out.push({ role: 'user', content: system || 'Hola' });
  else if (out[0].role !== 'user') out.unshift({ role: 'user', content: '(inicio de la conversación)' });
  return { system, messages: out };
}

async function parseResponse(res, name, secret) {
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    // no era JSON; se trata abajo
  }
  if (!res.ok) {
    let detail = data?.error?.message ?? data?.error ?? data?.message ?? raw;
    if (typeof detail !== 'string') detail = JSON.stringify(detail);
    detail = String(detail);
    if (secret) detail = detail.split(secret).join('[clave oculta]');
    throw new ProviderError(`${name}: HTTP ${res.status} – ${detail.slice(0, 300)}`);
  }
  if (data === null || typeof data !== 'object') {
    throw new ProviderError(`${name}: la respuesta no es JSON válido`);
  }
  return data;
}

async function openaiChat({ name, model, apiKey, root, msgs, fetchImpl, signal }) {
  const headers = { 'content-type': 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const res = await fetchImpl(`${root}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages: msgs }),
    signal,
  });
  const data = await parseResponse(res, name, apiKey);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new ProviderError(`${name}: respuesta vacía`);
  }
  return content.trim();
}

async function anthropicChat({ name, model, apiKey, root, msgs, fetchImpl, signal }) {
  const { system, messages } = toAnthropic(msgs);
  const body = { model, max_tokens: 2048, messages };
  if (system) body.system = system;
  const res = await fetchImpl(`${root}/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
    signal,
  });
  const data = await parseResponse(res, name, apiKey);
  const blocks = Array.isArray(data.content) ? data.content : [];
  const text = blocks
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
    .trim();
  if (!text) throw new ProviderError(`${name}: respuesta vacía`);
  return text;
}

/**
 * Llama a un proveedor y devuelve el texto de la respuesta.
 * Lanza ProviderError (mensaje legible, sin filtrar la clave) o ValidationError.
 */
async function callProvider({
  id,
  model,
  messages,
  apiKey = '',
  baseUrl,
  fetchImpl = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  const spec = Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id] : null;
  if (!spec) throw new ValidationError(`Proveedor desconocido: ${id}`);
  if (id === 'central') {
    try {
      return await centralChat({ model, messages: normalizeMessages(messages), apiKey, baseUrl, fetchImpl,
        signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      throw new ProviderError(err instanceof CentralProviderError ? err.message :
        '32 Sosayon Central: no se pudo comprobar la consulta. No se reintentó.');
    }
  }
  if (spec.needsKey && !apiKey) throw new ProviderError(`Falta la clave de ${spec.name}`);
  const rawUrl = baseUrl || spec.baseUrl;
  if (!rawUrl) throw new ProviderError(`Falta la URL de ${spec.name}`);
  const root = checkUrl(rawUrl);
  if (!model || typeof model !== 'string') throw new ValidationError('Falta el modelo');
  const msgs = normalizeMessages(messages);
  const ctx = { name: spec.name, model, apiKey, root, msgs, fetchImpl, signal: AbortSignal.timeout(timeoutMs) };

  try {
    return spec.type === 'anthropic' ? await anthropicChat(ctx) : await openaiChat(ctx);
  } catch (err) {
    if (err instanceof ProviderError || err instanceof ValidationError) throw err;
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new ProviderError(`${spec.name}: tiempo de espera agotado`);
    }
    const reason = err?.cause?.code || err?.message || 'error de red';
    throw new ProviderError(`${spec.name}: no se pudo conectar (${reason})`);
  }
}

module.exports = {
  PROVIDERS,
  ValidationError,
  ProviderError,
  callProvider,
  normalizeMessages,
  checkUrl,
  keyFor,
  baseUrlFor,
  providerList,
  REQUEST_TIMEOUT_MS,
  MAX_MESSAGES,
  MAX_CONTENT,
};
