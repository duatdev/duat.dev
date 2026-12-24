// For each step of an answer, works out which wires in the chip to light, so the reader can see it happen.
//
// For a wrong pixel: the two recordings are compared at the moment of the step. Every wire that differs was
// carrying the mistake. For a right pixel: one bit is turned over at the step's source, the whole chip is worked
// out again, and every wire that turns over with it was carrying that bit.
import { FF } from '../hdl/cpu.js';
import { stateAt, evaluate, pathThrough } from './nets.js';
import { decode } from './why.js';

export function lightSteps(lab, run, e) {
  const { cpu } = lab;
  if (e.kind === 'blank') return e;
  if (e.kind === 'ink') { const rec = e.lane ? run.broken : run.healthy, faults = e.lane ? new Map(run.faults.map(f => [f.cell, f.value])) : null; for (const s of e.steps) s.light = carried(cpu, rec, faults, s); return e; }
  const { right: P, wrong: Q } = e.pair;
  e.strike.light = { nets: e.strike.differs, values: e.strike.values, cells: strikePath(e)?.path || e.strike.cells };
  delete e.strike.differs; delete e.strike.values;
  for (const s of e.short) {
    const tp = s.machine === 'right' ? s.tick : s.otherTick, tq = s.machine === 'right' ? s.otherTick : s.tick;
    if (tp < 0 || tq < 0) continue;
    const a = evaluate(cpu, stateAt(P.rec, tp), P.rec.md(tp)), b = evaluate(cpu, stateAt(Q.rec, tq), Q.rec.md(tq));
    s.light = { nets: differs(a, b), values: b, cells: route(cpu, a, b, sinks(cpu, Q.rec.ir(tq))) };
  }
  return e;
}

// Of everything the strike reached, the part the next step really depended on, by the shortest way there.
export function strikePath(e) {
  const near = l => l.filter(h => h.path).sort((a, b) => a.path.length - b.path.length)[0], { hit } = e.strike, reg = e.viaStrike?.reg, first = e.steps?.[0];
  const ff = p => hit.filter(h => h.kind === 'ff' && h.name.startsWith(p)), memory = hit.filter(h => h.kind !== 'ff');
  return (reg && near(ff(`r${reg}.`))) || (first && ['branch', 'derailed'].includes(first.type) && near([...ff('pc'), ...ff('ir')])) || (first?.type === 'store' && near(memory)) || near(hit);
}
export const differs = (a, b) => a.map((v, i) => v ^ b[i]);
const q = (cpu, i) => cpu.cells[cpu.G + i].o, d = (cpu, i) => cpu.cells[cpu.G + i].a, R16 = [...Array(16).keys()];

// Where an instruction delivers its result: a register, memory, or the next place in the program.
function sinks(cpu, ir) {
  const i = decode(ir);
  if (i.op === 'sw') return [...cpu.out.wd, ...cpu.out.adr];
  if (i.op === 'lw') return [...cpu.out.adr, ...R16.map(b => d(cpu, FF.r(i.d || 1) + b))];
  if (i.branch || !i.writes) return R16.map(b => d(cpu, FF.pc + b));
  return R16.map(b => d(cpu, FF.r(i.writes) + b));
}
// The shortest run of gates that carried a difference from a register (or memory) to one of those places.
function route(cpu, a, b, to) {
  const from = [...R16.flatMap(k => k < 7 ? R16.map(i => q(cpu, FF.r(k + 1) + i)) : []), ...R16.map(i => q(cpu, FF.pc + i)), ...cpu.inputs.map(m => m.n)].filter(n => a[n] !== b[n]);
  let best = null;
  for (const t of to) if (a[t] !== b[t]) { for (const f of from) { const p = pathThrough(cpu, a, b, f, t); if (p && p.length && (!best || p.length < best.length)) best = p; } if (best) break; }
  return best || [];
}

function carried(cpu, rec, faults, s) {
  const t = s.tick, i = decode(rec.ir(t)), md = rec.md(t), state = stateAt(rec, t), v = evaluate(cpu, state, md, faults);
  const reg = (k, b) => k && b >= 0 && b < 16 ? q(cpu, FF.r(k) + b) : -1, low = x => 31 - Math.clz32(x & -x);
  const from = s.kind === 'store' ? reg(s.reg, s.bit)
    : s.kind === 'combine' ? reg((rec.reg(t, i.t) >> s.bit & 1) ? i.t : i.s, s.bit)
    : s.kind === 'slide' ? reg(i.s, s.bit + s.by) : s.kind === 'spill' ? reg(i.s, s.bit - s.by)
    : s.kind === 'font' ? cpu.inputs[15 - s.col].n : s.kind === 'text' ? cpu.inputs[Math.max(0, low(md))].n
    : s.kind === 'find' ? reg(i.s, Math.max(0, low(rec.reg(t, i.s)))) : -1;
  if (from < 0) return { nets: new Uint8Array(cpu.nets), values: v, cells: [] };
  const w = evaluate(cpu, state, md, faults, from), nets = differs(v, w);
  let cells = []; for (const to of sinks(cpu, rec.ir(t))) if (nets[to]) { const p = pathThrough(cpu, v, w, from, to); if (p) { cells = p; break; } }
  return { nets, values: v, cells };
}
