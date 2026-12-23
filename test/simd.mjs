// The 128-wide simulator must match the scalar one, machine by machine, including broken ones.
import assert from 'node:assert';
import fs from 'node:fs';
import { buildCPU } from '../src/hdl/cpu.js';
import { assemble } from '../src/asm/assembler.js';
import { Sim, buildROM, FONT, TEXT, PAGE } from '../src/sim/engine.js';
import { testFont } from './font5x7.mjs';
const cpu = buildCPU(), program = assemble(fs.readFileSync(new URL('../firmware/typeset.asm', import.meta.url), 'utf8'), { FONT, TEXT, PAGE });
const text = 'Break one gate, and read what it writes next.';
const rom = buildROM({ program, font: testFont(), codes: [...text].map(c => c.charCodeAt(0)), widthWords: 12 });
const cells = [...Array(127)].map((_, i) => (i * 53 + 11) % (cpu.G + cpu.F)), T = 30000, words = 12 * 64;
let t = performance.now();
const s = new Sim(cpu, { simd: true, faultCells: cells });
const compile = performance.now() - t;
s.reset(rom); s.clearFaults(); s.ignoreLanes(1);
s.run(100000); const healthy = s.tick; assert.ok(s.stopped(0));
s.reset(rom); s.clearFaults(); s.ignoreLanes(128); cells.forEach((_, j) => s.setFault(j, j + 1, j & 1));
s.u32[12] &= ~1; s.u32[12] = 0xfffffffe; // wait for the healthy one only
s.ignoreLanes(128);
let done = 0; t = performance.now(); while (done < T) { done += s.run(T - done); } const ms = performance.now() - t;
let bad = 0;
for (let j = 0; j < 127; j += 9) {
  const one = new Sim(cpu, { lanes: 2, faultCells: [cells[j]] });
  one.reset(rom); one.clearFaults(); one.ignoreLanes(0); one.setFault(0, 1, j & 1);
  let d = 0; while (d < T) d += one.run(T - d);
  assert.deepEqual([...one.page(1, words)], [...s.page(j + 1, words)], `cell ${cells[j]} stuck at ${j & 1}`);
  assert.deepEqual([...one.page(0, words)], [...s.page(0, words)], 'healthy');
  if (one.page(1, words).some((w, i) => w !== one.page(0, words)[i])) bad++;
}
console.log(`simd: matches scalar on 15 machines (${bad} visibly damaged); compile ${compile.toFixed(0)} ms, ${(T / ms).toFixed(0)}k ticks/s with memory and 127 broken gates; healthy page ${healthy} ticks`);
