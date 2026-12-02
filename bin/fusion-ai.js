#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const os = require('node:os');
const { start } = require('../src/server');
const { DEFAULT_DATA_DIR } = require('../src/config');
const { version } = require('../package.json');

const USAGE = `Fusion AI ${version}

Uso: node bin/fusion-ai.js [opciones]

  --port <n>        Puerto (por defecto 8787; 0 elige uno libre)
  --host <ip>       Dirección donde escuchar (por defecto 127.0.0.1, solo este equipo)
  --lan             Escucha en toda la red local (0.0.0.0) y exige token
  --token <texto>   Token de acceso (o variable FUSION_TOKEN). Obligatorio con --lan
  --data-dir <ruta> Carpeta de configuración (por defecto ~/.fusion-ai)
  -v, --version     Muestra la versión
  -h, --help        Muestra esta ayuda
`;

function parseArgs(argv) {
  const opts = {
    port: 8787,
    host: '127.0.0.1',
    token: process.env.FUSION_TOKEN || '',
    dataDir: DEFAULT_DATA_DIR,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`Falta el valor de ${arg}`);
      i += 1;
      return value;
    };
    switch (arg) {
      case '--port':
        opts.port = Number(next());
        break;
      case '--host':
        opts.host = next();
        break;
      case '--lan':
        opts.host = '0.0.0.0';
        break;
      case '--token':
        opts.token = next();
        break;
      case '--data-dir':
        opts.dataDir = next();
        break;
      case '-v':
      case '--version':
        console.log(version);
        process.exit(0);
        break;
      case '-h':
      case '--help':
        opts.help = true;
        break;
      default:
        throw new Error(`Opción desconocida: ${arg}`);
    }
  }
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) {
    throw new Error('Puerto no válido');
  }
  return opts;
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal) out.push(info.address);
    }
  }
  return out;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(opts.host);
  if (!loopback && !opts.token) {
    opts.token = crypto.randomBytes(12).toString('base64url');
    console.log(`Token de acceso generado: ${opts.token}`);
    console.log('Escríbelo en la pantalla de acceso de los otros dispositivos.');
  }
  const server = await start(opts);
  console.log(`Fusion AI ${version} en marcha`);
  const { address, port } = server.address();
  const localAddress = address === '0.0.0.0' ? '127.0.0.1' : address === '::' ? '::1' : address;
  const urlHost = localAddress.includes(':') ? `[${localAddress}]` : localAddress;
  console.log(`  Este equipo: http://${urlHost}:${port}`);
  if (address === '0.0.0.0') {
    for (const ip of lanAddresses()) console.log(`  En tu red:   http://${ip}:${port}`);
  }
  console.log(`  Configuración: ${opts.dataDir}`);
  console.log('Pulsa Ctrl+C para detener.');

  const stop = () => server.close(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { parseArgs };
