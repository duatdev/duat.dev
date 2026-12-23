// The page asks for every module up front, so nothing loads in a chain. This list must match what the code imports.
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
const root = new URL('..', import.meta.url), read = f => fs.readFileSync(new URL(f, root), 'utf8'), seen = new Set();
const walk = f => { if (seen.has(f)) return; seen.add(f); for (const m of read(f).matchAll(/^\s*(?:import|export)[^'"\n]*?from\s*'(\.[^']+)'|import\('(\.[^']+)'\)/gm)) walk(path.posix.join(path.posix.dirname(f), m[1] || m[2])); };
walk('src/ui/app.js'); walk('src/engine/worker.js');
const html = read('index.html'), asked = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]);
assert.deepEqual([...asked, 'src/ui/app.js'].sort(), [...seen].sort());
for (const m of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) assert.ok(fs.existsSync(new URL(m[1], root)), `${m[1]} is missing`);
for (const m of read('src/ui/style.css').matchAll(/url\(['"]?([^'")]+)/g)) if (!m[1].startsWith('data:')) assert.ok(fs.existsSync(new URL(path.posix.join('src/ui', m[1]), root)), `${m[1]} is missing`);
console.log(`files: ${seen.size} modules, all asked for up front, and every file the page names exists`);
