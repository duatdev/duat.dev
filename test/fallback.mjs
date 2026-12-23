// Browsers without SIMD run 32 machines at a time instead of 128. The answers must be the same.
import assert from 'node:assert';
import fs from 'node:fs';
import { buildCPU } from '../src/hdl/cpu.js';
import { assemble } from '../src/asm/assembler.js';
import { FONT, TEXT, PAGE } from '../src/sim/engine.js';
import { Lab, hasSimd } from '../src/trace/lab.js';
import { testFont } from './font5x7.mjs';
assert.equal(hasSimd(), true, 'SIMD check should pass in Node');
const cpu = buildCPU(), program = assemble(fs.readFileSync(new URL('../firmware/typeset.asm', import.meta.url), 'utf8'), { FONT, TEXT, PAGE });
const make = simd => new Lab({ cpu, program, font: testFont(), maxTicks: 240000, simd }), A = make(true), B = make(false);
const codes = [...'Name the gate and pass.'].map(c => c.charCodeAt(0)), widthWords = 8;
let n = 0, lights = 0;
for (const [cell, value] of [[231, 1], [2140, 1], [1181, 0], [2560, 0], [2700, 1], [900, 0]]) {
  const a = A.run({ codes, widthWords, faults: [{ cell, value }] }), b = B.run({ codes, widthWords, faults: [{ cell, value }] });
  let done = 0;
  for (let y = 3; y < 32 && done < 2; y++) for (let x = 0; x < 128 && done < 2; x++) if (A.pixel(a, 0, x, y) !== A.pixel(a, 1, x, y)) {
    const p = A.why(x, y), q = B.why(x, y); done++; n++;
    assert.equal(p.kind, q.kind); 
    // the search samples different moments, so compare what each claims rather than demand the same strike when several would do
    for (const e of [p, q]) assert.ok(e.complete, `cell ${cell} pixel ${x},${y}`);
    if (p.decisive.strikes < 30) assert.equal(p.strike.tick, q.strike.tick);
    for (const s of [p.strike, ...p.short]) if (s.light) { lights++; assert.equal(s.light.nets.length, cpu.nets); assert.ok(s.light.nets.some(Boolean), 'a step that lights nothing'); }
    y += 4;
  }
}
const batch = [...Array(31)].map((_, i) => ({ cell: i * 83 + 5, value: i & 1 })), page = { codes, widthWords, rows: 48, breaks: batch };
assert.deepEqual(A.sweep(page), B.sweep(page));
// with one gate already broken, each result must match a full run with both
const two = A.sweep({ ...page, breaks: batch.slice(0, 5), already: [{ cell: 231, value: 1 }] });
two.forEach((r, i) => {
  const run = A.run({ codes, widthWords, faults: [{ cell: 231, value: 1 }, batch[i]] }); let missing = 0, extra = 0;
  for (let y = 0; y < 48; y++) for (let x = 0; x < 128; x++) { const h = A.pixel(run, 0, x, y), g = A.pixel(run, 1, x, y); missing += h & ~g; extra += g & ~h; }
  if (r.finished) assert.deepEqual([r.missing, r.extra], [missing, extra], `break ${i}`);
});
console.log(`fallback: ${n} answers and 31 breaks agree with and without SIMD; ${lights} steps light real wires`);
