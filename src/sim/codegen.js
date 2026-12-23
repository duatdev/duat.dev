// Turns a netlist into WebAssembly. Every net is one bit per machine, and one word holds that bit
// for many machines at once: 32 machines in an i32, or 128 in a v128. A clock tick is one pass
// over every gate, then the memory access each machine asked for, then the flip-flops.
//
// scalar mode can also record machines 0 and 1 tick by tick, and can run machine 2 as a "shadow":
// it starts every tick in exactly machine 1's state but with no broken gates, so any difference in
// what the two do next is the moment a broken gate really mattered (a "strike").

const leb = (o, n) => { n >>>= 0; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); };
const sleb = (o, n) => { for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && (b & 64))) { o.push(b); return; } o.push(b | 128); } };

export const ROM_WORDS = 0x4000, RAM_WORDS = 0x4000, REC_WORDS = 6;

export function layout({ nets, F }, { simd, lanes, faults = 0, record = 0, recTicks = 0, logCap = 0 }) {
  const S = simd ? 16 : 4, up = (n, a) => Math.ceil(n / a) * a;
  const L = { S, NET: 1024 };
  L.TMP = up(L.NET + nets * S, 16);
  L.NEXT = L.TMP + 1024;
  L.RAW = L.NEXT + F * S;
  L.MASK = L.RAW + F * S;
  L.ROM = up(L.MASK + Math.max(1, faults) * 2 * S, 4096);
  L.RAM = L.ROM + ROM_WORDS * 2;
  L.LOG = L.RAM + lanes * RAM_WORDS * 2;           // per recorded machine: writes as (tick, addr << 16 | value)
  L.REC = L.LOG + record * logCap * 8;             // per tick: record * REC_WORDS words
  L.END = L.REC + recTicks * record * REC_WORDS * 4;
  return L;
}

export function generate(cpu, opt) {
  const { simd = false, lanes = simd ? 128 : 3, faultCells = [], record = 0, shadow = false } = opt;
  const { cells, G, F, out, late, nets } = cpu;
  const L = layout(cpu, { ...opt, simd, lanes, faults: faultCells.length }), S = L.S;
  const c = [];
  const op = (...b) => { for (const x of b) c.push(x); };
  const i32c = n => { c.push(0x41); sleb(c, n | 0); };
  const get = l => op(0x20, l), set = l => op(0x21, l), tee = l => op(0x22, l);
  const ld32 = a => { i32c(0); op(0x28, 2); leb(c, a); };
  const st32 = (a, f) => { i32c(0); f(); op(0x36, 2); leb(c, a); };
  const ld = a => { if (!simd) return ld32(a); i32c(0); op(0xfd, 0, 4); leb(c, a); };
  const st = (a, f) => { if (!simd) return st32(a, f); i32c(0); f(); op(0xfd, 0x0b, 4); leb(c, a); };
  const v = (n) => { c.push(0xfd); leb(c, n); };
  const AND = () => simd ? v(0x4e) : op(0x71), OR = () => simd ? v(0x50) : op(0x72), XOR = () => simd ? v(0x51) : op(0x73);
  const NOT = () => { if (simd) v(0x4d); else { i32c(-1); op(0x73); } };
  const net = n => L.NET + n * S;

  // Which nets need a memory slot? Those read more than once, or read across the memory access.
  const fan = new Int32Array(nets);
  const use = n => { fan[n]++; };
  for (const x of cells) { use(x.a); if (x.b >= 0 && x.b !== x.a) use(x.b); }
  const roots = [...out.adr, out.we, ...out.wd];
  roots.forEach(use);
  // flip-flop inputs are read several times (next state, change detection), so always stored in NEXT
  const stored = new Uint8Array(nets);
  for (let n = 0; n < 2 + cpu.inputs.length + F; n++) stored[n] = 1;
  for (let i = 0; i < G; i++) if (fan[cells[i].o] > 1) stored[cells[i].o] = 1;
  roots.forEach(n => { stored[n] = 1; });
  const fidx = new Map(faultCells.map((id, j) => [id, j]));
  const mask = (j, k) => L.MASK + (j * 2 + k) * S;
  const applyFault = id => { const j = fidx.get(id); if (j === undefined) return; ld(mask(j, 0)); AND(); ld(mask(j, 1)); OR(); };
  const gate = x => { val(x.a); if (x.b !== x.a) { val(x.b); AND(); } NOT(); applyFault(x.id); };
  const val = n => {
    if (n < 2) { if (simd) { v(0x0c); for (let i = 0; i < 16; i++) c.push(n ? 255 : 0); } else i32c(n ? -1 : 0); return; }
    if (stored[n]) return ld(net(n));
    gate(cells[cpu.driver[n]]);
  };

  // needed before the memory access: the cone of address, write enable and write data
  const early = new Uint8Array(nets);
  { const s = [...roots]; while (s.length) { const n = s.pop(); if (early[n]) continue; early[n] = 1; const d = cpu.driver[n]; if (d >= 0 && d < G) s.push(cells[d].a, cells[d].b); } }
  roots.forEach(n => { if (late[n]) throw new Error('address depends on memory data'); });

  // locals: 0 = ticks to run, 1 = ticks done, 2 = rec pointer, 3.. scratch i32, then v128
  const NI = 12, V = NI, NV = simd ? 40 : 0;
  const BLOCK = f => { op(0x02, 0x40); f(); op(0x0b); }, LOOP = f => { op(0x03, 0x40); f(); op(0x0b); }, IF = f => { op(0x04, 0x40); f(); op(0x0b); };

  LOOP(() => {
    for (const id of faultCells) if (id >= G) st(net(cells[id].o), () => { ld(L.RAW + (id - G) * S); applyFault(id); });
    for (let i = 0; i < G; i++) if (stored[cells[i].o] && early[cells[i].o]) st(net(cells[i].o), () => gate(cells[i]));
    if (simd) memorySimd(); else memoryScalar();
    for (let i = 0; i < G; i++) if (stored[cells[i].o] && !early[cells[i].o]) st(net(cells[i].o), () => gate(cells[i]));

    // next state, and which machines changed at all
    const nx = i => L.NEXT + i * S;
    for (let i = 0; i < F; i++) st(nx(i), () => val(cells[G + i].a));
    const cur = i => fidx.has(G + i) ? L.RAW + i * S : net(cells[G + i].o);
    val(out.we);
    for (let i = 0; i < F; i++) { ld(nx(i)); ld(cur(i)); XOR(); OR(); }
    NOT(); if (simd) set(V + 39); else set(9);           // machines that have stopped for good
    if (shadow) {                                        // strike: does machine 1 do anything machine 2 would not?
      const d12 = f => { f(); f(); i32c(1); op(0x76); XOR(); };
      d12(() => val(out.we));
      for (let i = 0; i < F; i++) { d12(() => ld(nx(i))); OR(); }
      i32c(0);
      for (const n of [...out.adr, ...out.wd]) { d12(() => val(n)); OR(); }
      val(out.we); AND(); OR(); i32c(1); op(0x76); i32c(1); op(0x71); set(10);
    }
    if (record) recordStep();
    for (let i = 0; i < F; i++) st(cur(i), () => {
      ld(nx(i));
      if (shadow) { i32c(~4); op(0x71); ld(nx(i)); i32c(2); op(0x71); i32c(1); op(0x74); op(0x72); }
    });
    ld32(16); i32c(1); op(0x6a); set(3); st32(16, () => get(3));   // tick counter
    get(1); i32c(1); op(0x6a); set(1);
    // stop early when every machine we are waiting for has stopped
    if (simd) { st(32, () => { get(V + 39); }); get(V + 39); ld(48); OR(); v(0x4d); v(0x53); }
    else { st32(32, () => get(9)); get(9); ld32(48); op(0x72); i32c(-1); op(0x73); i32c(0); op(0x47); }
    get(1); get(0); op(0x49); op(0x71); op(0x0d, 0);
  });
  get(1); op(0x0b);

  function ramBase(lane) { return L.RAM + (shadow && lane === 2 ? 1 : lane) * RAM_WORDS * 2; }
  // local 4 = address (15 bits). Leaves the byte offset of that word for this machine in local 5.
  function offset(lane) {
    i32c(ramBase(lane)); i32c(L.ROM); get(4); i32c(0x4000); op(0x71); op(0x1b);
    get(4); i32c(0x3fff); op(0x71); i32c(1); op(0x74); op(0x6a); set(5);
  }
  function gather(ns, lane) { // bits of lane from up to 32 nets into one word on the stack
    i32c(0);
    ns.forEach((n, k) => {
      if (n === 0) return;
      val(n); if (lane) { i32c(lane); op(0x76); } i32c(1); op(0x71); if (k) { i32c(k); op(0x74); } op(0x72);
    });
  }
  function memoryScalar() {
    for (const m of cpu.inputs) st32(net(m.n), () => i32c(0));
    for (let l = 0; l < lanes; l++) {
      gather(out.adr, l); set(4); offset(l);
      get(5); op(0x2f, 1, 0); set(6);                    // read before write
      if (!(shadow && l === 2)) {
        val(out.we); if (l) { i32c(l); op(0x76); } i32c(1); op(0x71); get(4); i32c(14); op(0x76); op(0x71);
        IF(() => {
          gather(out.wd, l); set(7);
          get(5); get(7); op(0x3b, 1, 0);
          if (l < record) {
            ld32(20 + l * 4); set(8); // log count
            get(8); i32c(opt.logCap); op(0x49); IF(() => {
              get(8); i32c(3); op(0x74); ld32(16); op(0x36, 2); leb(c, L.LOG + l * opt.logCap * 8);
              get(8); i32c(3); op(0x74); get(4); i32c(16); op(0x74); get(7); op(0x72); op(0x36, 2); leb(c, L.LOG + l * opt.logCap * 8 + 4);
              st32(20 + l * 4, () => { get(8); i32c(1); op(0x6a); });
            });
          }
        });
      }
      cpu.inputs.forEach((m, k) => st32(net(m.n), () => { ld32(net(m.n)); get(6); if (k) { i32c(k); op(0x76); } i32c(1); op(0x71); if (l) { i32c(l); op(0x74); } op(0x72); }));
    }
  }
  function recordStep() {
    // rec pointer = tick * record * REC_WORDS * 4
    ld32(16); i32c(record * REC_WORDS * 4); op(0x6c); set(2);
    const q = i => cells[G + i].o, R = (k) => Array.from({ length: 16 }, (_, i) => q(33 + (k - 1) * 16 + i)), md = cpu.inputs.map(m => m.n);
    for (let l = 0; l < record; l++) {
      const at = w => L.REC + (l * REC_WORDS + w) * 4;
      const word = (w, ns) => { get(2); gather(ns, l); op(0x36, 2); leb(c, at(w)); };
      word(0, Array.from({ length: 32 }, (_, i) => q(i)));
      word(1, [...R(1), ...R(2)]); word(2, [...R(3), ...R(4)]); word(3, [...R(5), ...R(6)]); word(4, [...R(7), ...md]);
      get(2); gather([q(32), 0, out.we], l);
      if (shadow && l === 1) { get(10); i32c(3); op(0x74); op(0x72); }
      get(9); if (l) { i32c(l); op(0x76); } i32c(1); op(0x71); i32c(4); op(0x74); op(0x72);
      gather(out.adr, l); i32c(16); op(0x74); op(0x72);
      op(0x36, 2); leb(c, at(5));
    }
  }
  function memorySimd() {
    // 16x16 byte transpose turns "address bit i of every machine" into "every address bit of machine l"
    const lo = [], hi = []; for (let i = 0; i < 8; i++) { lo.push(i, i + 16); hi.push(i + 8, i + 24); }
    const shuffle = m => { v(0x0d); for (const x of m) c.push(x); };
    const transpose = (ns, from) => {
      let a = from, b = from + 16;
      ns.forEach((n, i) => { val(n); set(a + i); });
      for (let r = 0; r < 4; r++) {
        for (let i = 0; i < 8; i++) { get(a + i); get(a + i + 8); shuffle(lo); set(b + 2 * i); get(a + i); get(a + i + 8); shuffle(hi); set(b + 2 * i + 1); }
        [a, b] = [b, a];
      }
      return a;
    };
    const pick = (g, l) => { get(g + (l >> 3)); const b = l & 7; if (b < 7) { i32c(7 - b); v(0x6b); } v(0x64); };
    const g = transpose([...out.adr, 0], V);
    for (let l = 0; l < lanes; l++) {
      pick(g, l); set(4); offset(l);
      i32c(0); get(5); op(0x2f, 1, 0); op(0x3b, 1); leb(c, L.TMP + l * 2);
    }
    // writes are rare, so only transpose the data when some machine is writing
    val(out.we); v(0x53);
    IF(() => {
      const w = transpose(out.wd, V);
      st(L.TMP + 512, () => val(out.we));
      for (let l = 0; l < lanes; l++) {
        ld32(L.TMP + 512 + (l >> 5) * 4); i32c(l & 31); op(0x76); i32c(1); op(0x71);
        IF(() => {
          i32c(0); // this machine's address again, straight from the address nets
          out.adr.forEach((n, k) => { i32c(0); op(0x28, 2); leb(c, net(n) + (l >> 5) * 4); if (l & 31) { i32c(l & 31); op(0x76); } i32c(1); op(0x71); if (k) { i32c(k); op(0x74); } op(0x72); });
          set(4); get(4); i32c(0x4000); op(0x71);
          IF(() => { offset(l); get(5); pick(w, l); op(0x3b, 1, 0); });
        });
      }
    });
    // slice the 16-bit words back into one bit-vector per data bit
    for (let j = 0; j < lanes / 16; j++) {
      const a = L.TMP + j * 32, x = V + 32, y = V + 33, ff = () => { v(0x0c); for (let i = 0; i < 8; i++) c.push(255, 0); };
      ld(a); set(x); ld(a + 16); set(y);
      get(x); ff(); AND(); get(y); ff(); AND(); v(0x66); set(V + 34);
      get(x); i32c(8); v(0x8d); get(y); i32c(8); v(0x8d); v(0x66); set(V + 35);
      cpu.inputs.forEach((m, k) => { i32c(0); get(V + (k < 8 ? 34 : 35)); if ((k & 7) < 7) { i32c(7 - (k & 7)); v(0x6b); } v(0x64); op(0x3b, 1); leb(c, net(m.n) + j * 2); });
    }
  }

  const localsDecl = simd ? [2, NI - 1, 0x7f, NV, 0x7b] : [1, NI - 1, 0x7f];
  const body = [...localsDecl], out8 = [];
  const sec = (id, parts) => { out8.push(id); leb(out8, parts.length); for (const b of parts) out8.push(b); };
  const vec = (n, rest) => { const o = []; leb(o, n); for (const b of rest) o.push(b); return o; };
  const pages = Math.ceil(L.END / 65536);
  out8.push(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0);
  sec(1, [1, 0x60, 1, 0x7f, 1, 0x7f]); sec(3, [1, 0]);
  sec(5, (() => { const o = [1, 0]; leb(o, pages); return o; })());
  sec(7, [2, 3, 0x72, 0x75, 0x6e, 0, 0, 6, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 2, 0]);
  const fn = []; leb(fn, body.length + c.length); for (const b of body) fn.push(b); for (const b of c) fn.push(b);
  sec(10, vec(1, fn));
  return { bytes: new Uint8Array(out8), L, faultCells, lanes, simd };
}
