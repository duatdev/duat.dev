// A tiny static server for local work: node tools/serve.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.asm': 'text/plain; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
// With `pages`, files are compressed and cached the way GitHub Pages does it, so load times mean something.
export function serve(port = 0, { pages = false } = {}) {
  const s = http.createServer((q, r) => {
    let p = path.normalize(path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
    if (!p.startsWith(root)) { r.writeHead(403).end(); return; }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    fs.readFile(p, (e, d) => { if (e) { r.writeHead(404).end('not found'); return; } const head = { 'content-type': types[path.extname(p)] || 'application/octet-stream', 'cache-control': pages ? 'max-age=600' : 'no-store' };
      if (pages && path.extname(p) !== '.woff2' && path.extname(p) !== '.png') { d = zlib.gzipSync(d); head['content-encoding'] = 'gzip'; }
      r.writeHead(200, head); r.end(d);
    });
  });
  return new Promise(res => s.listen(port, '127.0.0.1', () => res({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) serve(+(process.argv[2] || 4173)).then(s => console.log(s.url));
