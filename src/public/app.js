'use strict';

const MODE_KEY = 'fusion-ai:mode';
const SELECTION_KEY = 'fusion-ai:selection';
const TOKEN_KEY = 'fusion-ai:token';
const MAX_HISTORY = 20;
const MAX_TARGETS = 5;
const DEFAULT_ON_COUNT = 3;

const state = {
  providers: [],
  history: [],
  busy: false,
  token: localStorage.getItem(TOKEN_KEY) || '',
};

const $ = (sel) => document.querySelector(sel);

/** Crea elementos sin innerHTML: el texto de los modelos nunca se interpreta como HTML. */
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') node.textContent = value;
    else if (key === 'class') node.className = value;
    else if (key === 'on') {
      for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
    } else if (typeof value === 'boolean') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    node.hidden = true;
  }, 4000);
}

function openDialog(dialog) {
  if (!dialog.open) dialog.showModal();
}

async function api(path, { method, body } = {}) {
  if (window.fusionApi) return window.fusionApi(path, { method, body });
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (state.token) headers.authorization = `Bearer ${state.token}`;
  const res = await fetch(path, {
    method: method || (body !== undefined ? 'POST' : 'GET'),
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    openDialog($('#login'));
    throw new Error('Se necesita el token de acceso');
  }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function currentMode() {
  return document.querySelector('input[name=mode]:checked').value;
}

function providerById(id) {
  return state.providers.find((p) => p.id === id);
}

function providerName(id) {
  return providerById(id)?.name || id;
}

function readSelection() {
  try {
    return JSON.parse(localStorage.getItem(SELECTION_KEY)) || {};
  } catch {
    return {};
  }
}

function writeSelection() {
  const sel = {};
  for (const row of document.querySelectorAll('.model-row')) {
    sel[row.dataset.id] = {
      on: row.dataset.id !== 'central' && row.querySelector('input[type=checkbox]').checked,
      model: row.querySelector('input[type=text]').value.trim(),
    };
  }
  localStorage.setItem(SELECTION_KEY, JSON.stringify(sel));
}

function renderModels() {
  const saved = readSelection();
  const list = $('#models');
  list.replaceChildren();
  let onCount = 0;
  for (const p of state.providers) {
    const prev = saved[p.id];
    const on = !p.manualOnly && (prev ? Boolean(prev.on) && p.ready : p.ready && onCount < DEFAULT_ON_COUNT);
    if (on) onCount += 1;
    const tags = p.manualOnly ? 'propio · activación manual' : [p.free ? 'gratis' : 'de pago', p.local ? 'local' : 'nube'].join(' · ');
    const badgeText = p.ready ? 'lista' : p.manualOnly ? 'sin configurar' : p.needsKey ? 'sin clave' : 'sin URL';
    const row = el('label', { class: `model-row${p.ready ? ' ready' : ''}`, 'data-id': p.id }, [
      el('input', { type: 'checkbox', checked: on, disabled: !!p.manualOnly && !p.ready, on: { change(event) {
        if (event.target.checked) {
          for (const item of list.querySelectorAll('.model-row')) {
            if ((item.dataset.id === 'central') !== (p.id === 'central')) item.querySelector('input[type=checkbox]').checked = false;
          }
        }
        writeSelection();
      } } }),
      el('span', { class: 'name', text: p.name }),
      el('small', { text: tags }),
      el('span', { class: p.ready ? 'badge ok' : 'badge', text: badgeText }),
      el('input', {
        type: 'text',
        value: p.fixedModel ? p.defaultModel : prev?.model || p.defaultModel,
        readOnly: !!p.fixedModel,
        placeholder: p.defaultModel || 'nombre del modelo',
        maxlength: '200',
        'aria-label': `Modelo de ${p.name}`,
        on: { change: writeSelection },
      }),
    ]);
    list.append(row);
  }
}

function renderSynth() {
  const sel = $('#synth');
  const prev = sel.value;
  sel.replaceChildren();
  for (const p of state.providers.filter((x) => x.ready && !x.manualOnly)) {
    sel.append(el('option', { value: p.id, text: `Fusiona con: ${p.name}` }));
  }
  if (prev) sel.value = prev;
}

function modelFor(id) {
  const row = document.querySelector(`.model-row[data-id="${CSS.escape(id)}"] input[type=text]`);
  return row?.value.trim() || providerById(id)?.defaultModel || '';
}

function selectedTargets() {
  return [...document.querySelectorAll('.model-row.ready')]
    .filter((row) => row.querySelector('input[type=checkbox]').checked)
    .map((row) => ({ provider: row.dataset.id, model: modelFor(row.dataset.id) }));
}

function scrollChat() {
  const chat = $('#chat');
  chat.scrollTop = chat.scrollHeight;
}

function addUserBubble(text) {
  $('#chat').append(el('div', { class: 'msg user' }, [el('div', { class: 'bubble', text })]));
  scrollChat();
}

function addPendingTurn() {
  const turn = el('div', { class: 'turn' }, [el('p', { class: 'hint', text: 'Consultando modelos…' })]);
  $('#chat').append(turn);
  scrollChat();
  return turn;
}

function card(result, fused = false) {
  const title = `${providerName(result.provider)} · ${result.model}`;
  const time = result.ms ? `${(result.ms / 1000).toFixed(1)} s` : '';
  const copy = el('button', {
    type: 'button',
    class: 'ghost',
    text: 'Copiar',
    disabled: !result.ok,
    on: {
      click: async () => {
        try {
          await navigator.clipboard.writeText(result.text);
          toast('Copiado');
        } catch {
          toast('No se pudo copiar');
        }
      },
    },
  });
  return el('article', { class: `card${fused ? ' fused' : ''}` }, [
    el('header', { class: 'card-head' }, [
      el('strong', { text: `${fused ? 'Fusión · ' : ''}${title}` }),
      el('span', { text: time }),
    ]),
    el('div', { class: result.ok ? 'card-body' : 'card-body error', text: result.ok ? result.text : `⚠ ${result.error}` }),
    el('footer', {}, result.ok ? [copy] : []),
  ]);
}

function renderTurn(turn, data) {
  turn.replaceChildren();
  if (data.mode === 'fuse' && data.fused) {
    turn.append(card(data.fused, true));
    turn.append(
      el('details', { class: 'sources' }, [
        el('summary', { text: `Ver las ${data.results.length} respuestas originales` }),
        el('div', { class: 'grid' }, data.results.map((r) => card(r))),
      ]),
    );
  } else {
    turn.append(el('div', { class: 'grid' }, data.results.map((r) => card(r))));
  }
  scrollChat();
}

async function send(event) {
  event.preventDefault();
  if (state.busy) return;
  const input = $('#input');
  const text = input.value.trim();
  if (!text) return;

  const targets = selectedTargets();
  if (targets.length === 0) return toast('Activa al menos un modelo listo (con su clave).');
  if (targets.length > MAX_TARGETS) return toast(`Máximo ${MAX_TARGETS} modelos a la vez.`);

  const mode = currentMode();
  const centralOnly = targets.some((target) => target.provider === 'central');
  if (centralOnly && (targets.length !== 1 || mode !== 'compare')) {
    return toast('Para Central, usa solo 32 Sosayon Central en modo Comparar.');
  }
  const synthId = $('#synth').value;
  if (mode === 'fuse' && !synthId) return toast('Configura una clave para poder fusionar.');
  const synthesizer = mode === 'fuse' ? { provider: synthId, model: modelFor(synthId) } : undefined;

  const turnUser = { role: 'user', content: text };
  if (!centralOnly) state.history.push(turnUser);
  input.value = '';
  addUserBubble(text);
  const turn = addPendingTurn();
  setBusy(true);
  try {
    const data = await api('/api/chat', {
      body: { messages: centralOnly ? [turnUser] : state.history.slice(-MAX_HISTORY), targets, mode, synthesizer },
    });
    renderTurn(turn, data);
    const answer = mode === 'fuse' ? data.fused : data.results.find((r) => r.ok);
    if (!centralOnly && answer && answer.ok) state.history.push({ role: 'assistant', content: answer.text });
  } catch (err) {
    if (!centralOnly) state.history.pop();
    input.value = text;
    turn.replaceChildren(el('p', { class: 'error', text: err.message }));
  } finally {
    setBusy(false);
  }
}

function setBusy(value) {
  state.busy = value;
  const btn = $('#btn-send');
  btn.disabled = value;
  btn.textContent = value ? 'Pensando…' : 'Enviar';
}

async function loadSettingsForm() {
  const cfg = await api('/api/config');
  const form = $('#keys-form');
  form.replaceChildren();
  for (const p of state.providers) {
    if (p.needsKey) {
      const info = cfg.keys[p.id] || {};
      form.append(
        el('div', { class: 'field' }, [
          el('label', { text: p.name }),
          el('input', {
            type: 'password',
            autocomplete: 'off',
            spellcheck: false,
            'data-key': p.id,
            placeholder: info.configured ? `Configurada (${info.source}). Escribe para reemplazar` : 'Pega tu clave aquí',
          }),
          el('label', { class: 'inline' }, [
            el('input', { type: 'checkbox', 'data-clear': p.id, disabled: info.source !== 'app' }),
            el('span', { text: 'Borrar la clave guardada en la app' }),
          ]),
        ]),
      );
    }
    if (p.overridable) {
      form.append(
        el('div', { class: 'field' }, [
          el('label', { text: `${p.name} – URL` }),
          el('input', {
            type: 'url',
            spellcheck: false,
            'data-url': p.id,
            placeholder: p.id === 'ollama' ? 'http://127.0.0.1:11434/v1' : 'https://tu-servidor/v1',
            value: cfg.baseUrls[p.id] || '',
          }),
        ]),
      );
    }
  }
  $('#settings-msg').textContent = '';
}

async function saveSettings(event) {
  event.preventDefault();
  const form = $('#keys-form');
  const keys = {};
  const baseUrls = {};
  for (const box of form.querySelectorAll('input[data-clear]')) {
    if (box.checked) keys[box.dataset.clear] = null;
  }
  for (const input of form.querySelectorAll('input[data-key]')) {
    const value = input.value.trim();
    if (value) keys[input.dataset.key] = value;
  }
  for (const input of form.querySelectorAll('input[data-url]')) {
    baseUrls[input.dataset.url] = input.value.trim() || null;
  }
  try {
    await api('/api/config', { method: 'PUT', body: { keys, baseUrls } });
    $('#settings-msg').textContent = 'Guardado.';
    await init();
    await loadSettingsForm();
  } catch (err) {
    $('#settings-msg').textContent = err.message;
  }
}

async function init() {
  try {
    const { providers } = await api('/api/providers');
    state.providers = providers;
    const mode = localStorage.getItem(MODE_KEY) || 'compare';
    document.querySelector(`input[name=mode][value=${mode}]`).checked = true;
    $('#synth').hidden = mode !== 'fuse';
    renderModels();
    renderSynth();
  } catch (err) {
    if (!/token/i.test(err.message)) toast(`No se pudo conectar: ${err.message}`);
  }
}

$('#composer').addEventListener('submit', send);
$('#input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    $('#composer').requestSubmit();
  }
});
for (const radio of document.querySelectorAll('input[name=mode]')) {
  radio.addEventListener('change', () => {
    localStorage.setItem(MODE_KEY, currentMode());
    $('#synth').hidden = currentMode() !== 'fuse';
  });
}
$('#models').addEventListener('change', writeSelection);
$('#btn-clear').addEventListener('click', () => {
  state.history = [];
  $('#chat').replaceChildren();
});
$('#btn-settings').addEventListener('click', async () => {
  try {
    await loadSettingsForm();
    openDialog($('#settings'));
  } catch (err) {
    toast(err.message);
  }
});
$('#btn-close-settings').addEventListener('click', () => $('#settings').close());
$('#settings-form').addEventListener('submit', saveSettings);
$('#login-form').addEventListener('submit', (event) => {
  event.preventDefault();
  state.token = $('#login-token').value.trim();
  localStorage.setItem(TOKEN_KEY, state.token);
  $('#login').close();
  init();
});

let localTimer = null;

function fmtGB(bytes) {
  return bytes ? `${(bytes / 1e9).toFixed(1)} GB` : '';
}

async function renderLocal() {
  const [runtime, models] = await Promise.all([api('/api/runtime'), api('/api/models')]);
  const status = $('#ollama-status');
  if (!runtime.ollama.running) {
    const hint = runtime.ollamaInstalled ? 'Ollama está instalado pero no responde.' : 'Ollama no está instalado.';
    status.replaceChildren(
      el('span', { text: `${hint} ` }),
      el('button', {
        type: 'button',
        class: 'ghost',
        text: runtime.ollamaInstalled ? 'Iniciar Ollama' : 'Instalar Ollama',
        on: {
          click: async () => {
            try {
              const r = await api('/api/runtime/setup', { method: 'POST', body: {} });
              toast(r.message);
              setTimeout(() => renderLocal().catch(() => {}), 4000);
            } catch (err) {
              toast(err.message);
            }
          },
        },
      }),
    );
  } else {
    status.textContent = `Ollama activo · ${runtime.ollama.models.length} modelo(s) instalados · ${runtime.platform.isAndroid ? 'Android' : runtime.platform.os}`;
  }

  const installed = new Set(runtime.ollama.models.map((m) => m.name));
  const jobs = new Map(models.jobs.map((j) => [j.name, j]));
  const list = $('#catalog-list');
  list.replaceChildren();
  for (const m of models.catalog) {
    const job = jobs.get(m.id);
    const isInstalled = installed.has(m.id) || installed.has(`${m.id}:latest`);
    const busy = job && (job.status === 'queued' || job.status === 'downloading');
    const action = isInstalled
      ? el('button', {
          type: 'button',
          class: 'ghost',
          text: 'Borrar',
          on: {
            click: async () => {
              if (!confirm(`¿Borrar ${m.id} del equipo?`)) return;
              try {
                await api('/api/models', { method: 'DELETE', body: { name: m.id } });
                renderLocal().catch(() => {});
              } catch (err) {
                toast(err.message);
              }
            },
          },
        })
      : el('button', {
          type: 'button',
          disabled: Boolean(busy) || !runtime.ollama.running,
          text: busy ? 'Descargando…' : 'Descargar',
          on: {
            click: async () => {
              try {
                await api('/api/models/pull', { body: { model: m.id } });
                startPolling();
              } catch (err) {
                toast(err.message);
              }
            },
          },
        });
    const progress = job && job.status !== 'done' && job.status !== 'queued'
      ? el('div', { class: 'progress' }, [el('span', { style: `width:${job.percent || 0}%` })])
      : null;
    const detail = job && job.status === 'error' ? el('small', { class: 'error', text: job.error }) : null;
    list.append(
      el('div', { class: 'catalog-row' }, [
        el('div', { class: 'info' }, [
          el('strong', { text: m.name }),
          el('small', { text: `${m.id} · ~${m.sizeGB} GB · ${m.ramGB} GB RAM · ${m.description}` }),
          ...(progress ? [progress] : []),
          ...(detail ? [detail] : []),
        ]),
        isInstalled ? el('span', { class: 'badge ok', text: 'instalado' }) : el('span', { class: 'badge', text: job?.status === 'queued' ? 'en cola' : '' }),
        action,
      ]),
    );
  }
  stopPollingIfIdle(models.jobs);
}

async function pullPack(pack) {
  try {
    await api('/api/models/pull', { body: { pack } });
    toast('Descarga en cola. Puedes cerrar esta ventana; se sigue en segundo plano.');
    startPolling();
  } catch (err) {
    toast(err.message);
  }
}

function startPolling() {
  if (localTimer) return;
  localTimer = setInterval(() => {
    renderLocal().catch(() => {});
  }, 2000);
}

function stopPollingIfIdle(jobList) {
  const active = jobList.some((j) => j.status === 'queued' || j.status === 'downloading');
  if (!active && localTimer) {
    clearInterval(localTimer);
    localTimer = null;
  }
}

$('#btn-local').addEventListener('click', async () => {
  try {
    await renderLocal();
    openDialog($('#local-models'));
  } catch (err) {
    toast(err.message);
  }
});
$('#btn-pack-std').addEventListener('click', () => pullPack('standard'));
$('#btn-pack-light').addEventListener('click', () => pullPack('light'));
$('#custom-pull-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('#custom-pull-name').value.trim();
  if (!name) return;
  try {
    await api('/api/models/pull', { body: { model: name } });
    $('#custom-pull-name').value = '';
    startPolling();
  } catch (err) {
    toast(err.message);
  }
});
$('#btn-refresh-local').addEventListener('click', () => renderLocal().catch((err) => toast(err.message)));
$('#btn-close-local').addEventListener('click', () => {
  $('#local-models').close();
  clearInterval(localTimer);
  localTimer = null;
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

init();
