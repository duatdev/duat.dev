// A netlist made of one kind of gate, NAND with two inputs, plus flip-flops.
// Net 0 is constant 0 and net 1 is constant 1. Everything else is built by calls to nand().
// Identical gates are shared and trivial ones are folded away, the way a synthesis tool would.

export class Netlist {
  constructor() {
    this.next = 2;
    this.gates = [];   // {a, b, o, block, bit}
    this.ffs = [];     // {q, d, block, bit, name}
    this.inputs = [];  // {n, name}
    this.src = new Map();
    this.seen = new Map();
    this.block = '';
    this.bit = -1;
  }

  // Everything built inside fn is labelled with this block (and bit), for layout and for naming.
  in(block, bit, fn) {
    const [pb, pi] = [this.block, this.bit];
    this.block = block; this.bit = bit;
    const r = fn();
    this.block = pb; this.bit = pi;
    return r;
  }

  input(name) { const n = this.next++; this.inputs.push({ n, name }); return n; }
  ff(name) { const q = this.next++; this.ffs.push({ q, d: 0, block: this.block, bit: this.bit, name }); return q; }
  setD(q, d) { this.ffs.find(f => f.q === q).d = d; }

  isInv(n) { const g = this.src.get(n); return !!g && g.a === g.b; }

  nand(a, b) {
    if (a > b) [a, b] = [b, a];
    if (a === 0) return 1;
    if (a === 1) { if (b === 1) return 0; a = b; }
    if (a === b) { if (this.isInv(a)) return this.src.get(a).a; }
    else {
      if (this.isInv(a) && this.src.get(a).a === b) return 1;
      if (this.isInv(b) && this.src.get(b).a === a) return 1;
    }
    const key = a * 1e6 + b, hit = this.seen.get(key);
    if (hit !== undefined) return hit;
    const o = this.next++, g = { a, b, o, block: this.block, bit: this.bit };
    this.gates.push(g); this.src.set(o, g); this.seen.set(key, o);
    return o;
  }
  inv(a) { return this.nand(a, a); }
  and(a, b) { return this.inv(this.nand(a, b)); }
  or(a, b) { return this.nand(this.inv(a), this.inv(b)); }
  xor(a, b) { const n = this.nand(a, b); return this.nand(this.nand(a, n), this.nand(b, n)); }
  mux(s, a, b) { return this.nand(this.nand(this.inv(s), a), this.nand(s, b)); } // s ? b : a
  tree(f, xs) {
    xs = [...xs];
    while (xs.length > 1) {
      const ys = [];
      for (let i = 0; i < xs.length; i += 2) ys.push(i + 1 < xs.length ? f(xs[i], xs[i + 1]) : xs[i]);
      xs = ys;
    }
    return xs[0];
  }
  andN(xs) { return this.tree((a, b) => this.and(a, b), xs); }
  orN(xs) { return this.tree((a, b) => this.or(a, b), xs); }
  // One-hot select: OR of ANDs, as NANDs of NANDs. pairs = [select, data]
  pick(pairs) {
    const terms = pairs.map(([s, d]) => this.nand(s, d)).filter(t => t !== 1);
    return this.inv(this.andN(terms));
  }
}

// Freeze a netlist into flat arrays. Cell numbers (gates first, then flip-flops) are what
// share links refer to, so the order here must never change once the site is public.
export function freeze(nl, outputs) {
  const live = new Set(), stack = [...nl.ffs.map(f => f.d), ...Object.values(outputs).flat()];
  while (stack.length) {
    const n = stack.pop();
    if (live.has(n)) continue;
    live.add(n);
    const g = nl.src.get(n);
    if (g) stack.push(g.a, g.b);
  }
  const gates = nl.gates.filter(g => live.has(g.o));
  const map = new Map([[0, 0], [1, 1]]);
  let n = 2;
  for (const i of nl.inputs) map.set(i.n, n++);
  for (const f of nl.ffs) map.set(f.q, n++);
  for (const g of gates) map.set(g.o, n++);
  const m = x => map.get(x);
  const inputs = nl.inputs.map(i => ({ n: m(i.n), name: i.name }));
  const out = {};
  for (const k in outputs) out[k] = Array.isArray(outputs[k]) ? outputs[k].map(m) : m(outputs[k]);
  const cells = [
    ...gates.map((g, i) => ({ id: i, type: 'nand', a: m(g.a), b: m(g.b), o: m(g.o), block: g.block, bit: g.bit })),
    ...nl.ffs.map((f, i) => ({ id: gates.length + i, type: 'ff', a: m(f.d), b: -1, o: m(f.q), block: f.block, bit: f.bit, name: f.name })),
  ];
  // Which gates see memory data in the same tick? Those must be evaluated after the memory access.
  const late = new Uint8Array(n);
  inputs.forEach(i => { late[i.n] = 1; });
  const G = gates.length;
  for (let i = 0; i < G; i++) if (late[cells[i].a] || late[cells[i].b]) late[cells[i].o] = 1;
  return { nets: n, G, F: nl.ffs.length, cells, inputs, out, late, driver: driverOf(n, cells) };
}

function driverOf(n, cells) {
  const d = new Int32Array(n).fill(-1);
  for (const c of cells) d[c.o] = c.id;
  return d;
}
