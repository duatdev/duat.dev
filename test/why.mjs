// The claim behind the whole site: every answer to "why?" is true.
//  1. Every inked pixel of a healthy page must trace to the right character, row and column.
//  2. In broken machines, wrong pixels must trace to the broken gate, by a chain of real differences.
import assert from 'node:assert';
import fs from 'node:fs';
import { buildCPU } from '../src/hdl/cpu.js';
import { assemble } from '../src/asm/assembler.js';
import { FONT, TEXT, PAGE } from '../src/sim/engine.js';
import { Lab } from '../src/trace/lab.js';
import { Teller } from '../src/trace/say.js';
import { OPS } from '../src/hdl/cpu.js';
import { testFont } from './font5x7.mjs';

const part = +(process.argv[2] ?? 0), parts = +(process.argv[3] ?? 1), want = +(process.argv[4] ?? 60);
const cpu = buildCPU(), program = assemble(fs.readFileSync(new URL('../firmware/typeset.asm', import.meta.url), 'utf8'), { FONT, TEXT, PAGE });
const font = testFont(), lab = new Lab({ cpu, program, font, maxTicks: 240000 }), teller = new Teller({ cpu, program });
const [text, W] = [
  ['Break one gate, and read what it writes next.', 12],
  ['Knives cut both ways.\n\nSo do wires, it turns out, and quietly.', 14],
  ['A machine that reads itself aloud.', 7],
  ['Incomprehensibilities, unfortunately, exist.', 5],
  ['I am the twelfth hour. Name the gate that failed and pass.', 11],
][part % 5], codes = [...text].map(c => c.charCodeAt(0));
let run = lab.run({ codes, widthWords: W });

// Layout worked out separately from the machine
const place = []; if (part === 0) { let x = 0, y = 0, i = 0; while (i < codes.length) { let e = i, w = 0; while (e < codes.length && codes[e] > 32) w += font[codes[e++] * 16]; if (x && x + w > W * 16) { x = 0; y += 16; } for (; i < e; i++) { place.push({ i, x, y }); x += font[codes[i] * 16]; } if (i < codes.length) { x += 4; i++; } } }
const H = 160; let inked = 0;
if (part === 0) for (let y = 0; y < H; y++) for (let x = 0; x < W * 16; x++) {
  const p = place.find(p => y >= p.y && y < p.y + 15 && x >= p.x && x < p.x + font[codes[p.i] * 16]);
  const on = p ? font[codes[p.i] * 16 + 1 + y - p.y] >> (15 - x + p.x) & 1 : 0;
  assert.equal(lab.pixel(run, 0, x, y), on, `pixel ${x},${y}`);
  if (!on) continue;
  const e = lab.why(x, y), f = e.steps.find(s => s.kind === 'font'), t = e.steps.at(-1);
  assert.equal(t.kind, 'text', `${x},${y} ends at ${t.kind}`); assert.equal(t.index, p.i);
  assert.deepEqual([f.ch, f.row, f.col], [codes[p.i], y - p.y, x - p.x]); inked++;
}

let seed = 77 + part * 1000 + +(process.argv[5] ?? 0); const rnd = n => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ seed >>> 12) >>> 0) % n; };
const odd = {}; let said = 0, swapped = 0; let machines = 0, extra = 0, missing = 0, trapped = 0, doubles = 0, late = 0, luck = 0, broken = 0, right = 0; const fails = [], lens = [], ms = [], bad = [], tried = new Set();
while (machines < want) {
  const cell = rnd(cpu.G + cpu.F), value = rnd(2); if (tried.has(cell * 2 + value)) continue; tried.add(cell * 2 + value);
  const faults = [{ cell, value }]; if (machines % 5 === 4) { faults.push({ cell: rnd(cpu.G + cpu.F), value: rnd(2) }); if (faults[1].cell === cell) continue; }
  run = lab.run({ codes, widthWords: W, faults });
  const wrong = []; for (let y = 0; y < H; y++) for (let x = 0; x < W * 16; x++) if (lab.pixel(run, 0, x, y) !== lab.pixel(run, 1, x, y)) wrong.push([x, y]);
  if (!wrong.length) continue;
  machines++; if (faults.length > 1) doubles++;
  for (const kind of [1, 0]) try {
    const c = wrong.filter(([x, y]) => lab.pixel(run, 1, x, y) === kind); if (!c.length) continue;
    const [x, y] = c[rnd(c.length)], t0 = performance.now(), e = lab.why(x, y); ms.push(performance.now() - t0);
    const id = `${JSON.stringify(faults)} pixel ${x},${y}`;
    const at = ({ log: l }) => { for (let i = l.length - 2; i >= 0; i -= 2) if (l[i + 1] >>> 16 === PAGE + y * W + (x >> 4)) return l[i + 1] >> (15 - (x & 15)) & 1; return 0; };
    if (e.kind === 'trapped') { trapped++; assert.equal(at(e.pair.right), 1 - kind, `${id}: repaired late, comes out right`); assert.equal(at(e.pair.wrong), 1 - kind, id); }
    else {
      kind ? extra++ : missing++; if (e.pair.wrong.rec.stopped(e.pair.ticks - 1) === 0) late++;
      // the experiment repeated: the two machines are identical up to the strike, and only the later repair spoils the pixel
      assert.equal(at(e.pair.right), 1 - kind, `${id}: repaired just before`); assert.equal(at(e.pair.wrong), kind, `${id}: repaired just after`);
    }
    // the gate reached what it corrupted, through wires that really differ
    assert.ok(e.strike.hit.length, `${id}: strike hit nothing`); assert.ok(e.strike.hit.some(h => h.path), `${id}: no gate path`);
    if (!e.complete) { broken++; bad.push([JSON.stringify(faults), x, y, e.kind, e.steps.length]); }
    else if (e.loop?.frozen) { // nothing moves: every tick from here on leaves the damaged machine exactly as it was
      const r = run.broken, z = run.ticks - 1; for (let w = 0; w < 4; w++) assert.equal(r.at(z, w), r.at(z - 1, w), `${id}: not frozen`); assert.equal(r.writing(z), 0, `${id}: frozen but writing`);
    } else {
      const { right: { rec: P }, wrong: { rec: Q } } = e.pair, s = e.strike.tick, first = e.steps[0];
      if (e.viaStrike?.reg) { // the first step reads a register the strike changed
        assert.notEqual(P.reg(s + 1, e.viaStrike.reg), Q.reg(s + 1, e.viaStrike.reg), `${id}: register was not corrupted`);
        assert.ok(e.strike.hit.some(h => h.kind === 'ff' && h.name.startsWith(`r${e.viaStrike.reg}.`)), `${id}: strike did not reach r${e.viaStrike.reg}`);
      } else if (!e.viaStrike) assert.ok(first.tick <= s + 2 || first.otherTick <= s + 2 || first.type === 'derailed', `${id}: chain starts at ${first.tick}, strike ${s}`);
      for (const st of e.steps) assert.ok(st.otherTick < 0 || st.should !== st.got || st.addrShould !== st.addrGot || st.toShould !== st.toGot || st.type === 'derailed', `${id}: step ${st.type} at ${st.pc} shows no difference`);
      if (e.kind !== 'trapped') { const z = e.steps.at(-1); assert.equal(z.type, 'store'); assert.ok([z.addrShould, z.addrGot].includes(PAGE + y * W + (x >> 4)), `${id}: chain does not end at the pixel`); }
    }
    // the first sentence, checked against the two recordings, which differ only by this strike
    { const { right: { rec: P }, wrong: { rec: Q } } = e.pair, s = e.strike.tick, told = teller.tell(e, run), say = told.steps[0].say, op = P.ir(s) >> 12; said++;
      if (/read the wrong place in memory/.test(say)) assert.equal(op, OPS.indexOf('lw'), `${id}: says it misread memory, but the instruction was ${OPS[op]}`);
      for (const [, list] of say.matchAll(/into register ([r\d, ]+)/g)) for (const r of list.match(/\d/g)) assert.notEqual(P.reg(s + 1, +r), Q.reg(s + 1, +r), `${id}: r${r} was not changed`);
      if (/to the wrong instruction|place in the program/.test(say)) assert.notEqual(P.pc(s + 1), Q.pc(s + 1), `${id}: the program counter was not changed`);
      if (/undefined|NaN|\(none\)/.test(told.steps.map(z => z.say).join())) assert.fail(`${id}: ${say}`);
      const lit = e.strike.light.cells, end = lit.length > 1 && cpu.cells[lit.at(-1)].o; if (P.phase(s) && ![OPS.indexOf('lw'), OPS.indexOf('sw')].includes(op) && end !== false && e.strike.stores.every(w => !w)) assert.ok(e.strike.hit.some(h => h.kind === 'ff' && h.net === end) || !cpu.out.adr.includes(end), `${id}: the lit path ends at an address nobody used`); }
    lens.push(e.short.length);
  } catch (err) { fails.push(err.code === 'ERR_ASSERTION' ? err.message : err.stack); }
  // dots that came out right in a broken machine: carried from a letter, or made by the damage on a tick when it struck
  const both = []; for (let y = 0; y < H; y++) for (let x = 0; x < W * 16; x++) if (lab.pixel(run, 0, x, y) & lab.pixel(run, 1, x, y)) both.push([x, y]);
  for (let k = 0; k < 3 && both.length; k++) try {
    const [x, y] = both[rnd(both.length)], e = lab.why(x, y), z = e.steps.at(-1); right++;
    const told = teller.tell(e, run), font = e.steps.find(q => q.kind === 'font'), text = e.steps.find(q => q.kind === 'text'); if (font && text && z.kind !== 'luck' && font.ch !== text.ch) { swapped++; assert.match(told.title, /^You typed .*, but the machine drew /, `right pixel ${x},${y}: title says ${told.title}`); }
    if (z.kind === 'luck') { luck++; assert.ok(run.broken.strike(z.tick) || run.broken.strike(z.tick - 1), `${JSON.stringify(faults)} right pixel ${x},${y}: luck without a strike at ${z.tick}`); }
    else if (z.kind !== 'text') odd[z.kind] = (odd[z.kind] || 0) + 1;
  } catch (err) { fails.push(err.code === 'ERR_ASSERTION' ? err.message : err.stack); }
}
lens.sort((a, b) => a - b); ms.sort((a, b) => a - b); const q = (a, p) => a[Math.min(a.length - 1, a.length * p | 0)];
console.log(`why ${part}: ${part === 0 ? `${inked} healthy pixels all trace to the right letter; ` : ''}${machines} broken machines, ${doubles} of them with two broken gates; ${extra} extra + ${missing} missing pixels + ${trapped} in trapped machines; ${right} right pixels, ${luck} of them by luck${Object.keys(odd).length ? `, ${JSON.stringify(odd)}` : ''}; ${said} first sentences and ${swapped} changed letters checked; ${late} whose repaired copy never finished; ${broken} chains incomplete; steps median ${q(lens, .5)}, 90% ${q(lens, .9)}, max ${lens.at(-1)}; time median ${q(ms, .5).toFixed(0)} ms, max ${ms.at(-1).toFixed(0)} ms`);
if (bad.length) console.log('incomplete:', JSON.stringify(bad.slice(0, 12)));
if (fails.length) { console.log(`${fails.length} false answers:\n` + fails.slice(0, 10).join('\n')); process.exitCode = 1; }
