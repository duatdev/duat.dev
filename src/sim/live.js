// The machine on screen. codegen.js runs many machines slowly enough to record them; this runs one as fast as it will go.
// It is the same netlist with the same faults, and nothing is replaced by a built-in "+": every gate that can still
// matter becomes one bit of one AND, OR or XOR. Three things make it quick:
//  1. A broken gate is a constant, so its effect is worked through the netlist before any code is written.
//  2. The machine alternates between fetching and doing. Each half gets its own copy of the gates, with the phase wire
//     fixed, and gates that cannot matter in that half drop out.
//  3. Gates that do the same job for the 16 bits of a word share one operation. Carries still ripple one gate at a time.
// test/live.mjs holds it to the recording simulator, bit for bit, on broken machines.

import { ROM_WORDS, RAM_WORDS } from './codegen.js';

const leb = (o, n) => { n >>>= 0; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); };
const sleb = (o, n) => { for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && (b & 64))) { o.push(b); return; } o.push(b | 128); } };

// Memory: where to stop, the flip-flops as ten words, then ROM, then RAM.
const STOP_AT = 520, PHASE_AT = 524, STATE_AT = 528, MEM_AT = 1024;
const STATE = 9;                                        // pc, ir, r1..r7
const PHASE_FF = 32;                                    // flip-flop number of the phase wire
const COLUMNS = [...Array(16).keys()];
const homeOf = i => i < 32 ? [i >> 4, i & 15] : [2 + (i - 33 >> 4), i - 33 & 15];   // flip-flop -> which state word, which bit
const flopOf = (w, b) => (w < 2 ? w * 16 : 33 + (w - 2) * 16) + b;

export function generateLive(cpu, faults = []) {
  const { cells, G, F, out, inputs } = cpu;
  const broken = new Map(faults.map(f => [f.cell, f.value]));
  const c = [];
  const i32c = n => { c.push(0x41); sleb(c, n | 0); };
  const get = l => { c.push(0x20); leb(c, l); }, set = l => { c.push(0x21); leb(c, l); }, tee = l => { c.push(0x22); leb(c, l); };
  const AND = () => c.push(0x71), OR = () => c.push(0x72), XOR = () => c.push(0x73);
  const SHL = n => { if (n) { i32c(n); c.push(0x74); } }, SHR = n => { if (n) { i32c(n); c.push(0x76); } }, SAR = n => { i32c(n); c.push(0x75); };
  const load = (at, l) => { i32c(0); c.push(0x28, 2); leb(c, at); set(l); }, store = (at, l) => { i32c(0); get(l); c.push(0x36, 2); leb(c, at); };
  // locals: 0 ticks to run, 1 ticks done, 2 phase, 3..11 the state words, 12 the word read from memory,
  // 13 the instruction to stop in front of, then results
  const PHASE = 2, WORDS = 3, READ = 12, STOP = 13;
  let locals = 14;
  const keep = () => { const l = locals++; set(l); return l; };

  function tick(phase) {
    // The netlist again, with known values worked through. Node 0 is the constant 0 and node 1 the constant 1.
    // Every other node is a value read from outside (a and b are -1) or the NAND of two earlier nodes.
    const A = [-1, -1], B = [-1, -1], same = new Map(), at = new Int32Array(cpu.nets).fill(-1);
    const home = new Map();                             // node -> [value holding it, which bit]
    const input = (where, bit) => { const n = A.length; A.push(-1); B.push(-1); home.set(n, [where, bit]); return n; };
    const inverts = (n, m) => A[n] === m && B[n] === m;
    const nand = (a, b) => {
      if (a > b) [a, b] = [b, a];
      if (a === 0) return 1;
      if (a === 1) { if (b === 1) return 0; a = b; }
      if (a === b) { if (A[a] >= 0 && A[a] === B[a]) return A[a]; } else if (inverts(a, b) || inverts(b, a)) return 1;
      const key = a * 1e5 + b; let n = same.get(key);
      if (n === undefined) { n = A.length; A.push(a); B.push(b); same.set(key, n); }
      return n;
    };
    at[0] = 0; at[1] = 1;
    inputs.forEach((m, i) => { at[m.n] = input(STATE, i); });
    for (let i = 0; i < F; i++) {
      const id = G + i;
      at[cells[id].o] = broken.has(id) ? broken.get(id) : i === PHASE_FF ? phase : input(...homeOf(i));
    }
    for (let i = 0; i < G; i++) at[cells[i].o] = broken.has(i) ? broken.get(i) : nand(at[cells[i].a], at[cells[i].b]);

    // A value is a local, perhaps stored upside down. One wire is all zeros or all ones; a word uses its low 16 bits.
    const words = Array.from({ length: STATE + 1 }, (_, i) => ({ l: i < STATE ? WORDS + i : READ, neg: false }));
    const valueOf = w => typeof w === 'number' ? words[w] : w;
    const upright = v => { if (!v.neg) return v; if (!v.up) { get(v.l); i32c(-1); XOR(); v.up = { l: keep(), neg: false }; } return v.up; };
    const nandOf = (x, y) => {
      if (x === y || (x.l === y.l && x.neg === y.neg)) return { l: x.l, neg: !x.neg };
      if (x.neg && y.neg) { get(x.l); get(y.l); OR(); return { l: keep(), neg: false }; }
      if (!x.neg && !y.neg) { get(x.l); get(y.l); AND(); return { l: keep(), neg: true }; }
      const [a, b] = x.neg ? [y, x] : [x, y];           // a and not b
      get(a.l); get(a.l); get(b.l); AND(); XOR(); return { l: keep(), neg: true };
    };

    const fixed = [null, null], wires = new Map();
    const wire = n => {                                 // one node, spread over a whole local
      if (n < 2) { if (!fixed[n]) { i32c(-n); fixed[n] = { l: keep(), neg: false }; } return fixed[n]; }
      let v = wires.get(n); if (v) return v;
      const h = home.get(n);
      if (h) { const x = valueOf(h[0]); get(x.l); SHL(31 - h[1]); SAR(31); v = { l: keep(), neg: x.neg }; }
      else if (A[n] === B[n]) { const x = wire(A[n]); v = { l: x.l, neg: !x.neg }; }
      else v = nandOf(wire(A[n]), wire(B[n]));
      wires.set(n, v); return v;
    };

    // How alike are two nodes? Used to decide which input of each column's gate lines up with its neighbour's.
    const shapes = new Map();
    const shape = (n, depth) => {
      if (n < 2) return n;
      if (A[n] < 0) return 'v' + home.get(n)[0];
      if (!depth) return 'n';
      const key = n * 4 + depth; let s = shapes.get(key);
      if (s === undefined) {
        const a = shape(A[n], depth - 1);
        if (A[n] === B[n]) s = `i(${a})`; else { const b = shape(B[n], depth - 1); s = a < b ? `(${a} ${b})` : `(${b} ${a})`; }
        shapes.set(key, s);
      }
      return s;
    };
    const alike = (x, y) => {
      if (x === y) return 8;
      if (x < 2 || y < 2) return 0;
      const a = home.get(x), b = home.get(y);
      if (a && b && a[0] === b[0]) return Math.abs(a[1] - b[1]) <= 1 ? 7 : 5;
      if (shape(x, 3) === shape(y, 3)) return 4;
      if (shape(x, 1) === shape(y, 1)) return 2;
      return (A[x] < 0) === (A[y] < 0) ? 1 : 0;
    };

    // Build a word out of shifted pieces of other words and single wires.
    const gather = T => {
      const parts = new Map(); let ones = 0, zeros = 0;
      T.forEach((n, i) => {
        if (n === null) return;
        if (n === 0) { zeros |= 1 << i; return; }
        if (n === 1) { ones |= 1 << i; return; }
        const h = home.get(n), whole = h && T.filter(m => m === n).length < 3;
        const v = whole ? valueOf(h[0]) : null, key = whole ? `${v.l},${v.neg},${i - h[1]}` : n;
        if (!parts.has(key)) parts.set(key, { v, n, by: whole ? i - h[1] : 0, mask: 0 });
        parts.get(key).mask |= 1 << i;
      });
      const list = [...parts.values()].map(p => ({ ...p, from: upright(p.v || wire(p.n)) }));
      let first = true;
      if (ones || !list.length) { i32c(ones); first = false; }
      for (const p of list) {
        get(p.from.l);
        if (p.by > 0) SHL(p.by); else if (p.by < 0) { i32c(65535); AND(); SHR(-p.by); }
        if (list.length > 1 || ones || zeros) { i32c(p.mask); AND(); }
        if (!first) OR();
        first = false;
      }
      return { l: keep(), neg: false };
    };

    // A word from 16 nodes, one a column; null means the column does not matter.
    // Returns null when the word would need itself, as a ripple carry does.
    const done = new Map(), busy = new Set();
    const settle = (T, v) => T.forEach((n, i) => { if (n !== null && n > 1 && !home.has(n)) home.set(n, [v, i]); });
    const pack = T => {
      const key = T.join();
      if (!done.has(key)) { const v = packNew(T); if (!v) return null; done.set(key, v); }
      return done.get(key);
    };
    const packNew = T => {
      const real = T.filter(n => n !== null);
      if (real.every(n => n === real[0])) return wire(real[0]);
      const fresh = T.map(n => n !== null && n > 1 && !home.has(n)), count = fresh.filter(Boolean).length;
      if (!count) {
        const at = T.map((n, i) => n === null || n < 2 ? null : [...home.get(n), i]).filter(Boolean);
        const one = at.length === real.length && at.every(h => h[0] === at[0][0]);
        if (one && at.every(([, bit, i]) => bit === i)) return valueOf(at[0][0]);
        if (one && at.length > 4 && at.every(([, bit, i]) => bit === 15 - i)) return reversed(valueOf(at[0][0]));
        return gather(T);
      }
      if (T.some(n => busy.has(n))) return null;
      if (count >= 4) {
        const [X, Y] = align(T, fresh), mine = T.filter((_, i) => fresh[i]);
        mine.forEach(n => busy.add(n));
        const x = pack(X), y = x && pack(Y);
        mine.forEach(n => busy.delete(n));
        if (y) { const v = nandOf(x, y); settle(T.map((n, i) => fresh[i] ? n : null), v); return count < real.length ? gather(T) : v; }
      }
      T.forEach((n, i) => { if (fresh[i]) wire(n); });  // one wire at a time
      const v = gather(T); settle(T, v); return v;
    };
    // Put the two inputs of each column's gate in the order that matches its neighbours, from the middle column outwards.
    const align = (T, fresh) => {
      const X = Array(16).fill(null), Y = Array(16).fill(null); let px = null, py = null;
      for (const i of COLUMNS.filter(i => fresh[i]).sort((p, q) => Math.abs(p - 8) - Math.abs(q - 8))) {
        let a = A[T[i]], b = B[T[i]];
        if (px !== null && alike(b, px) + alike(a, py) > alike(a, px) + alike(b, py)) [a, b] = [b, a];
        X[i] = a; Y[i] = b;
        if (px === null || (a > 1 && b > 1)) { px = a; py = b; }
      }
      return [X, Y];
    };
    const reversed = v => {                             // the shifter turns words round to shift the other way
      get(v.l); i32c(65535); AND(); const l = keep();
      for (const [m, s] of [[0x5555, 1], [0x3333, 2], [0x0f0f, 4], [0x00ff, 8]]) { get(l); SHR(s); i32c(m); AND(); get(l); i32c(m); AND(); SHL(s); OR(); set(l); }
      return { l, neg: v.neg };
    };
    const word = nets => pack(COLUMNS.map(i => i < nets.length ? at[nets[i]] : 0));

    // memory: read first, then write if the write wire is up and the address is in RAM
    const we = at[out.we];
    get(upright(word(out.adr)).l); i32c(0x7fff); AND(); SHL(1); const adr = keep();
    const data = we === 0 ? null : upright(word(out.wd)), enable = we === 0 ? null : upright(wire(we));
    get(adr); c.push(0x2f, 1); leb(c, MEM_AT); set(READ);
    if (we !== 0) {
      get(enable.l); get(adr); i32c(0x8000); AND(); AND();
      c.push(0x04, 0x40); get(adr); get(data.l); c.push(0x3b, 1); leb(c, MEM_AT); c.push(0x0b);
    }
    // the next state: work out every word before any of them changes
    const next = [];
    for (let w = 0; w < STATE; w++) {
      const v = pack(COLUMNS.map(b => at[cells[G + flopOf(w, b)].a]));
      if (v !== words[w]) next.push([WORDS + w, upright(v).l]);
    }
    next.push([PHASE, upright(wire(at[cells[G + PHASE_FF].a])).l]);
    // a word can take its next value straight from another state word, so those are copied aside first
    for (const m of next) if (m[1] < 12) { get(m[1]); m[1] = keep(); }
    for (const [to, from] of next) { get(from); set(to); }
  }

  load(PHASE_AT, PHASE); load(STOP_AT, STOP); for (let i = 0; i < STATE; i++) load(STATE_AT + i * 4, WORDS + i);
  c.push(0x03, 0x40);
  const stuck = broken.get(G + PHASE_FF);
  if (stuck === undefined) { get(PHASE); c.push(0x45, 0x04, 0x40); tick(0); c.push(0x05); tick(1); c.push(0x0b); } else tick(stuck);
  get(1); i32c(1); c.push(0x6a); tee(1); get(0); c.push(0x49);                      // ticks left, and not in front of that instruction
  get(WORDS); i32c(65535); AND(); get(STOP); c.push(0x47); get(PHASE); OR(); i32c(0); c.push(0x47); AND(); c.push(0x0d, 0, 0x0b);
  store(PHASE_AT, PHASE); for (let i = 0; i < STATE; i++) store(STATE_AT + i * 4, WORDS + i);
  get(1); c.push(0x0b);

  const body = [1]; leb(body, locals - 1); body.push(0x7f);
  const o = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0], section = (id, p) => { o.push(id); leb(o, p.length); for (const b of p) o.push(b); };
  section(1, [1, 0x60, 1, 0x7f, 1, 0x7f]);
  section(2, [1, 1, 0x65, 1, 0x6d, 2, 0, 2]);           // the memory comes from outside, so that every module works on the same one
  section(3, [1, 0]);
  section(7, [1, 3, 0x72, 0x75, 0x6e, 0, 0]);
  const fn = [1]; leb(fn, body.length + c.length); section(10, fn.concat(body, c));
  return new Uint8Array(o);
}

// Working out the code for a set of broken gates takes some 20 ms, so the last few are kept.
const made = new Map();
export function moduleFor(cpu, faults) {
  const key = faults.map(f => `${f.cell}.${f.value}`).sort().join(); let m = made.get(key);
  if (m) made.delete(key); else { m = new WebAssembly.Module(generateLive(cpu, faults)); if (made.size > 150) made.delete([...made.keys()].find(k => k)); }
  made.set(key, m); return m;
}

export class Live {
  constructor(cpu, rom, faults = []) {
    this.cpu = cpu; this.memory = new WebAssembly.Memory({ initial: 2 });
    const b = this.memory.buffer; this.u16 = new Uint16Array(b); this.u32 = new Uint32Array(b);
    this.rom = this.u16.subarray(MEM_AT / 2, MEM_AT / 2 + ROM_WORDS);
    this.ram = this.u16.subarray(MEM_AT / 2 + ROM_WORDS, MEM_AT / 2 + ROM_WORDS + RAM_WORDS);
    this.rom.set(rom); this.stop = -1; this.break(faults);
  }
  // The same machine, in the middle of whatever it was doing, with these gates broken instead.
  break(faults) { this.faults = faults; this.inst = new WebAssembly.Instance(moduleFor(this.cpu, faults), { e: { m: this.memory } }); }
  // Runs this many ticks and says how many it did. It stops early in front of the instruction at address `stop`, if one is set.
  run(ticks) { return ticks > 0 ? this.inst.exports.run(ticks) >>> 0 : 0; }
  set stop(pc) { this.u32[STOP_AT / 4] = pc; }                  // -1: never
  get phase() { return this.u32[PHASE_AT / 4] & 1; }
  word(i) { return this.u32[STATE_AT / 4 + i] & 65535; }        // pc, ir, r1..r7
  get bits() {                                                  // every flip-flop, in the netlist's order
    return Array.from({ length: this.cpu.F }, (_, i) => { if (i === PHASE_FF) return this.phase; const [w, b] = homeOf(i); return this.word(w) >> b & 1; });
  }
  set bits(v) {
    for (let w = 0; w < STATE; w++) this.u32[STATE_AT / 4 + w] = COLUMNS.reduce((x, b) => x | v[flopOf(w, b)] << b, 0);
    this.u32[PHASE_AT / 4] = v[PHASE_FF] ? 0xffffffff : 0;
  }
}
