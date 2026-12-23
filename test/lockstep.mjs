// The gates and the instruction-level model must agree on every register after every instruction,
// first on the real program and then on random programs.
import assert from 'node:assert';
import fs from 'node:fs';
import { buildCPU } from '../src/hdl/cpu.js';
import { assemble } from '../src/asm/assembler.js';
import { Sim, buildROM, FONT, TEXT, PAGE } from '../src/sim/engine.js';
import { Recording } from '../src/sim/record.js';
import { ISA } from './isa.mjs';
import { testFont } from './font5x7.mjs';

const cpu = buildCPU();
const program = assemble(fs.readFileSync(new URL('../firmware/typeset.asm', import.meta.url), 'utf8'), { FONT, TEXT, PAGE });
export function compare(rom, ticks, label) {
  const sim = new Sim(cpu, { lanes: 1, record: 1, recTicks: ticks, logCap: ticks });
  sim.reset(rom); sim.clearFaults(); sim.ignoreLanes(1);
  sim.run(ticks);
  const rec = new Recording(sim.record(), 1, 0), isa = new ISA(rom);
  let n = 0;
  for (let t = 0; t < sim.tick; t++) {
    if (rec.phase(t)) continue; // start of an instruction
    assert.equal(rec.pc(t), isa.pc, `${label}: pc at tick ${t}`);
    for (let k = 1; k < 8; k++) assert.equal(rec.reg(t, k), isa.r[k], `${label}: r${k} at tick ${t}, pc ${isa.pc}`);
    isa.step(); n++;
    if (isa.halted) break;
  }
  const log = sim.log(0), w = isa.writes;
  const m = Math.min(w.length, log.length / 2 | 0);
  assert.ok(Math.abs(w.length - log.length / 2) <= 1, `${label}: ${w.length} writes vs ${log.length / 2}`);
  for (let i = 0; i < m; i++) assert.equal(log[i * 2 + 1], (w[i][0] << 16 | w[i][1]) >>> 0, `${label}: write ${i}`);
  return { n, ticks: sim.tick, isa, sim };
}
const text = 'Every letter on this page was placed by a machine made of gates.\nBreak one, and read what it writes next.';
const rom = buildROM({ program, font: testFont(), codes: [...text].map(c => c.charCodeAt(0)), widthWords: 14 });
const a = compare(rom, 120000, 'typesetter');
assert.ok(a.isa.halted, 'typesetter halts');
let seed = 1; const rnd = n => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x12345 | 0; seed ^= seed >>> 13; return (seed >>> 0) % n; };
let total = 0;
for (let k = 0; k < 24; k++) {
  const r = new Uint16Array(0x4000);
  for (let i = 0; i < r.length; i++) { let w = rnd(65536); if ((w >> 12) === 11) w &= 0x0fff; r[i] = w; }
  total += compare(r, 12000, `random program ${k}`).n;
}
console.log(`lockstep: ${cpu.G} gates + ${cpu.F} flip-flops; typesetter ${a.n} instructions, ${total} random instructions, all registers and writes agree`);
if (process.argv[2] === 'show') { const p = a.isa.ram; for (let y = 0; y < 64; y += 2) { let s = ''; for (let x = 0; x < 224; x++) { const g = yy => p[yy * 14 + (x >> 4)] >> (15 - (x & 15)) & 1; s += ' ▀▄█'[g(y) | g(y + 1) << 1]; } console.log(s); } }
