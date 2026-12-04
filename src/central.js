'use strict';

const CENTRAL_MODEL = '32-sosayon';
const MAX_INPUT = 1200;
const MAX_RESPONSE = 64 * 1024;
const KEY_FORMAT = /^[A-Za-z0-9._~+/=-]{16,240}$/;
const LOCAL_ORIGIN = /^http:\/\/127\.0\.0\.1:(\d{1,5})(?:\/v1)?\/?$/;
const HTTPS_ORIGIN = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?:\/v1)?\/?$/i;

class CentralProviderError extends Error {
  constructor(message) {
    super('32 Sosayon Central: ' + message);
    this.name = 'CentralProviderError';
  }
}

function centralOrigin(raw) {
  if (typeof raw !== 'string' || raw.length > 240 || /\s/.test(raw)) return null;
  const localMatch = LOCAL_ORIGIN.exec(raw);
  if (localMatch && Number(localMatch[1]) >= 1024 && Number(localMatch[1]) <= 65535) {
    return { root: 'http://127.0.0.1:' + Number(localMatch[1]) + '/v1', local: true };
  }
  if (!HTTPS_ORIGIN.test(raw) || /[\r\n]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.hostname.endsWith('.instabox.tech')) return null;
    return { root: parsed.origin + '/v1', local: false };
  } catch {
    return null;
  }
}

function centralSettings(env) {
  const target = centralOrigin(env?.FUSION_CENTRAL_URL);
  const key = env?.FUSION_CENTRAL_KEY ?? '';
  const validKey = typeof key === 'string' && KEY_FORMAT.test(key);
  const ready = !!target && (validKey || (target.local && key === ''));
  return { baseUrl: ready ? target.root : '', key: ready && validKey ? key : '', local: target?.local ?? false, ready };
}

async function responseJson(response) {
  if (response.status !== 200) {
    if (response.body) await response.body.cancel().catch(() => {});
    throw new CentralProviderError('HTTP ' + response.status + '. No se reintentó ni se usó otro modelo.');
  }
  if (Number(response.headers.get('content-length')) > MAX_RESPONSE) {
    if (response.body) await response.body.cancel().catch(() => {});
    throw new CentralProviderError('La respuesta excedió el tamaño permitido.');
  }
  try {
    if (!response.body) throw Error();
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > MAX_RESPONSE) throw Error();
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new CentralProviderError('La respuesta no era JSON válido dentro del tamaño permitido.');
  }
}

async function centralChat({ model, messages, apiKey, baseUrl, fetchImpl, signal }) {
  if (model !== CENTRAL_MODEL) throw new CentralProviderError('Solo admite el modelo 32-sosayon.');
  const target = centralOrigin(baseUrl);
  if (!target) throw new CentralProviderError('Configura una URL propia válida en el servidor de Fusion AI.');
  if (typeof apiKey !== 'string' || (apiKey !== '' && !KEY_FORMAT.test(apiKey)) || (!target.local && !apiKey)) {
    throw new CentralProviderError('El acceso HTTPS requiere su clave privada de Central.');
  }
  const latest = messages.at(-1);
  if (!latest || latest.role !== 'user' || !latest.content.trim() || latest.content.length > MAX_INPUT) {
    throw new CentralProviderError('El último turno debe ser un pedido de texto de hasta ' + MAX_INPUT + ' caracteres.');
  }
  const headers = { accept: 'application/json' };
  if (apiKey) headers.authorization = 'Bearer ' + apiKey;
  const options = { headers, redirect: 'error', signal };

  if (target.local) {
    try {
      const info = await responseJson(await fetchImpl(target.root + '/models', { ...options, method: 'GET' }));
      if (!Array.isArray(info?.data) || info.data.length !== 1 || info.data[0]?.id !== CENTRAL_MODEL) throw Error();
    } catch {
      throw new CentralProviderError('El servicio local no confirmó el modelo exacto. No se envió el pedido.');
    }
  }

  let answer;
  try {
    const res = await fetchImpl(target.root + '/chat/completions', {
      ...options, method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: CENTRAL_MODEL, messages: [{ role: 'user', content: latest.content }], stream: false, max_tokens: 160,
      }),
    });
    answer = await responseJson(res);
  } catch (err) {
    if (err instanceof CentralProviderError) throw err;
    throw new CentralProviderError('No se pudo confirmar la respuesta. No se reintentó ni se usó otro modelo.');
  }
  if (answer?.model !== CENTRAL_MODEL || (!target.local && answer?.exact_model !== true)) {
    throw new CentralProviderError('El servidor no confirmó el modelo exacto 32-sosayon. No se usó otra ruta.');
  }
  const text = answer?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new CentralProviderError('La respuesta está vacía.');
  if (apiKey && text.includes(apiKey)) throw new CentralProviderError('Se descartó una respuesta que contenía la clave.');
  return text.trim();
}

module.exports = { CENTRAL_MODEL, CentralProviderError, centralOrigin, centralSettings, centralChat };
