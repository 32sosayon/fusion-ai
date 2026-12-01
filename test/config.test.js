'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig, saveConfig } = require('../src/config');

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-ai-cfg-'));
  return path.join(dir, 'config.json');
}

test('sin archivo, la configuración está vacía', () => {
  const cfg = loadConfig(tmpFile());
  assert.deepEqual(cfg, { keys: {}, baseUrls: {} });
});

test('guardar y volver a cargar conserva claves y URLs', () => {
  const file = tmpFile();
  saveConfig(file, { keys: { openai: 'sk-1234567890' }, baseUrls: { ollama: 'http://127.0.0.1:11434/v1' } });
  const back = loadConfig(file);
  assert.equal(back.keys.openai, 'sk-1234567890');
  assert.equal(back.baseUrls.ollama, 'http://127.0.0.1:11434/v1');
  assert.equal(fs.existsSync(`${file}.tmp`), false, 'no deja archivos temporales');
});

test('descarta valores que no son texto', () => {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({ keys: { a: 'ok', b: 5, c: '' }, baseUrls: null }));
  assert.deepEqual(loadConfig(file), { keys: { a: 'ok' }, baseUrls: {} });
});

test('un archivo dañado produce error claro en vez de sobrescribirse', () => {
  const file = tmpFile();
  fs.writeFileSync(file, '{ esto no es json');
  assert.throws(() => loadConfig(file), /dañado/);
});
