/** Only displayed conversation text is exported; this module has no storage or network access. */
export function createTurnExport(prompt, turn, lookup = String) {
  const heading = (text) => String(text ?? '').replace(/[\r\n\t]+/gu, ' ').trim();
  const lines = ['Fusion AI | Comparación de modelos', '', 'Pregunta:', String(prompt ?? ''), ''];
  const article = (result, label) => {
    lines.push(label, `${heading(lookup(result.provider))} · ${heading(result.model)}`);
    if (Number.isFinite(result.ms) && result.ms >= 0) lines.push(`Tiempo: ${(result.ms / 1000).toFixed(2)} s`);
    // Failures may contain upstream implementation details; keep the status, not its payload.
    lines.push('', result.ok ? String(result.text ?? '') : 'Sin respuesta disponible.', '');
  };
  if (turn?.fused) article(turn.fused, 'Respuesta fusionada');
  for (const [i, result] of (turn?.results ?? []).entries()) article(result, `Modelo ${i + 1}`);
  return lines.join('\n');
}
