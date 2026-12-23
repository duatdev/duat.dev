// Answers "why is this pixel like this?" from recordings of the machine.
//
// A pixel that came out right: follow its bit back through the instructions that carried it,
// to the font and to the character that was typed.
//
// A pixel that came out wrong: lab.js has already found, by experiment, the one tick at which the
// broken gate ruined it. We then have two recordings that are identical up to that tick and healthy
// after it. Walking back from the pixel, we only ever step to something that differs between the two.
import { OPS, FNS } from '../hdl/cpu.js';
import { FONT, TEXT, PAGE } from '../sim/engine.js';
import { stateAt, evaluate, pathThrough, word } from './nets.js';

export function decode(w) {
  const op = OPS[w >> 12] || 'none', d = w >> 9 & 7, s = w >> 6 & 7, t = w >> 3 & 7, fn = FNS[w & 7];
  const s6 = (w & 63) << 26 >> 26;
  const writes = ['alu', 'addi', 'li', 'lui', 'lw', 'jal', 'alui', 'andi'].includes(op) ? d : 0;
  const reads = op === 'alu' ? [s, t] : ['addi', 'andi', 'alui', 'lw', 'jr'].includes(op) ? [s] : op === 'sw' ? [s, d] : op === 'bz' || op === 'bnz' ? [d] : [];
  return { op, d, s, t, fn, s6, writes, reads: [...new Set(reads.filter(Boolean))], branch: op === 'bz' || op === 'bnz' || op === 'jr' };
}

const doing = (rec, t) => rec.phase(t) === 1;
export function lastWriter(rec, t, k, floor = -1) {
  for (let u = t - 1; u > floor; u--) if (doing(rec, u) && decode(rec.ir(u)).writes === k) return u;
  return -1;
}
function storesTo(log, addr) { const a = []; for (let i = 0; i < log.length; i += 2) if (log[i + 1] >>> 16 === addr) a.push({ t: log[i], v: log[i + 1] & 0xffff }); return a; }
// Address and value of the write made at tick t, as memory received it.
function written(log, t) { for (let i = 0; i < log.length; i += 2) if (log[i] === t) return log[i + 1]; return -1; }
// The write that gave a bit its final value.
function decidingWrite(log, addr, bit) {
  const w = storesTo(log, addr); let i = w.length - 1;
  if (i < 0) return null;
  const v = w[i].v >> bit & 1;
  while (i > 0 && (w[i - 1].v >> bit & 1) === v) i--;
  return { ...w[i], bit: v };
}

// ---------- a pixel that is as it should be ----------
export function explainInk(lab, run, lane, x, y) {
  const rec = lane ? run.broken : run.healthy, log = run.logs[lane], bit = 15 - (x & 15), addr = PAGE + y * run.widthWords + (x >> 4);
  const steps = [], w = decidingWrite(log, addr, bit);
  let b = bit, t = w.t, k = decode(rec.ir(t)).d;
  const add = (kind, o) => { steps.push({ kind, tick: t, pc: rec.pc(t) - 1 & 0xffff, ir: rec.ir(t), ...o }); };
  add('store', { addr, value: w.v, bit, reg: k });
  const back = (k) => { const u = lastWriter(rec, t, k); if (u < 0) return null; const same = rec.reg(u + 1, k) === rec.reg(t, k); t = u; return { u, same }; };
  let mode = 'bit', touched = false;
  for (let n = 0; n < 400; n++) {
    const p = back(k); if (!p) { add('lost', {}); break; }
    if (!p.same) touched = true;
    const i = decode(rec.ir(t)), A = rec.reg(t, i.s), B = rec.reg(t, i.t);
    if (mode === 'bit') {
      if (i.op === 'alu' && i.fn === 'or') { const old = B >> b & 1 ? A : B; add('combine', { bit: b, ink: B >> b & 1 ? B : A, old, value: A | B }); k = B >> b & 1 ? i.t : i.s; }
      else if (i.op === 'alu' && i.fn === 'shr') { const m = B & 15; add('slide', { bit: b, by: m, before: A, after: rec.reg(t + 1, i.d) }); b += m; k = i.s; }
      else if ((i.op === 'alu' || i.op === 'alui') && i.fn === 'shl') { const m = i.op === 'alu' ? B & 15 : i.t; add('spill', { bit: b, by: m, before: A, after: rec.reg(t + 1, i.d) }); b -= m; k = i.s; }
      else if (i.op === 'lw') {
        const a = rec.adr(t) & 0x7fff;
        if (a >= FONT && a < FONT + 0x1000) { add('font', { addr: a, ch: a - FONT >> 4, row: (a & 15) - 1, col: 15 - b, bits: rec.md(t) }); k = i.s; mode = 'letter'; }
        else if (a >= 0x4000) { const st = storesTo(log, a).filter(s => s.t < t).pop(); if (!st) { add('lost', {}); break; } t = st.t; k = decode(rec.ir(t)).d; }
        else { add('stray', { addr: a, bits: rec.md(t) }); break; }
      } else { add('stray', {}); break; }
    } else {
      if (i.op === 'lw') {
        const a = rec.adr(t) & 0x7fff;
        if (a >= TEXT && a < 0x4000) { add('text', { addr: a, index: a - TEXT, ch: rec.md(t) }); break; }
        if (a >= 0x4000) { const st = storesTo(log, a).filter(s => s.t < t).pop(); if (!st) { add('lost', {}); break; } t = st.t; k = decode(rec.ir(t)).d; continue; }
        add('stray', { addr: a }); break;
      }
      if (i.op === 'alui' && i.fn === 'shl') add('find', { from: A, value: rec.reg(t + 1, i.d) });
      if (i.op === 'alu') { const u = lastWriter(rec, t, i.t), c = u >= 0 && ['lui', 'li'].includes(decode(rec.ir(u)).op); k = c ? i.s : i.t; if (!i.t || !k) k = i.s; }
      else if (i.reads.length) k = i.reads[0];
      else { add('stray', {}); break; }
    }
  }
  return { kind: 'ink', x, y, lane, steps, touched };
}

// ---------- a pixel that is wrong ----------
class Events { // instructions done by one machine from the strike onward, and the n-th time each address was reached
  constructor(rec, log, s) {
    this.rec = rec; this.log = log; this.t = []; this.by = new Map(); this.ord = new Map();
    for (let t = s; t < rec.ticks; t++) if (doing(rec, t)) {
      const pc = rec.pc(t); let l = this.by.get(pc); if (!l) this.by.set(pc, l = []);
      this.ord.set(t, l.length); l.push(t); this.t.push(t);
      if (rec.stopped(t)) break;
    }
  }
  twin(other, t) { const l = other.by.get(this.rec.pc(t)); return l && this.ord.has(t) ? l[this.ord.get(t)] ?? -1 : -1; }
  next(t) { return this.rec.pc(t + 1); }
  before(t) { let lo = 0, hi = this.t.length; while (lo < hi) { const m = lo + hi >> 1; if (this.t[m] < t) lo = m + 1; else hi = m; } return lo - 1; }
}

export function explainDifference(lab, run, d, pair, x, y) {
  const s = d.tick, addr = PAGE + y * run.widthWords + (x >> 4), bit = 15 - (x & 15);
  const P = new Events(pair.right.rec, pair.right.log, s), Q = new Events(pair.wrong.rec, pair.wrong.log, s);
  const wp = decidingWrite(P.log, addr, bit), wq = decidingWrite(Q.log, addr, bit);
  const inkInWrong = d.want === 0;
  // start from the machine that put ink here, unless it did so before the strike; then from whichever changed it later
  const cand = [[inkInWrong ? Q : P, inkInWrong ? wq : wp], [inkInWrong ? P : Q, inkInWrong ? wp : wq]].filter(([, w]) => w && w.t >= s);
  const strike = strikeDetail(lab.cpu, run, pair, s, d.cells);
  const base = { kind: d.trapped ? 'trapped' : inkInWrong ? 'extra' : 'missing', x, y, strike, decisive: d, pair };
  const key = (Z, a, b) => `${Z === P ? 'P' : 'Q'}${a},${b}`;
  const parent = new Map(), queue = [];
  const push = (node, from) => { const k = key(node.Z, node.a, node.b) + node.type; if (!parent.has(k)) { parent.set(k, { node, from }); queue.push(k); } };
  let end = null, viaStrike = null;

  const control = (Z, tz, from) => { // Z did something at tz that the other machine did not: which decision sent it there?
    const W = Z === P ? Q : P;
    for (let i = Z.before(tz); i >= 0; i--) {
      const t = Z.t[i]; if (t <= s) break;
      if (!decode(Z.rec.ir(t)).branch) continue;
      const u = Z.twin(W, t);
      if (u < 0 || Z.next(t) === W.next(u) || Z.rec.ir(t) !== W.rec.ir(u)) continue;
      if (place(Z, t) !== place(W, u)) continue;
      return push({ type: 'branch', Z, a: t, b: u }, from);
    }
    parting(Z, tz, from);
  };
  const parting = (Z, tz, from) => { // the first moment the two machines went different ways
    const W = Z === P ? Q : P;
    for (let i = 0; i < Math.min(Z.t.length, W.t.length); i++) {
      const t = Z.t[i], u = W.t[i];
      if (Z.rec.pc(t) !== W.rec.pc(u) || Z.rec.ir(t) !== W.rec.ir(u)) { if (t <= tz) push({ type: 'derailed', Z: Q, a: Q === Z ? t : u, b: Q === Z ? u : t }, from); return; }
      if (Z.next(t) !== W.next(u)) { if (t < tz) push({ type: 'branch', Z, a: t, b: u }, from); return; }
    }
  };
  const place = (Z, t) => { const st = storesTo(Z.log, 0x7fff).filter(w => w.t < t).pop(); return `${Z.rec.reg(t, 1)}|${st ? st.v : 0}`; };
  const follow = (Z, a, b, k, from) => { // register k differs when read at tick a in Z and tick b in the other
    const W = Z === P ? Q : P, ua = lastWriter(Z.rec, a, k, s - 1), ub = lastWriter(W.rec, b, k, s - 1);
    if (ua <= s && ub <= s) { end = from; viaStrike = { reg: k }; return true; }
    if (ua > s && Z.twin(W, ua) === ub) { push({ type: 'value', Z, a: ua, b: ub, reg: k }, from); return false; }
    // the same line of the program, but one machine read a different instruction there
    for (const [Y, u] of [[Z, ua], [W, ub]]) { const V = Y === P ? Q : P, x = u > s ? Y.twin(V, u) : -1; if (x > s && Y.rec.ir(u) !== V.rec.ir(x)) { push({ type: 'derailed', Z: Q, a: Y === Q ? u : x, b: Y === Q ? x : u }, from); return false; } }
    const matched = ua > s && Z.twin(W, ua) >= 0 && Z.twin(W, ua) < b;
    if (ua > s && !matched) control(Z, ua, from); else if (ub > s) control(W, ub, from); else if (ua > s) control(Z, ua, from);
    return false;
  };

  // A write that both machines made, to the same place with the same value, cannot be the difference.
  const stores = (list, from) => {
    const real = list.filter(([Z, a]) => { const W = Z === P ? Q : P, b = Z.twin(W, a); return b < 0 || Z.rec.ir(a) !== W.rec.ir(b) || written(Z.log, a) !== written(W.log, b); });
    for (const [Z, a] of real) push({ type: 'store', Z, a, b: Z.twin(Z === P ? Q : P, a) }, from);
    if (!real.length && list.length) parting(list[0][0], Infinity, from);
  };
  if (d.trapped) parting(Q, Infinity, null);
  else stores(cand.map(([Z, w]) => [Z, w.t]), null);

  search: for (let h = 0; h < queue.length && h < 20000; h++) {
    const k = queue[h], { node } = parent.get(k), { type, Z, a, b } = node, W = Z === P ? Q : P;
    if (a <= s || type === 'derailed') { end = k; break; }
    if (b < 0) { control(Z, a, k); continue; }
    if (b <= s) { end = k; break; }
    const i = decode(Z.rec.ir(a));
    if (Z.rec.ir(a) !== W.rec.ir(b)) { end = k; break; }
    let any = false;
    for (const r of i.reads) if (Z.rec.reg(a, r) !== W.rec.reg(b, r)) { any = true; if (follow(Z, a, b, r, k)) break search; }
    if (i.op === 'lw' && !any) { // same address, different contents
      const m = Z.rec.adr(a) & 0x7fff, wa = storesTo(Z.log, m).filter(w => w.t < a).pop(), wb = storesTo(W.log, m).filter(w => w.t < b).pop();
      const ta = wa ? wa.t : -1, tb = wb ? wb.t : -1;
      if (ta <= s && tb <= s) { end = k; viaStrike = { addr: m }; break; }
      stores([[Z, ta], [W, tb]].filter(([, t]) => t > s), k);
      any = true;
    }
    if (!any) control(Z, a, k);
  }
  const chain = [];
  for (let k = end; k; k = parent.get(k).from) chain.push(parent.get(k).node); // strike first, pixel last
  const steps = chain.map(n => describe(n, P, Q));
  return { ...base, complete: end !== null, viaStrike, steps, short: collapse(steps) };
}

function describe({ type, Z, a, b, reg }, P, Q) {
  const W = Z === P ? Q : P, r = Z.rec, i = decode(r.ir(a));
  const val = (E, t) => t < 0 ? null : type === 'store' ? (x => x < 0 ? null : x & 0xffff)(written(E.log, t)) : i.writes ? E.rec.reg(t + 1, i.writes) : null;
  const o = { type, machine: Z === P ? 'right' : 'wrong', tick: a, otherTick: b, pc: r.pc(a) - 1 & 0xffff, ir: r.ir(a), op: i.op, reg: reg || i.writes };
  const mine = val(Z, a), other = val(W, b);
  o.should = Z === P ? mine : other; o.got = Z === P ? other : mine;
  if (type === 'store') { const at = (E, t) => { const x = t < 0 ? -1 : written(E.log, t); return x < 0 ? null : x >>> 16; }; o.addrShould = Z === P ? at(P, a) : at(P, b); o.addrGot = Z === Q ? at(Q, a) : at(Q, b); }
  if (type === 'branch') { o.toShould = Z === P ? P.next(a) : P.next(b); o.toGot = Z === Q ? Q.next(a) : Q.next(b); }
  return o;
}

// What exactly happened at the strike: every wire in the chip is worked out twice for that one tick, with the
// broken gates and without, and the differences are followed from the broken gate to what it corrupted.
// The starting state comes from the copy repaired just before the strike: a broken flip-flop hides what it was told to hold.
export function strikeDetail(cpu, run, pair, s, cells) {
  const { rec, log } = pair.right, state = stateAt(rec, s), all = new Map(run.faults.map(f => [f.cell, f.value])), faults = new Map(cells.map(c => [c, all.get(c)]));
  const memory = a => { if (!(a & 0x4000)) return run.rom[a]; const w = storesTo(log, a).filter(w => w.t < s).pop(); return w ? w.v : 0; };
  const settle = f => { const adr = word(evaluate(cpu, state, 0, f), cpu.out.adr); return { adr, md: memory(adr), v: evaluate(cpu, state, memory(adr), f) }; };
  const bad = settle(faults), good = settle(null), hit = [];
  const differs = n => bad.v[n] !== good.v[n], o = cpu.out;
  o.adr.forEach((n, bit) => { if (differs(n)) hit.push({ kind: 'address', bit, net: n }); });
  if (differs(o.we)) hit.push({ kind: 'store', net: o.we });
  if (bad.v[o.we]) o.wd.forEach((n, bit) => { if (differs(n)) hit.push({ kind: 'data', bit, net: n }); });
  for (let i = 0; i < cpu.F; i++) { const c = cpu.cells[cpu.G + i]; if (differs(c.a)) hit.push({ kind: 'ff', cell: c.id, name: c.name, net: c.a }); }
  for (const h of hit) for (const c of cells) {        // the gates the damage really passed through
    const p = pathThrough(cpu, good.v, bad.v, cpu.cells[c].o, h.net);
    if (p && (!h.path || p.length < h.path.length - 1)) h.path = [c, ...p];
  }
  return { tick: s, phase: rec.phase(s), pc: rec.phase(s) ? rec.pc(s) - 1 & 0xffff : rec.pc(s), ir: rec.ir(s), cells, hit,
    adrShould: good.adr, adrGot: bad.adr, mdShould: good.md, mdGot: bad.md };
}

// Long chains repeat themselves (one step per letter, one per row). Fold each loop into a single step with a count,
// and drop steps that only park a value in memory and pick it up again.
export function collapse(steps) {
  let a = steps.filter((s, i) => !(i > 0 && i < steps.length - 1 && (isParking(s) || (s.op === 'addi' && (s.ir & 63) === 0))));
  for (let i = 0; i < a.length; i++) {
    let j = a.length - 1; while (j > i && a[j].pc !== a[i].pc) j--;
    if (j > i) { const n = a.slice(i, j + 1).filter(s => s.pc === a[i].pc).length; a = [...a.slice(0, i), a[i], { ...a[j], times: n - 1 }, ...a.slice(j + 1)]; i++; }
  }
  return a;
}
const isParking = s => (s.type === 'store' && s.addrShould !== null && (s.addrShould >= 0x7f00 || s.addrGot >= 0x7f00)) || (s.type === 'value' && s.op === 'lw' && [-1, -2].includes((s.ir & 63) << 26 >> 26));
