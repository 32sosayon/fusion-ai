'use strict';

/**
 * Gestor de modelos abiertos locales (Ollama) y catálogo recomendado.
 * Cero dependencias: usa fetch nativo de Node.js.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const MODEL_CATALOG = Object.freeze([
  {
    id: 'qwen2.5:3b',
    name: 'Qwen 2.5 (3B)',
    sizeGB: 1.9,
    ramGB: 4,
    pack: 'standard',
    recommended: true,
    description: 'Muy fuerte en español, programación y seguimiento de instrucciones.',
  },
  {
    id: 'llama3.2:3b',
    name: 'Llama 3.2 (3B)',
    sizeGB: 2.0,
    ramGB: 4,
    pack: 'standard',
    recommended: true,
    description: 'Modelo abierto de Meta: rápido, equilibrado y sólido en chat general.',
  },
  {
    id: 'deepseek-r1:1.5b',
    name: 'DeepSeek R1 (1.5B)',
    sizeGB: 1.1,
    ramGB: 3,
    pack: 'both',
    recommended: true,
    description: 'Especialista en razonamiento paso a paso y síntesis de respuestas.',
  },
  {
    id: 'qwen2.5:1.5b',
    name: 'Qwen 2.5 (1.5B)',
    sizeGB: 1.0,
    ramGB: 2,
    pack: 'light',
    recommended: true,
    description: 'Versión ligera para Android o PCs modestos; gran nivel en español.',
  },
  {
    id: 'llama3.2:1b',
    name: 'Llama 3.2 (1B)',
    sizeGB: 1.3,
    ramGB: 2,
    pack: 'light',
    recommended: true,
    description: 'Ultra rápido en teléfonos Android y equipos con poca RAM.',
  },
  {
    id: 'gemma2:2b',
    name: 'Gemma 2 (2B)',
    sizeGB: 1.6,
    ramGB: 4,
    pack: 'extra',
    recommended: false,
    description: 'Modelo abierto de Google con excelente redacción y claridad.',
  },
  {
    id: 'qwen2.5-coder:3b',
    name: 'Qwen 2.5 Coder (3B)',
    sizeGB: 1.9,
    ramGB: 4,
    pack: 'extra',
    recommended: false,
    description: 'Optimizado para generar, revisar y explicar código.',
  },
  {
    id: 'phi3:mini',
    name: 'Phi-3 Mini (3.8B)',
    sizeGB: 2.2,
    ramGB: 6,
    pack: 'extra',
    recommended: false,
    description: 'Modelo compacto de Microsoft con buena lógica y análisis.',
  },
  {
    id: 'qwen2.5:0.5b',
    name: 'Qwen 2.5 (0.5B)',
    sizeGB: 0.4,
    ramGB: 1,
    pack: 'extra',
    recommended: false,
    description: 'El más liviano: corre en casi cualquier teléfono Android.',
  },
]);

const PACKS = Object.freeze({
  standard: ['qwen2.5:3b', 'llama3.2:3b', 'deepseek-r1:1.5b'],
  light: ['qwen2.5:1.5b', 'llama3.2:1b', 'deepseek-r1:1.5b'],
});

const MODEL_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,198}$/;

function ollamaRootFromBaseUrl(baseUrl) {
  const raw = baseUrl || 'http://127.0.0.1:11434/v1';
  return raw.replace(/\/+$/, '').replace(/\/v1$/i, '');
}

function validateModelName(name) {
  if (typeof name !== 'string') return '';
  const trimmed = name.trim();
  return MODEL_NAME_RE.test(trimmed) ? trimmed : '';
}

function detectPlatform() {
  const isTermux = Boolean(process.env.TERMUX_VERSION || fs.existsSync('/data/data/com.termux/files/usr'));
  return {
    os: process.platform,
    arch: process.arch,
    isTermux,
    isWindows: process.platform === 'win32',
    isAndroid: process.platform === 'android' || isTermux,
  };
}

async function listOllamaModels({ baseUrl, fetchImpl = fetch, timeoutMs = 4000 } = {}) {
  const root = ollamaRootFromBaseUrl(baseUrl);
  try {
    const res = await fetchImpl(`${root}/api/tags`, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { running: false, models: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    const list = Array.isArray(data?.models) ? data.models : [];
    const models = list.map((m) => ({
      name: String(m.name || m.model || ''),
      sizeBytes: Number(m.size || 0),
      modifiedAt: m.modified_at || null,
    })).filter((m) => m.name);
    return { running: true, models, error: null };
  } catch (err) {
    const reason = err?.cause?.code || err?.message || 'sin conexión';
    return { running: false, models: [], error: reason };
  }
}

async function deleteOllamaModel({ name, baseUrl, fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const clean = validateModelName(name);
  if (!clean) throw new Error('Nombre de modelo no válido');
  const root = ollamaRootFromBaseUrl(baseUrl);
  const res = await fetchImpl(`${root}/api/delete`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: clean }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`No se pudo eliminar ${clean}: HTTP ${res.status} ${text.slice(0, 160)}`);
  }
  return { ok: true, name: clean };
}

async function checkOllamaBinary() {
  const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
  try {
    const { stdout } = await execFileAsync(cmd, ['ollama'], { timeout: 3000 });
    const first = String(stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return first || null;
  } catch {
    if (process.platform === 'win32') {
      const local = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');
      if (fs.existsSync(local)) return local;
    }
    return null;
  }
}

async function startOrInstallOllama() {
  const platform = detectPlatform();
  const bin = await checkOllamaBinary();
  if (bin) {
    const child = spawn(bin, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return { ok: true, action: 'started', message: 'Iniciando Ollama en segundo plano…' };
  }
  if (platform.isWindows) {
    try {
      await execFileAsync('winget', ['--version'], { timeout: 3000 });
      const child = spawn(
        'winget',
        ['install', '-e', '--id', 'Ollama.Ollama', '--accept-source-agreements', '--accept-package-agreements'],
        { detached: true, stdio: 'ignore', windowsHide: false },
      );
      child.unref();
      return {
        ok: true,
        action: 'installing',
        message: 'Se lanzó la instalación de Ollama con winget. Cuando termine, pulsa Comprobar.',
      };
    } catch {
      return {
        ok: false,
        action: 'manual',
        downloadUrl: 'https://ollama.com/download/windows',
        message: 'Descarga e instala Ollama desde https://ollama.com/download/windows y vuelve a comprobar.',
      };
    }
  }
  if (platform.isTermux) {
    return {
      ok: false,
      action: 'manual',
      command: 'pkg update -y && pkg install -y ollama && ollama serve &',
      message: 'En Termux ejecuta: pkg update -y && pkg install -y ollama && ollama serve &',
    };
  }
  return {
    ok: false,
    action: 'manual',
    downloadUrl: 'https://ollama.com/download',
    message: 'Instala Ollama desde https://ollama.com/download o ejecuta: curl -fsSL https://ollama.com/install.sh | sh',
  };
}

/**
 * Gestor en memoria de descargas de modelos (una cola secuencial por servidor).
 */
function createPullManager({ getBaseUrl, fetchImpl = fetch } = {}) {
  const jobs = new Map();
  let queue = Promise.resolve();

  function snapshot() {
    return [...jobs.values()];
  }

  async function pullSingle(modelName) {
    const job = jobs.get(modelName);
    const root = ollamaRootFromBaseUrl(getBaseUrl ? getBaseUrl() : undefined);
    job.status = 'downloading';
    job.detail = 'Conectando con Ollama…';
    job.updatedAt = Date.now();

    try {
      const res = await fetchImpl(`${root}/api/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: modelName, stream: true }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} ${errText.slice(0, 200)}`);
      }
      if (!res.body) {
        job.status = 'done';
        job.percent = 100;
        job.detail = 'Completado';
        job.updatedAt = Date.now();
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          let evt;
          try {
            evt = JSON.parse(trimmed);
          } catch {
            continue;
          }
          if (evt.error) throw new Error(evt.error);
          if (typeof evt.total === 'number' && evt.total > 0 && typeof evt.completed === 'number') {
            job.completed = evt.completed;
            job.total = evt.total;
            job.percent = Math.min(100, Math.round((evt.completed / evt.total) * 100));
          }
          if (evt.status) job.detail = evt.status;
          job.updatedAt = Date.now();
        }
      }

      job.status = 'done';
      job.percent = 100;
      job.detail = 'Listo para usar';
      job.updatedAt = Date.now();
    } catch (err) {
      job.status = 'error';
      job.error = err?.message || 'Error al descargar';
      job.detail = job.error;
      job.updatedAt = Date.now();
    }
  }

  function enqueue(names) {
    const list = [];
    for (const raw of names) {
      const clean = validateModelName(raw);
      if (!clean) continue;
      const existing = jobs.get(clean);
      if (existing && (existing.status === 'queued' || existing.status === 'downloading')) {
        list.push(existing);
        continue;
      }
      const job = {
        name: clean,
        status: 'queued',
        percent: 0,
        completed: 0,
        total: 0,
        detail: 'En cola…',
        error: null,
        updatedAt: Date.now(),
      };
      jobs.set(clean, job);
      list.push(job);
      queue = queue.then(() => pullSingle(clean));
    }
    return list;
  }

  return { enqueue, snapshot };
}

module.exports = {
  MODEL_CATALOG,
  PACKS,
  ollamaRootFromBaseUrl,
  validateModelName,
  detectPlatform,
  listOllamaModels,
  deleteOllamaModel,
  checkOllamaBinary,
  startOrInstallOllama,
  createPullManager,
};
