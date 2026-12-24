// The fast simulator must do exactly what the recording one does, tick for tick, on whole and broken machines.
// node test/live.mjs [part] [parts] [how many]    With "all", every possible single break.
import assert from 'node:assert';
import fs from 'node:fs';
import { buildCPU } from '../src/hdl/cpu.js';
import { assemble } from '../src/asm/assembler.js';
import { Sim, buildROM, FONT, TEXT, PAGE } from '../src/sim/engine.js';
import { Live } from '../src/sim/live.js';
import { testFont } from './font5x7.mjs';
const [part = 0, parts = 1, many = 60] = process.argv.slice(2), cpu = buildCPU(), N = cpu.G + cpu.F;
const program = assemble(fs.readFileSync(new URL('../firmware/typeset.asm', import.meta.url), 'utf8'), { FONT, TEXT, PAGE });
const rom = buildROM({ program, font: testFont(), codes: [...'Break one gate, and read what it writes next.'].map(c => c.charCodeAt(0)), widthWords: 12 });
let seed = 20261224; const rnd = n => { seed = seed * 1664525 + 1013904223 >>> 0; return seed / 4294967296 * n | 0; };
let list = many === 'all'
  ? Array.from({ length: N * 2 }, (_, i) => [{ cell: i >> 1, value: i & 1 }])
  : [[], ...Array.from({ length: +many - 1 }, (_, i) => [...new Set([rnd(N), ...(i % 4 ? [] : [rnd(N)]), ...(i % 16 ? [] : [rnd(N), rnd(N), rnd(N)])])].map(cell => ({ cell, value: rnd(2) })))];
// the phase wire and the program counter are where shortcuts are most likely to go wrong
if (many !== 'all') for (const cell of [cpu.G, cpu.G + 15, cpu.G + 16, cpu.G + 31, cpu.G + 32, cpu.G + 33]) for (const value of [0, 1]) list.push([{ cell, value }]);
list = list.filter((_, i) => i % parts === +part);
const stateOf = s => cpu.cells.slice(cpu.G).map(x => s.u32[(s.faultCells.includes(x.id) ? s.L.RAW + (x.id - cpu.G) * s.L.S : s.L.NET + x.o * s.L.S) >> 2] & 1).join('');
const steps = [1, 1, 5, 83, 910, 7000, 13000];
let make = 0, fast = 0, slow = 0, ticks = 0;
for (const faults of list) {
  const a = new Sim(cpu, { lanes: 1, faultCells: faults.map(f => f.cell) });
  a.reset(rom); a.clearFaults(); faults.forEach((f, j) => a.setFault(j, 0, f.value)); a.u32[12] = 0;
  let t = performance.now(); const b = new Live(cpu, rom, faults); make += performance.now() - t;
  for (const step of steps) {
    t = performance.now(); let d = 0; while (d < step && !(d && a.stopped(0))) d += a.run(step - d); slow += performance.now() - t;
    t = performance.now(); b.run(step); fast += performance.now() - t; ticks += step;
    assert.equal(b.bits.join(''), stateOf(a), `flip-flops differ with ${JSON.stringify(faults)}`);
  }
  assert.ok(Buffer.compare(Buffer.from(a.page(0, 0x4000).slice().buffer), Buffer.from(b.ram.slice().buffer)) === 0, `memory differs with ${JSON.stringify(faults)}`);
}
// Breaking, mending and moving a machine half way through its work
const whole = new Live(cpu, rom), moved = new Live(cpu, rom); whole.run(9000); moved.run(4000);
const other = new Live(cpu, rom, [{ cell: 500, value: 1 }]); other.ram.set(moved.ram); other.bits = moved.bits; other.break([]); other.run(5000);
assert.equal(other.bits.join(''), whole.bits.join('')); assert.deepEqual(other.ram, whole.ram);
console.log(`live: ${list.length} machines match the recording simulator over ${steps.reduce((x, y) => x + y)} ticks each; ${(make / list.length).toFixed(0)} ms to make one, ${(ticks / fast / 1000).toFixed(1)}M ticks/s against ${(ticks / slow / 1000).toFixed(2)}M`);
// Stopping in front of an instruction must not change anything: the same run in many pieces ends in the same place.
const at = program.labels.draw, pieces = new Live(cpu, rom), straight = new Live(cpu, rom); let done = 0, stops = 0; pieces.stop = at; straight.run(16000);
while (done < 16000) { done += pieces.run(16000 - done); if (done < 16000) { assert.equal(pieces.word(0), at); assert.equal(pieces.phase, 0); stops++; } }
assert.ok(stops > 40); assert.equal(pieces.bits.join(''), straight.bits.join('')); assert.deepEqual(pieces.ram, straight.ram);
