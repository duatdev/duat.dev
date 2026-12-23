// Print answers in the terminal: node tools/why.mjs "text" widthWords cell value [x y]
import fs from 'node:fs';
import { buildCPU } from '../src/hdl/cpu.js';
import { assemble } from '../src/asm/assembler.js';
import { FONT, TEXT, PAGE } from '../src/sim/engine.js';
import { Lab } from '../src/trace/lab.js';
import { Teller } from '../src/trace/say.js';
import { buildFont } from '../src/font/glyphs.js';
const cpu = buildCPU(), program = assemble(fs.readFileSync(new URL('../firmware/typeset.asm', import.meta.url), 'utf8'), { FONT, TEXT, PAGE });
const [text, W, cell, value, px, py] = process.argv.slice(2), lab = new Lab({ cpu, program, font: buildFont(), maxTicks: 240000 }), teller = new Teller({ cpu, program });
const run = lab.run({ codes: [...text].map(c => c.charCodeAt(0)), widthWords: +W, faults: cell === '-' ? [] : [{ cell: +cell, value: +value }] });
const words = +W, last = run.faults.length ? 1 : 0, wrong = [];
let rows = 0; for (let y = 0; y < 128; y++) for (let x = 0; x < words * 16; x++) { const h = lab.pixel(run, 0, x, y), b = lab.pixel(run, last, x, y); if (h | b) rows = y + 1; if (h !== b) wrong.push([x, y, b]); }
const show = lane => { for (let y = 0; y < rows; y += 2) { let s = ''; for (let x = 0; x < words * 16; x++) { const g = yy => lab.pixel(run, lane, x, yy); s += ' ▀▄█'[g(y) | g(y + 1) << 1]; } console.log('  ' + s.trimEnd()); } };
show(last);
const picks = px ? [[+px, +py]] : [1, 0].flatMap(k => { const c = wrong.filter(w => w[2] === k); return c.length ? [c[c.length >> 1]] : []; });
for (const [x, y] of picks) {
  const a = teller.tell(lab.why(x, y), run);
  console.log(`\nWhy is dot (${x}, ${y}) like this?  ${a.title}`);
  const strip = v => v === null ? '(nothing)' : v.toString(2).padStart(16, '0').replace(/0/g, '·').replace(/1/g, '█');
  a.steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.say}${s.path ? `  [through ${s.path.length} gates]` : ''}${s.bits === undefined ? '' : Array.isArray(s.bits) ? `\n       should be ${strip(s.bits[0])}\n       was       ${strip(s.bits[1])}` : `\n       ${strip(s.bits)}`}`));
  (a.tests || []).forEach(t => console.log(`  - ${t}`));
}
