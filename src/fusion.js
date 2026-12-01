'use strict';

/**
 * Modo comparar: envía la misma conversación a varios modelos en paralelo.
 * Modo fusionar: además, un modelo elegido sintetiza una única respuesta final.
 */

const MAX_TARGETS = 5;
const MAX_ANSWER_CHARS = 8000;

const SYNTH_SYSTEM = [
  'Eres el sintetizador de un panel de modelos de IA.',
  'Recibirás la pregunta del usuario y las respuestas de varios modelos.',
  'Escribe UNA sola respuesta final: conserva lo correcto, corrige errores evidentes,',
  'elimina repeticiones y di brevemente si los modelos se contradicen en algo importante.',
  'No describas este proceso. Responde en el mismo idioma que la pregunta.',
].join(' ');

function safeMessage(err) {
  return err && err.message ? String(err.message).slice(0, 400) : 'Error desconocido';
}

async function runOne(target, messages, deps) {
  const started = Date.now();
  try {
    const text = await deps.call({
      id: target.provider,
      model: target.model,
      messages,
      apiKey: deps.resolveKey(target.provider),
      baseUrl: deps.resolveBaseUrl(target.provider),
    });
    return { provider: target.provider, model: target.model, ok: true, text, ms: Date.now() - started };
  } catch (err) {
    return { provider: target.provider, model: target.model, ok: false, error: safeMessage(err), ms: Date.now() - started };
  }
}

function runTargets({ targets, messages, call, resolveKey, resolveBaseUrl }) {
  const deps = { call, resolveKey, resolveBaseUrl };
  return Promise.all(targets.slice(0, MAX_TARGETS).map((t) => runOne(t, messages, deps)));
}

async function synthesize({ messages, results, synthesizer, call, resolveKey, resolveBaseUrl }) {
  const deps = { call, resolveKey, resolveBaseUrl };
  const question = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const answers = results.filter((r) => r.ok);
  if (answers.length === 0) {
    return {
      provider: synthesizer.provider,
      model: synthesizer.model,
      ok: false,
      error: 'Ningún modelo respondió; no hay nada que fusionar.',
      ms: 0,
    };
  }
  const body = answers
    .map((r, i) => {
      const text = r.text.length > MAX_ANSWER_CHARS ? `${r.text.slice(0, MAX_ANSWER_CHARS)}…` : r.text;
      return `### Respuesta ${i + 1} (${r.provider} · ${r.model})\n${text}`;
    })
    .join('\n\n');
  const prompt = [
    { role: 'system', content: SYNTH_SYSTEM },
    { role: 'user', content: `Pregunta del usuario:\n${question}\n\nRespuestas de los modelos:\n\n${body}` },
  ];
  return runOne(synthesizer, prompt, deps);
}

module.exports = { MAX_TARGETS, runTargets, synthesize };
