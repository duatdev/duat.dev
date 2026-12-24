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
import { align, meetingPoints } from './align.js';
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
// In a broken machine a dot can also be right by accident: the broken gate made ink where ink belongs.
export function explainInk(lab, run, lane, x, y) {
  const rec = lane ? run.broken : run.healthy, log = run.logs[lane], bit = 15 - (x & 15), addr = PAGE + y * run.widthWords + (x >> 4);
  const steps = [], w = decidingWrite(log, addr, bit);
  let b = bit, t = w.t, k = decode(rec.ir(t)).d;
  const add = (kind, o) => {
    if (kind === 'luck' && !rec.strike(t) && rec.strike(t + 1)) t++; // a stuck memory bit does its harm when it is next used
    steps.push({ kind, tick: t, pc: rec.pc(t) - 1 & 0xffff, ir: rec.ir(t), ...o });
  };
  add('store', { addr, value: w.v, bit, reg: k });
  if (!(rec.reg(t, k) >> bit & 1)) { add('luck', { reg: 0 }); return { kind: 'ink', x, y, lane, steps, touched: true }; }
  const back = (k) => { const u = lastWriter(rec, t, k); if (u < 0) return null; const same = rec.reg(u + 1, k) === rec.reg(t, k); t = u; return { u, same }; };
  let mode = 'bit', touched = false;
  for (let n = 0; n < 400; n++) {
    const p = back(k); if (!p) { add('lost', {}); break; }
    if (!p.same) touched = true;
    const i = decode(rec.ir(t)), A = rec.reg(t, i.s), B = rec.reg(t, i.t);
    if (mode === 'bit') { // was this ink really carried here, or did the broken gate make it out of nothing?
      const m = i.op === 'alu' ? B & 15 : i.t, at = i.fn === 'shr' ? b + m : i.fn === 'shl' ? b - m : b;
      const given = i.op === 'lw' ? rec.md(t) >> b & 1 : (i.op === 'alu' && i.fn === 'or') ? (A | B) >> b & 1 : at >= 0 && at < 16 ? A >> at & 1 : 0;
      if (!(rec.reg(t + 1, k) >> b & 1)) { while (!(rec.reg(t + 1, k) >> b & 1)) t++; add('luck', { reg: k }); break; }
      if (!given) { add('luck', { reg: k }); break; }
    }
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
class Run { // the instructions one machine carried out from the strike onward
  constructor({ rec, log }, s) {
    this.rec = rec; this.log = log; this.t = []; this.index = new Map();
    for (let t = s; t < rec.ticks; t++) if (doing(rec, t)) { this.index.set(t, this.t.length); this.t.push(t); if (rec.stopped(t)) break; }
  }
  link(other, twin, cause) { this.other = other; this.twins = twin; this.causes = cause; }
  twin(t) { const i = this.index.get(t); return i === undefined || this.twins[i] < 0 ? -1 : this.other.t[this.twins[i]]; }
  cause(t) { const i = this.index.get(t); return i === undefined ? -1 : this.causes[i]; }
  next(t) { return this.rec.pc(t + 1); }
}

export function explainDifference(lab, run, d, pair, x, y) {
  const s = d.tick, addr = PAGE + y * run.widthWords + (x >> 4), bit = 15 - (x & 15);
  const P = new Run(pair.right, s), Q = new Run(pair.wrong, s), al = align(P, Q, meetingPoints(lab.program));
  P.link(Q, al.twinP, al.causeP); Q.link(P, al.twinQ, al.causeQ);
  const inkInWrong = d.want === 0, strike = strikeDetail(lab.cpu, run, pair, s, d.cells);
  const base = { kind: d.trapped ? 'trapped' : inkInWrong ? 'extra' : 'missing', x, y, strike, decisive: d, pair };
  const nodes = new Map(), queue = [];
  let end = null, viaStrike = null;
  const push = (node, from) => { const k = `${node.type}${node.Z === P ? 'P' : 'Q'}${node.a}`; if (!nodes.has(k)) { nodes.set(k, { node, from }); queue.push(k); } };
  const finish = (from, via = null) => { if (end === null) { end = from; viaStrike = via; } };

  // Z did something that the other machine did not do at all. The parting that led there is the reason.
  const blame = (Z, t, from) => part(al.partings[Z.cause(t)], from);
  const part = (g, from) => {
    if (!g) return;
    if (!g.together || P.rec.ir(g.a) !== Q.rec.ir(g.b)) push({ type: 'derailed', Z: Q, a: g.b, b: g.a }, from);
    else push({ type: 'branch', Z: Q, a: g.b, b: g.a }, from);
  };
  const stores = (list, from) => { // the write that differs, or that only one of the machines made
    for (const [Z, t] of list) {
      const u = Z.twin(t);
      if (u < 0) { push({ type: 'store', Z, a: t, b: -1 }, from); continue; }
      if (written(Z.log, t) !== written(Z.other.log, u)) push({ type: 'store', Z, a: t, b: u }, from);
    }
  };
  // Register k was read with different values at a (in Z) and b (in the other). Where did each value come from?
  const follow = (Z, a, b, k, from) => {
    const W = Z.other, ua = lastWriter(Z.rec, a, k, s - 1), ub = lastWriter(W.rec, b, k, s - 1);
    if (ua <= s && ub <= s) {
      const on = ua === s || ub === s;                 // written by the very instruction the strike hit, or simply damaged by it
      return finish(from, { reg: k, during: on });
    }
    for (const [Y, u] of [[Z, ua], [W, ub]]) {
      if (u <= s) continue;
      const v = Y.twin(u);
      if (v < 0) blame(Y, u, from);
      else if (Y.rec.ir(u) !== Y.other.rec.ir(v)) push({ type: 'derailed', Z: Q, a: Y === Q ? u : v, b: Y === Q ? v : u }, from);
      else if (Y.rec.reg(u + 1, k) !== Y.other.rec.reg(v + 1, k)) push({ type: 'value', Z: Y, a: u, b: v, reg: k }, from);
    }
  };

  if (d.trapped) part(al.partings[0], null);
  else {
    const wp = decidingWrite(P.log, addr, bit), wq = decidingWrite(Q.log, addr, bit);
    stores((inkInWrong ? [[Q, wq], [P, wp]] : [[P, wp], [Q, wq]]).filter(([, w]) => w && w.t >= s).map(([Z, w]) => [Z, w.t]), null);
  }
  for (let h = 0; h < queue.length && end === null; h++) {
    const k = queue[h], { type, Z, a, b } = nodes.get(k).node, W = Z.other;
    if (a <= s || (b >= 0 && b <= s)) { finish(k); break; }
    if (type === 'derailed') { // a different instruction, or a different place: only the strike can do that to a healthy machine
      if (Math.min(a, b) <= s + 1) finish(k); else { const g = al.partings.find(g => g.a < (Z === P ? a : b)); if (g) part(g, k); }
      continue;
    }
    if (b < 0) { blame(Z, a, k); continue; }
    if (Z.rec.ir(a) !== W.rec.ir(b)) { push({ type: 'derailed', Z: Q, a: Z === Q ? a : b, b: Z === Q ? b : a }, k); continue; }
    const i = decode(Z.rec.ir(a));
    let any = false;
    for (const r of i.reads) if (Z.rec.reg(a, r) !== W.rec.reg(b, r)) { any = true; follow(Z, a, b, r, k); if (end !== null) break; }
    if (i.op === 'lw' && !any) { // same address, different contents
      const m = Z.rec.adr(a) & 0x7fff, last = (Y, t) => storesTo(Y.log, m).filter(w => w.t < t).pop()?.t ?? -1, ta = last(Z, a), tb = last(W, b);
      if (ta < s && tb < s) finish(k, { addr: m });
      else stores([[Z, ta], [W, tb]].filter(([, t]) => t >= s), k);
    }
  }
  const chain = [];
  for (let k = end; k; k = nodes.get(k).from) chain.push(nodes.get(k).node); // strike first, pixel last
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
  if (type === 'derailed') { o.pc = P.rec.pc(b) - 1 & 0xffff; o.pcGot = Q.rec.pc(a) - 1 & 0xffff; }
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
  // The address wires carry the adder's sum on every instruction, but it only matters when memory is really used.
  // So test it: if other words came back from memory, would anything the machine keeps or writes be different?
  const kept = v => [...o.wd.map(n => v[o.we] & v[n]), v[o.we], ...Array.from({ length: cpu.F }, (_, i) => v[cpu.cells[cpu.G + i].a])], uses = (r, f) => { const a = kept(r.v), b = kept(evaluate(cpu, state, r.md ^ 0xffff, f)); return a.some((x, i) => x !== b[i]); };
  const readsGood = uses(good, null), readsBad = uses(bad, faults), matters = readsGood || readsBad || good.v[o.we] || bad.v[o.we];
  if (matters) o.adr.forEach((n, bit) => { if (differs(n)) hit.push({ kind: 'address', bit, net: n }); });
  if (differs(o.we)) hit.push({ kind: 'store', net: o.we });
  if (bad.v[o.we]) o.wd.forEach((n, bit) => { if (differs(n)) hit.push({ kind: 'data', bit, net: n }); });
  for (let i = 0; i < cpu.F; i++) { const c = cpu.cells[cpu.G + i]; if (differs(c.a)) hit.push({ kind: 'ff', cell: c.id, name: c.name, net: c.a }); }
  for (const h of hit) for (const c of cells) {        // the gates the damage really passed through
    const p = pathThrough(cpu, good.v, bad.v, cpu.cells[c].o, h.net);
    if (p && (!h.path || p.length < h.path.length - 1)) h.path = [c, ...p];
  }
  return { tick: s, phase: rec.phase(s), pc: rec.phase(s) ? rec.pc(s) - 1 & 0xffff : rec.pc(s), ir: rec.ir(s), cells, hit, values: bad.v, differs: good.v.map((v, i) => v ^ bad.v[i]),
    misread: readsGood && readsBad && good.adr !== bad.adr && good.md !== bad.md, stores: [good.v[o.we], bad.v[o.we]], adrShould: good.adr, adrGot: bad.adr, mdShould: good.md, mdGot: bad.md };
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
