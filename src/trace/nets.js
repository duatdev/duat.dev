// Works out every wire in the chip at one recorded tick, with or without broken gates.
import { FF } from '../hdl/cpu.js';

// Flip-flop values at tick t, from a recording.
export function stateAt(rec, t) {
  const s = new Uint8Array(145), put = (o, v) => { for (let i = 0; i < 16; i++) s[o + i] = v >> i & 1; };
  put(FF.pc, rec.pc(t)); put(FF.ir, rec.ir(t)); s[FF.phase] = rec.phase(t);
  for (let k = 1; k < 8; k++) put(FF.r(k), rec.reg(t, k));
  return s;
}

// faults: Map(cell -> 0 | 1). flip: a net to turn over, to see what depends on it.
export function evaluate(cpu, state, md, faults = null, flip = -1) {
  const v = new Uint8Array(cpu.nets); v[1] = 1;
  const put = (n, x) => { v[n] = n === flip ? x ^ 1 : x; };
  cpu.inputs.forEach((m, i) => put(m.n, md >> i & 1));
  for (let i = 0; i < cpu.F; i++) { const id = cpu.G + i, f = faults && faults.get(id); put(cpu.cells[id].o, f === undefined || f === null ? state[i] : f); }
  for (let i = 0; i < cpu.G; i++) {
    const c = cpu.cells[i], f = faults && faults.get(i);
    put(c.o, f === undefined || f === null ? (v[c.a] & v[c.b]) ^ 1 : f);
  }
  return v;
}

export function word(v, nets) { let x = 0; nets.forEach((n, i) => { x |= v[n] << i; }); return x; }

// Shortest run of gates from one wire to another, through wires that differ between two evaluations.
// With a flipped source this is a path that really carried the bit: turn the start over and every wire on it turns over too.
export function pathThrough(cpu, va, vb, from, to) {
  if (from === to) return [];
  const { cells, G } = cpu, back = new Map([[from, null]]), readers = readersOf(cpu), q = [from];
  for (let h = 0; h < q.length; h++) for (const id of readers[q[h]]) {
    const o = cells[id].o;
    if (id >= G || back.has(o) || va[o] === vb[o]) continue;
    back.set(o, { id, from: q[h] }); q.push(o);
    if (o === to) { const p = []; for (let n = o, e; (e = back.get(n)); n = e.from) p.push(e.id); return p.reverse(); }
  }
  return null;
}

export function readersOf(cpu) {
  if (cpu.readers) return cpu.readers;
  const r = Array.from({ length: cpu.nets }, () => []);
  for (const c of cpu.cells) { r[c.a].push(c.id); if (c.b >= 0 && c.b !== c.a) r[c.b].push(c.id); }
  return cpu.readers = r;
}
