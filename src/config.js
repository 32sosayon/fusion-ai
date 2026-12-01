'use strict';

/** Configuración local: claves y URLs personalizadas. Se guarda en la carpeta del usuario. */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEFAULT_DATA_DIR = process.env.FUSION_AI_HOME || path.join(os.homedir(), '.fusion-ai');

function pickStrings(obj) {
  const out = {};
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) {
      if (typeof v === 'string' && v) out[k] = v;
    }
  }
  return out;
}

function normalize(data) {
  const d = data && typeof data === 'object' ? data : {};
  return { keys: pickStrings(d.keys), baseUrls: pickStrings(d.baseUrls) };
}

function loadConfig(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { keys: {}, baseUrls: {} };
    throw err;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    // No sobrescribimos un archivo dañado en silencio: avisamos.
    throw new Error(`El archivo de configuración está dañado: ${file}`);
  }
  return normalize(data);
}

function saveConfig(file, cfg) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(normalize(cfg), null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = { DEFAULT_DATA_DIR, loadConfig, saveConfig, normalize };
