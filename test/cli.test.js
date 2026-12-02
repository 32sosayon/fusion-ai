'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

for (const host of ['127.0.0.1', '::1']) {
  test(`la CLI anuncia una URL usable con --host ${host} --port 0`, { timeout: 10_000 }, async (t) => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fusion-ai-test cli '));
    const child = spawn(process.execPath, [path.join(__dirname, '../bin/fusion-ai.js'),
      '--host', host, '--port', '0', '--data-dir', dataDir], { stdio: ['ignore', 'pipe', 'pipe'] });
    const closed = once(child, 'close');
    t.after(async () => {
      child.kill();
      await closed;
      fs.rmSync(dataDir, { recursive: true, force: true });
    });

    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    let stdout = '';
    const reported = new Promise((resolve) => {
      child.stdout.setEncoding('utf8').on('data', (chunk) => {
        stdout += chunk;
        const match = stdout.match(/Este equipo: (http:\/\/[^\s]+)\r?\n/);
        if (match) resolve(match[1]);
      });
    });
    const url = await Promise.race([reported, closed.then(() => null)]);
    if (!url && host === '::1' && /EADDRNOTAVAIL|EAFNOSUPPORT/.test(stderr)) {
      t.skip('IPv6 loopback no disponible');
      return;
    }
    assert.ok(url, stderr || stdout);
    const parsed = new URL(url);
    assert.equal(parsed.hostname, host === '::1' ? '[::1]' : host);
    assert.ok(Number(parsed.port) > 0);
    const response = await new Promise((resolve, reject) => {
      const request = http.get(parsed, { agent: false }, (res) => {
        res.resume();
        res.on('end', () => resolve(res));
        res.on('error', reject);
      });
      request.on('error', reject);
      request.setTimeout(2000, () => request.destroy(new Error('El servidor no respondió')));
    });
    assert.equal(response.statusCode, 200);
    assert.match(response.headers['content-type'], /text\/html/);
  });
}
