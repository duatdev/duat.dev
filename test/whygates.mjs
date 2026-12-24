// The claim again, on the machine that never stops: every answer to "why" at the gates is true.
// Random gates of the chip are broken for random lengths of time at random moments of random pages. Then a wrong dot is picked, and if
// the gate came open, the bolt too. Each answer is checked against machines run separately. node test/whygates.mjs [part parts want seed]
import assert from 'node:assert';
import fs from 'node:fs';
import { buildCPU, OPS } from '../src/hdl/cpu.js';
import { GATES } from '../src/game/gates.js';
import { compile, ram } from '../src/game/rom.js';
import { Keeper, lampCell } from '../src/game/keeper.js';
import { Story } from '../src/game/story.js';
const [part = 0, parts = 1, want = 30, more = 0] = process.argv.slice(2).map(Number), cpu = buildCPU(), program = compile(fs.readFileSync(new URL('../firmware/gates.asm', import.meta.url), 'utf8')), K = new Keeper(cpu, program);
let seed = 4242 + part * 977 + more * 131071; const rnd = n => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ seed >>> 12) >>> 0) % n; };
const settle = r => { for (let i = 0; i < r; i++) if (!K.past(K.L.main, K.round * 2)) return false; return true; }, fails = [], ms = [], n = { machines: 0, dots: 0, bolts: 0, trapped: 0, none: 0, incomplete: 0, own: 0, stores: 0 };
const bitAt = (log, a, b) => { for (let i = log.length - 2; i >= 0; i -= 2) if (log[i + 1] >>> 16 === a) return log[i + 1] >> b & 1; return 0; };
function check(a, id, spot) {
  const { e, run, told } = a, { right: { rec: P, log: lp }, wrong: { rec: Q, log: lq } } = e.pair, s = e.strike.tick, was = bitAt(run.logs[0], spot.addr, spot.bit);
  assert.notEqual(bitAt(run.logs[1], spot.addr, spot.bit), was, `${id}: nothing was wrong`);
  assert.equal(bitAt(lp, spot.addr, spot.bit), was, `${id}: repaired just before`); if (e.kind !== 'trapped') assert.notEqual(bitAt(lq, spot.addr, spot.bit), was, `${id}: repaired just after`); else n.trapped++;
  assert.ok(e.strike.hit.length && e.strike.hit.some(h => h.path), `${id}: the strike reached nothing`); const on = run.events.filter(v => v.t <= s).at(-1).faults.map(f => f.cell); assert.ok(e.strike.cells.length && e.strike.cells.every(c => on.includes(c)), `${id}: blames a gate that was whole at tick ${s}`);
  if (!e.complete) { n.incomplete++; return; }
  if (e.viaStrike?.reg) assert.notEqual(P.reg(s + 1, e.viaStrike.reg), Q.reg(s + 1, e.viaStrike.reg), `${id}: r${e.viaStrike.reg} was not changed`);
  for (const st of e.steps) assert.ok(st.otherTick < 0 || st.should !== st.got || st.addrShould !== st.addrGot || st.toShould !== st.toGot || st.type === 'derailed', `${id}: step ${st.type} shows no difference`);
  if (e.kind !== 'trapped') { const z = e.steps.at(-1); assert.equal(z.type, 'store', id); assert.ok([z.addrShould, z.addrGot].includes(spot.addr), `${id}: the chain ends elsewhere`); }
  if (e.kind !== 'trapped') assert.ok(e.pair.done, `${id}: a repaired copy never came round`);
  const zones = { 'on the page': a => a >= 0x4000 && a < 0x4000 + K.page.words, 'in the strip': a => a >= 0x6000 && a < 0x6400, 'in his notes': a => a >= 0x7f80, 'in the number': a => a >= 0x7f00 && a < 0x7f10 };
  told.steps.forEach((z, k) => { const st = e.short[k - 1]; if (!st || st.type !== 'store' || !/^(He|So he) (wrote|put|never wrote)/.test(z.say) || /wrong place/.test(z.say)) return; const a = (st.otherTick < 0 ? st.machine === 'wrong' ? st.addrGot : st.addrShould : st.addrGot) & 0x7fff; n.stores++; for (const [w, f] of Object.entries(zones)) if (z.say.split('It belonged')[0].includes(w)) assert.ok(f(a), `${id}: “${z.say}” but it went to ${a.toString(16)}`); });
  const say = told.steps[0].say, op = P.ir(s) >> 12; if (/read the wrong place in memory/.test(say)) assert.equal(op, OPS.indexOf('lw'), id);
  for (const [, l] of say.matchAll(/into register ([r\d, ]+)/g)) for (const r of l.match(/\d/g)) assert.notEqual(P.reg(s + 1, +r), Q.reg(s + 1, +r), `${id}: r${r} was not changed`);
  if (/to the wrong instruction|place in the program/.test(say)) assert.notEqual(P.pc(s + 1), Q.pc(s + 1), id); assert.ok(!/undefined|NaN|\(none\)|Infinity/.test([told.title, ...told.steps.map(z => z.say), ...told.tests].join()), `${id}: ${told.steps.map(z => z.say).join(' / ')}`);
}
// every gate's own way in
for (const [i, g] of GATES.entries()) if (i % parts === part) {
  K.load(g, i, i % 2 ? 'tall' : 'wide'); let now = K.look(), first = true; const S = new Story(K), pins = [], set = f => { K.break(f); S.note(f); };
  for (const s of g.solve) { const f = K.find(now, s); K.restore(now[f.i].at); if (first) S.back({ mark: 0 }); first = false; const l = K.page.lamps[f.j], v = f.value ?? (K.reg(l.reg) >> l.bit & 1 ^ 1); if (g.tool === 'hold') { set([{ cell: f.cell, value: v }]); K.run(1); set([]); } else { pins.push({ cell: f.cell, value: v }); set(pins.slice()); } settle(3); if (g.tool === 'under') { set([]); settle(2); } if (!K.isOpen()) now = K.look(); }
  try { const a = S.whyOpen(); assert.ok(a, `${g.id}: no answer`); assert.ok(a.e.complete, `${g.id}: incomplete`); check(a, g.id, { addr: 0x4000 + ram('bolt'), bit: 0 }); n.own++; } catch (err) { fails.push(err.code === 'ERR_ASSERTION' ? err.message : `${g.id} ${err.stack}`); }
}
while (n.machines < want) {
  const i = rnd(GATES.length), g = GATES[i], kind = rnd(2) ? 'tall' : 'wide'; K.load(g, i, kind); const beats = K.look(), at = rnd(beats.length); K.restore(beats[at].at); const S = new Story(K), set = f => { K.break(f); S.note(f); };
  const cell = rnd(3) ? rnd(cpu.G + cpu.F) : K.lampCells[rnd(K.lampCells.length)], faults = [{ cell, value: rnd(2) }]; if (!rnd(5)) { const c = rnd(cpu.G + cpu.F); if (c !== cell) faults.push({ cell: c, value: rnd(2) }); }
  const pin = rnd(2), long = pin ? 0 : [1, 1 + rnd(400), 1 + rnd(K.round * 2)][rnd(3)]; set(faults); if (!pin) { K.run(long); set([]); } settle(1 + rnd(3)); if (rnd(3) === 0) K.run(rnd(K.round));
  const id = `${g.id} ${kind} beat ${at} ${JSON.stringify(faults)} ${pin ? 'pinned' : `held ${long}`}`, d = K.dots(), r = K.right(), wrong = []; for (let k = 0; k < d.length; k++) if (d[k] !== r[k]) wrong.push(k);
  if (!wrong.length && !K.bolt) continue; n.machines++;
  try { if (wrong.length) { const k = wrong[rnd(wrong.length)], x = k % K.page.W, y = k / K.page.W | 0, t = performance.now(), a = S.whyDot(x, y); ms.push(performance.now() - t); assert.deepEqual(S.replay.m.bits, K.live.bits, `${id}: lived through again, it came out different`); if (a) { n.dots++; check(a, `${id} dot ${x},${y}`, a.run.spot()); } else n.none++; }
    if (K.bolt && K.bolt === 1) { const a = S.whyOpen(); if (a) { n.bolts++; check(a, `${id} bolt`, a.run.spot()); } }
  } catch (err) { fails.push(err.code === 'ERR_ASSERTION' ? err.message : `${id} ${err.stack}`); }
}
ms.sort((a, b) => a - b); console.log(`whygates ${part}: ${n.own} own solutions explained; ${n.machines} random breaks: ${n.dots} dots and ${n.bolts} bolts explained, ${n.trapped} in trapped machines, ${n.none} with no answer, ${n.incomplete} incomplete, ${n.stores} writes named rightly; median ${ms[ms.length >> 1]?.toFixed(0)} ms, longest ${ms.at(-1)?.toFixed(0)} ms`);
if (fails.length) { console.log(`${fails.length} false answers:\n` + fails.slice(0, 8).join('\n').slice(0, 1800)); process.exitCode = 1; }
