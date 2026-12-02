'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '../src/public/turn-export.js'));
const loadReport = () => import('data:text/javascript;base64,' + src.toString('base64'));

test('export includes prompt, fused answer, each source and its timing', async () => {
  const { createTurnExport } = await loadReport();
  const report = createTurnExport('¿Qué diseño elijo?', {
    fused: { provider:'x', model:'síntesis', ms:300, ok:true, text:'Ambas coinciden.' },
    results: [{ provider:'y', model:'m-uno', ms:42, ok:true, text:'Diseño A.' }],
  }, id => ({ x:'Local', y:'Nube' }[id]));
  assert.match(report, /¿Qué diseño elijo/);
  assert.match(report, /Local · síntesis[\s\S]*Ambas coinciden/);
  assert.match(report, /Nube · m-uno[\s\S]*Tiempo: 0.04 s[\s\S]*Diseño A/);
});

test('export excludes upstream failure payloads and local settings', async () => {
  const { createTurnExport } = await loadReport();
  const report = createTurnExport('Hola', { secret:'private-config', results: [
    { provider:'error', model:'mock\nname', ok:false, error:'private-upstream-detail' },
  ] });
  assert.match(report, /mock name/);
  assert.match(report, /Sin respuesta disponible/);
  assert.doesNotMatch(report, /private/);
});
