// The laboratory: runs the machine on a text, breaks it, and does the experiments behind "why".
import { Sim, buildROM, PAGE } from '../sim/engine.js';
import { Recording } from '../sim/record.js';
import { explainInk, explainDifference } from './why.js';
import { lightSteps } from './light.js';
import { stateAt, evaluate } from './nets.js';
import { spotOf, bitOf } from './spot.js';

// Some older browsers can only do 32 machines at a time instead of 128. Same answers, more slowly.
export const hasSimd = () => WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));

export class Lab {
  constructor({ cpu, program, font, maxTicks = 420000, simd = hasSimd() }) {
    Object.assign(this, { cpu, program, font, maxTicks, simd, wide: simd ? 128 : 32 });
    this.sims = new Map();
  }
  sim(key, make) { // keep the last few generated machines
    let s = this.sims.get(key);
    if (s) this.sims.delete(key); else { s = make(); if (this.sims.size > 3) this.sims.delete(this.sims.keys().next().value); }
    this.sims.set(key, s); return s;
  }
  drive(sim, until) { while (sim.tick < until) { sim.run(until - sim.tick); if (this.done(sim)) break; } }
  done(sim) { return sim.wait.every(l => sim.stopped(l)); }

  // Run the healthy machine and, if anything is broken, the damaged one beside it, recording both.
  run({ codes, widthWords, faults = [] }) {
    const { cpu } = this, cap = this.maxTicks, broken = faults.length > 0;
    const rom = buildROM({ program: this.program, font: this.font, codes, widthWords });
    const ids = faults.map(f => f.cell);
    const sim = this.sim(`run:${ids.join()}`, () => new Sim(cpu, broken
      ? { lanes: 3, record: 2, shadow: true, recTicks: cap, logCap: cap >> 3, faultCells: ids }
      : { lanes: 1, record: 1, recTicks: cap, logCap: cap >> 3 }));
    sim.reset(rom); sim.clearFaults();
    faults.forEach((f, j) => sim.setFault(j, 1, f.value));
    sim.ignoreLanes(1); sim.wait = [0]; this.drive(sim, cap);
    const healthyTicks = sim.tick, budget = Math.min(cap, Math.ceil(healthyTicks * 1.6) + 1500);
    if (broken) { sim.ignoreLanes(2); sim.wait = [0, 1]; this.drive(sim, budget); }
    const data = sim.record(), n = broken ? 2 : 1;
    const r = {
      rom, codes, widthWords, faults, healthyTicks, budget, ticks: sim.tick,
      healthy: new Recording(data, n, 0), broken: broken ? new Recording(data, n, 1) : null,
      logs: broken ? [sim.log(0), sim.log(1)] : [sim.log(0)], finished: !broken || !!sim.stopped(1), data,
    };
    this.last = r;
    return r;
  }

  // Break one gate per machine, many machines at once, and measure what each does to the page.
  // breaks: [{cell, value}], fewer than this.wide of them. already: gates that are broken in all of them.
  sweep({ codes, widthWords, breaks, already = [], rows }) {
    const cells = [...new Set([...already, ...breaks].map(f => f.cell))], at = new Map(cells.map((c, j) => [c, j]));
    const many = this.simd && breaks.length > 31; // the wide simulator only pays off for a crowd
    const sim = new Sim(this.cpu, { simd: many, lanes: many ? this.wide : 32, faultCells: cells });
    sim.reset(buildROM({ program: this.program, font: this.font, codes, widthWords })); sim.clearFaults();
    breaks.forEach((f, l) => { for (const g of already) sim.setFault(at.get(g.cell), l + 1, g.value); sim.setFault(at.get(f.cell), l + 1, f.value); });
    sim.ignoreLanes(1); sim.wait = [0]; this.drive(sim, this.maxTicks);
    const healthyTicks = sim.tick; sim.ignoreLanes(breaks.length + 1); sim.wait = [...Array(breaks.length + 1).keys()];
    this.drive(sim, Math.min(this.maxTicks, Math.ceil(healthyTicks * 1.6) + 1500));
    const words = rows * widthWords, good = sim.page(0, words).slice();
    let ink = 0; for (const w of good) ink += bits(w);
    return breaks.map((f, l) => {
      const p = sim.page(l + 1, words); let missing = 0, extra = 0;
      for (let i = 0; i < words; i++) if (p[i] !== good[i]) { missing += bits(good[i] & ~p[i]); extra += bits(p[i] & ~good[i]); }
      return { cell: f.cell, value: f.value, ink, missing, extra, finished: !!sim.stopped(l + 1) };
    });
  }

  // Finds the strike that ruined a pixel, by experiment: run many copies of the damaged machine, repair each
  // one at a different moment, and see which copies still get the pixel wrong. The answer is the last strike
  // for which "repaired just before" comes out right and "repaired just after" comes out wrong.
  // If every repair we try would have saved the pixel, right up to the end, nothing has ruined it: the machine is
  // trapped and never got that far. If only the late repairs save it, the machine lost it once and then started over.
  // upTo: only look at strikes before this one, already known to leave the pixel wrong.
  decisive(run, x, y, upTo = 0) {
    const { cpu } = this, { faults } = run, wide = this.wide;
    const ticks = []; for (let t = 0; t < run.ticks; t++) if (run.broken.strike(t)) ticks.push(t);
    if (!ticks.length) return null;
    const ids = faults.map(f => f.cell);
    const sim = this.sim(`heal:${ids.join()}`, () => new Sim(cpu, { simd: this.simd, lanes: this.wide, faultCells: ids }));
    const at0 = spotOf(run, x, y), addr = at0.addr - PAGE, { bit } = at0, want = this.pixel(run, 0, x, y);
    // Repaired machines need time to finish. One that is lost may have to walk through all of memory (two ticks
    // for each of 65,536 addresses) before it finds the program again, so be patient with any that are still going.
    const end = Math.min(this.maxTicks, run.ticks + 2 * run.healthyTicks + 132000);
    const see = l => sim.page(l, addr + 1)[addr] >> bit & 1;
    const t = settledAt(run.logs[1], PAGE + addr, bit); let settled = 0; while (settled < ticks.length && ticks[settled] <= t) settled++;
    let lo = 0, hi = upTo || ticks.length, runs = 0, first = !upTo, again = !!upTo;   // after lo strikes: right. After hi strikes: wrong.
    while (first || hi - lo > 1) {
      const n = Math.min(wide - 1, hi - lo - 1), at = [];
      const spread = (a, b, m) => { for (let k = 1; k <= m; k++) { const v = a + Math.round(k * (b - a) / (m + 1)); if (v > a && v < b && v !== at.at(-1)) at.push(v); } };
      // most of the first samples go before the moment the pixel was last settled, where the answer usually is
      if (first && settled > lo && settled < hi && n > 20) { const m = Math.round(n * .75); spread(lo, settled, m); at.push(settled); spread(settled, hi, n - m - 2); } else spread(lo, hi, n);
      if (first) at.push(hi);
      const right = this.heal(sim, run, at.map(i => ticks[i - 1] + 1), end).map(l => see(l) === want);
      runs += at.length;
      if (first && !right.includes(false)) return { trapped: true, ticks, strikes: ticks.length, runs, end, want };
      const k = first && right.at(-1) ? right.lastIndexOf(true, right.lastIndexOf(false)) : right.lastIndexOf(true);
      if (first) again = right.at(-1);
      first = false;
      hi = k + 1 < at.length ? at[k + 1] : hi; lo = k >= 0 ? at[k] : lo;
    }
    const d = { tick: ticks[hi - 1], index: hi, strikes: ticks.length, runs, end, want, again, cells: ids };
    if (faults.length > 1) this.guilty(sim, run, d, l => see(l) === want);
    return d;
  }
  // Several broken gates: which of them did it, on that tick, alone?
  guilty(sim, run, d, right) {
    const { faults, rom } = run, ids = faults.map(f => f.cell), lanes = faults.map((_, l) => l);
    sim.reset(rom); sim.clearFaults(); sim.ignoreLanes(lanes.length); sim.wait = lanes;
    lanes.forEach(l => faults.forEach((f, j) => sim.setFault(j, l, f.value)));
    const upTo = t => { while (sim.tick < t) sim.run(t - sim.tick); };
    upTo(d.tick); lanes.forEach(l => faults.forEach((_, j) => { if (j !== l) sim.setFault(j, l, null); }));
    upTo(d.tick + 1); lanes.forEach(l => sim.setFault(l, l, null));
    this.drive(sim, d.end); this.judge(d, ids, lanes, right);
  }
  judge(d, ids, lanes, right) { const guilty = lanes.filter(l => !right(l)).map(l => ids[l]); d.runs += lanes.length; d.together = !guilty.length; if (guilty.length) d.cells = guilty; }
  // Not every strike matters to a trapped machine. Repair one copy after each of the last strikes and note when
  // each copy finishes: where the finishing time jumps, that strike changed the machine's path. Latest first.
  turning(run, d) {
    const n = Math.min(this.wide - 1, d.ticks.length), from = d.ticks.length - n, ids = run.faults.map(f => f.cell), at = new Array(n + 1).fill(Infinity);
    const sim = this.sim(`heal:${ids.join()}`, () => new Sim(this.cpu, { simd: this.simd, lanes: this.wide, faultCells: ids }));
    const lanes = this.heal(sim, run, [d.ticks[from], ...d.ticks.slice(from).map(t => t + 1)], 0);
    while (sim.tick < d.end && !this.done(sim)) { sim.run(2); for (const l of lanes) if (at[l] === Infinity && sim.stopped(l)) at[l] = sim.tick; }
    return lanes.slice(1).filter(l => at[l] !== at[l - 1]).map(l => from + l - 1).reverse().slice(0, 4);
  }
  // The damaged machine as it stood at the start of tick t. A broken flip-flop hides the value it was last told to
  // hold, so the true values are worked out from the tick before.
  moment(run, t) {
    if (t <= 0) return [];
    const v = evaluate(this.cpu, stateAt(run.broken, t - 1), run.broken.md(t - 1), new Map(run.faults.map(f => [f.cell, f.value])));
    return Array.from({ length: this.cpu.F }, (_, i) => v[this.cpu.cells[this.cpu.G + i].a]);
  }
  // Run one machine per heal time. Machine k has its broken gates until heal[k], then works perfectly.
  // They are all the same until the first repair, so start there.
  heal(sim, run, heal, end) {
    const { rom, faults } = run, t0 = Math.min(...heal);
    sim.reset(rom); if (t0 > 0) sim.restore(t0, this.moment(run, t0), run.logs[1]); sim.clearFaults();
    heal.forEach((_, l) => faults.forEach((f, j) => sim.setFault(j, l, f.value)));
    sim.ignoreLanes(heal.length); sim.wait = [...heal.keys()];
    const order = [...heal.keys()].sort((a, b) => heal[a] - heal[b]);
    for (const l of order) { while (sim.tick < heal[l]) sim.run(heal[l] - sim.tick); faults.forEach((_, j) => sim.setFault(j, l, null)); }
    this.drive(sim, end);
    return [...heal.keys()];
  }
  // The two machines either side of the decisive strike, recorded: one healed just before it, one just after.
  pair(run, d) {
    const { cpu } = this, ids = run.faults.map(f => f.cell), cap = this.maxTicks;
    const sim = this.sim(`pair:${ids.join()}`, () => new Sim(cpu, { lanes: 2, record: 2, recTicks: cap, logCap: cap >> 3, faultCells: ids }));
    this.heal(sim, run, [d.tick, d.tick + 1], Math.min(cap, d.end));
    // the recording starts at the strike; what was written before it is the same for both
    let n = 0; while (n < run.logs[1].length && run.logs[1][n] < d.tick) n += 2;
    const data = sim.record(), before = run.logs[1].subarray(0, n), whole = log => { const o = new Uint32Array(n + log.length); o.set(before); o.set(log, n); return o; };
    return { right: { rec: new Recording(data, 2, 0), log: whole(sim.log(0)) }, wrong: { rec: new Recording(data, 2, 1), log: whole(sim.log(1)) }, ticks: sim.tick };
  }

  pixel(run, lane, x, y) { return bitOf(run.logs[lane], run, x, y); }

  why(x, y, run = this.last) { return lightSteps(this, run, this.trace(x, y, run)); }
  trace(x, y, run) {
    const h = this.pixel(run, 0, x, y), b = run.broken ? this.pixel(run, 1, x, y) : h;
    if (h === b) return b ? explainInk(this, run, run.broken ? 1 : 0, x, y) : { kind: 'blank', x, y, steps: [] };
    const d = this.decisive(run, x, y), ruined = d => explainDifference(this, run, d, this.pair(run, d), x, y);
    if (!d.trapped) return ruined(d);
    const loop = loopOf(run.broken, run.ticks, this.program.words.length), last = d.ticks.length - 1;
    // Find a strike that shows how it is trapped. For a frozen or circling machine that is a late one. A machine
    // that has left its program is wandering, and what matters is the strike that threw it out.
    const before = t => { const c = []; for (let i = last; i >= 0 && c.length < 6; i--) if (d.ticks[i] <= t) c.push(i); return c; };
    let e = null, tests = d.runs;
    for (const list of [() => loop.lost ? before(loop.left + 1) : [], () => [last], () => this.turning(run, d)]) {
      for (const i of list()) {
        const one = { ...d, tick: d.ticks[i], index: i + 1, cells: run.faults.map(f => f.cell) }, pair = this.pair(run, one);
        // These are two more repair times. If either leaves the pixel wrong, something did ruin it, and we look there.
        const see = m => bitOf(m.log, run, x, y);
        const bad = see(pair.right) !== d.want ? i : see(pair.wrong) !== d.want ? i + 1 : 0;
        if (bad) return ruined(this.decisive(run, x, y, bad));
        e = explainDifference(this, run, one, pair, x, y); tests += 2;
        if (loop.frozen) e = { ...e, steps: [], short: [], viaStrike: null, complete: e.strike.hit.length > 0 };
        if (e.complete) break;
      }
      if (e?.complete) break;
    }
    return { ...e, loop, decisive: { ...e.decisive, runs: tests } };
  }
}

// What a trapped machine was doing when we stopped it: frozen, lost outside its program, or repeating itself.
function loopOf(rec, ticks, size) {
  if (rec.stopped(ticks - 1)) return { frozen: true, pcs: [] };
  const at = t => rec.pc(t) - 1 & 0x7fff, pcs = new Set(); let left = -1;
  for (let t = Math.max(0, ticks - 1500); t < ticks; t++) if (rec.phase(t)) pcs.add(at(t));
  if (Math.max(...pcs) >= size) { // lost: when did it last step outside?
    for (let t = ticks - 1, out = false; t >= 0 && left < 0; t--) if (rec.phase(t)) { if (at(t) >= size) out = true; else if (out) left = t; }
    return { lost: true, left: Math.max(left, 0), pcs: [] };
  }
  return { pcs: [...pcs].sort((a, b) => a - b) };
}

// When one bit of memory last changed for good.
function settledAt(log, a, bit) {
  let t = Infinity, v = -1;
  for (let i = log.length - 2; i >= 0; i -= 2) if (log[i + 1] >>> 16 === a) { const b = log[i + 1] >> bit & 1; if (v < 0) v = b; if (b !== v) break; t = log[i]; }
  return t;
}
// Final value of one word of the page, from the list of writes.
export function pageOf(log, widthWords, addr) {
  const a = PAGE + addr;
  for (let i = log.length - 2; i >= 0; i -= 2) if (log[i + 1] >>> 16 === a) return log[i + 1] & 0xffff;
  return 0;
}

function bits(w) { w -= w >> 1 & 0x5555; w = (w & 0x3333) + (w >> 2 & 0x3333); w = w + (w >> 4) & 0x0f0f; return w + (w >> 8) & 31; }
