// Every gate, on both shapes of the page: shut on a healthy machine however long it runs and however often one knocks, open by its own
// solution with its own tool, and by no other lamp than the ones listed here. Run as: node test/gates.mjs [part parts]
import assert from 'node:assert';
import fs from 'node:fs';
import { buildCPU } from '../src/hdl/cpu.js';
import { GATES } from '../src/game/gates.js';
import { compile, SHAPES } from '../src/game/rom.js';
import { Keeper } from '../src/game/keeper.js';
import { ISA } from './isa.mjs';
const [part = 0, parts = 1] = process.argv.slice(2).map(Number), cpu = buildCPU(), program = compile(fs.readFileSync(new URL('../firmware/gates.asm', import.meta.url), 'utf8')), K = new Keeper(cpu, program);
const EASY = { lamp: 16, name: 1, wall: 2, guards: 2, noise: 1, breath: 0, tongues: 0, bolt: 1, heart: 0, eyes: 0, knocks: 0, scales: 0 }; // lamps that open the gate with one break, where time first stops
assert.equal(program.labels.deny, 330); assert.equal(program.labels.hall, 331);  // the Wall's hints name them
const settle = r => { for (let i = 0; i < r; i++) if (!K.past(K.L.main, K.round * 3)) return false; return true; }, whole = () => K.dots().every((v, i) => v === K.right()[i]);
const flip = l => K.reg(l.reg) >> l.bit & 1 ^ 1, jobs = Object.keys(SHAPES).flatMap(kind => GATES.map((g, n) => [kind, g, n])).filter((_, i) => i % parts === part), said = [];
for (const [kind, g, n] of jobs) {
  const name = `${g.id} ${kind}`; K.load(g, n, kind); const d = K.page.door;
  assert.ok(settle(3) && whole() && !K.isOpen() && K.bolt === 0, `${name} is not shut and whole when healthy`);
  K.press(d.x + d.w / 2, d.y + d.h / 2); assert.ok(settle(3) && !K.isOpen() && !K.gone && whole(), `${name} opens to a knock`); assert.equal(K.note('knocks'), 1);
  const beats = K.look(); assert.ok(beats.ok, name); const at = K.stopAt(beats), fault = (cell, value) => K.break([{ cell, value }]);
  let opens = 0; for (const [j, l] of K.page.lamps.entries()) { K.restore(beats[at].at); fault(K.lampCells[j], flip(l)); if (g.tool === 'hold') { K.run(1); K.break([]); } settle(4); if (K.isOpen()) opens++; K.break([]); }
  assert.equal(opens, EASY[g.id], `${name}: ${opens} lamps open it at once`);
  // the site's own solution
  K.restore(beats[at].at); const pins = []; let now = beats;
  for (const s of g.solve) { const f = K.find(now, s); assert.ok(f.i >= 0 && f.cell !== undefined, name); K.restore(now[f.i].at); const v = f.value ?? flip(K.page.lamps[f.j]);
    if (g.tool === 'hold') { fault(f.cell, v); K.run(1); K.break([]); } else { pins.push({ cell: f.cell, value: v }); K.break(pins); } settle(4); if (g.tool === 'under') { assert.ok(K.bolt === 1, `${name}: the bolt is not drawn back`); K.break([]); settle(3); }
    if (!K.isOpen()) { now = K.look(); assert.ok(now.ok, `${name}: lost on the way`); } }
  assert.ok(K.isOpen(), `${name}: its own solution does not open it`);
  K.press(d.x + 9, d.y + 9); settle(3); assert.equal(K.gone, 1, `${name}: one cannot go in`); K.break([]);
  said.push(name);
}
// The program does on the gates what the instruction set says it does.
for (const [kind, g, n] of jobs) {
  K.load(g, n, kind); K.restore(K.begin); const ref = new ISA(K.live.rom.slice()); ref.ram.set(K.live.ram);
  for (let i = 0; i < 40000; i++) { K.run(2); ref.step(); ref.writes.length = 0; if (K.live.word(0) !== ref.pc) assert.fail(`${g.id} ${kind}: step ${i} goes to ${K.live.word(0)}, not ${ref.pc}`); }
  assert.deepEqual(K.live.ram, ref.ram); for (let r = 1; r < 8; r++) assert.equal(K.live.word(1 + r), ref.r[r]);
}
console.log(`gates: ${said.length} pages agree with the instruction set over 40000 steps, shut when healthy, each opened by its own solution (${said.map(s => s.split(' ')[0]).slice(0, 12).join(', ')})`);
