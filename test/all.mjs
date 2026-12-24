// Runs every suite at the same time. Each one is independent and exits non-zero on failure.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const dir = new URL('.', import.meta.url);
const skip = new Set(['all.mjs', 'isa.mjs', 'font5x7.mjs']);
const files = fs.readdirSync(dir).filter(f => f.endsWith('.mjs') && !skip.has(f));
const jobs = files.flatMap(f => f === 'why.mjs' ? [0, 1, 2, 3, 4].map(p => [f, p, 5, 50]) : f === 'whygates.mjs' ? [0, 1, 2, 3].map(p => [f, p, 4, 14]) : f === 'gates.mjs' ? [0, 1, 2, 3].map(p => [f, p, 4]) : [[f]]);
const run = ([f, ...args]) => new Promise(res => {
  const t = Date.now(), p = spawn(process.execPath, [new URL(f, dir).pathname.replace(/^\/(\w:)/, '$1'), ...args]);
  let o = ''; p.stdout.on('data', d => { o += d; }); p.stderr.on('data', d => { o += d; });
  p.on('close', code => { console.log(`${code ? 'FAIL' : 'ok  '} ${[f, ...args].join(' ')} (${((Date.now() - t) / 1000).toFixed(1)}s)\n     ${o.trim().split('\n').slice(code ? -14 : -3).join('\n     ')}`); res(code); });
});
const codes = await Promise.all(jobs.map(run));
process.exit(codes.some(Boolean) ? 1 : 0);
