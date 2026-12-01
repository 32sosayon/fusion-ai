'use strict';

const os = require('node:os');

const OLLAMA_URL = 'http://127.0.0.1:11434';
const MODEL_NAME = /^[a-z0-9][a-z0-9._/-]*(?::[a-z0-9][a-z0-9._-]*)?$/i;

function recommendedModels(memoryBytes = os.totalmem()) {
  const gigabytes = memoryBytes / 1024 ** 3;
  if (gigabytes < 8) return ['qwen3:0.6b', 'gemma3:1b', 'qwen2.5-coder:1.5b'];
  if (gigabytes < 16) return ['qwen3:1.7b', 'gemma3:1b', 'qwen2.5-coder:3b'];
  return ['qwen3:4b', 'gemma3:4b', 'qwen2.5-coder:7b'];
}

function validateModel(name) {
  if (typeof name !== 'string' || name.length > 100 || !MODEL_NAME.test(name)) {
    throw new Error('Nombre de modelo inválido');
  }
  return name;
}

function createLocalModels(fetchImpl = fetch) {
  const jobs = new Map();

  async function list() {
    const response = await fetchImpl(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`Ollama respondió ${response.status}`);
    const data = await response.json();
    return Array.isArray(data.models) ? data.models.map((model) => ({ name: model.name, size: model.size })) : [];
  }

  async function status() {
    const recommended = recommendedModels();
    try {
      return { available: true, recommended, installed: await list(), jobs: [...jobs.values()] };
    } catch {
      return { available: false, recommended, installed: [], jobs: [...jobs.values()] };
    }
  }

  function pull(rawName) {
    const name = validateModel(rawName);
    if (jobs.get(name)?.state === 'downloading') return jobs.get(name);
    const job = { name, state: 'downloading', detail: 'Iniciando descarga' };
    jobs.set(name, job);
    void (async () => {
      try {
        const response = await fetchImpl(`${OLLAMA_URL}/api/pull`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: name, stream: true }),
        });
        if (!response.ok || !response.body) throw new Error(`Ollama respondió ${response.status}`);
        let pending = '';
        for await (const chunk of response.body) {
          pending += Buffer.from(chunk).toString('utf8');
          const lines = pending.split('\n');
          pending = lines.pop();
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const event = JSON.parse(line);
              if (event.error) throw new Error(event.error);
              job.detail = event.status || job.detail;
              if (event.total) job.percent = Math.round(100 * event.completed / event.total);
            } catch (error) {
              if (error instanceof SyntaxError) continue;
              throw error;
            }
          }
        }
        if (pending.trim()) {
          const event = JSON.parse(pending);
          if (event.error) throw new Error(event.error);
        }
        job.state = 'installed';
        job.detail = 'Instalado';
      } catch (error) {
        job.state = 'error';
        job.detail = error.message;
      }
    })();
    return job;
  }

  async function ensureDefaults() {
    const installed = new Set((await list()).map((model) => model.name));
    for (const name of recommendedModels()) {
      if (!installed.has(name)) pull(name);
    }
  }

  return { status, pull, ensureDefaults };
}

module.exports = { createLocalModels, recommendedModels, validateModel };
