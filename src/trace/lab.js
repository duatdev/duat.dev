// The laboratory: runs the machine on a text, breaks it, and does the experiments behind "why".
import { Sim, buildROM, PAGE } from '../sim/engine.js';
import { Recording } from '../sim/record.js';
import { explainInk, explainDifference } from './why.js';

export class Lab {
  constructor({ cpu, program, font, maxTicks = 420000 }) {
    Object.assign(this, { cpu, program, font, maxTicks });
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

  // Finds the strike that ruined a pixel, by experiment: run many copies of the damaged machine, repair each
  // one at a different moment, and see which copies still get the pixel wrong. The answer is the last strike
  // for which "repaired just before" comes out right and "repaired just after" comes out wrong.
  // If every repair we try would have saved the pixel, right up to the end, nothing has ruined it: the machine is
  // trapped and never got that far. If only the late repairs save it, the machine lost it once and then started over.
  decisive(run, x, y) {
    const { cpu } = this, { rom, widthWords, faults } = run, wide = 128;
    const ticks = []; for (let t = 0; t < run.ticks; t++) if (run.broken.strike(t)) ticks.push(t);
    if (!ticks.length) return null;
    const ids = faults.map(f => f.cell);
    const sim = this.sim(`heal:${ids.join()}`, () => new Sim(cpu, { simd: true, faultCells: ids }));
    const addr = y * widthWords + (x >> 4), bit = 15 - (x & 15), want = this.pixel(run, 0, x, y);
    // Repaired machines need time to finish. One that is lost may have to walk through all of memory (two ticks
    // for each of 65,536 addresses) before it finds the program again, so be patient with any that are still going.
    const end = Math.min(this.maxTicks, run.ticks + 2 * run.healthyTicks + 132000);
    const see = l => sim.page(l, addr + 1)[addr] >> bit & 1;
    let lo = 0, hi = ticks.length, runs = 0, first = true, again = false;   // after lo strikes: right. After hi strikes: wrong.
    while (first || hi - lo > 1) {
      const n = Math.min(wide - 1, hi - lo - 1), at = [];
      for (let k = 1; k <= n; k++) { const v = lo + Math.round(k * (hi - lo) / (n + 1)); if (v > lo && v < hi && v !== at.at(-1)) at.push(v); }
      if (first) at.push(hi);
      const right = this.heal(sim, rom, faults, at.map(i => ticks[i - 1] + 1), end).map(l => see(l) === want);
      runs += at.length;
      if (first && !right.includes(false)) return { trapped: true, ticks, strikes: ticks.length, runs, end, want };
      const k = first && right.at(-1) ? right.lastIndexOf(true, right.lastIndexOf(false)) : right.lastIndexOf(true);
      if (first) again = right.at(-1);
      first = false;
      hi = k + 1 < at.length ? at[k + 1] : hi; lo = k >= 0 ? at[k] : lo;
    }
    const d = { tick: ticks[hi - 1], index: hi, strikes: ticks.length, runs, end, want, again, cells: ids };
    if (faults.length > 1) {                           // several broken gates: which of them did it, on that tick, alone?
      const lanes = faults.map((_, l) => l);
      sim.reset(rom); sim.clearFaults(); sim.ignoreLanes(lanes.length); sim.wait = lanes;
      lanes.forEach(l => faults.forEach((f, j) => sim.setFault(j, l, f.value)));
      const upTo = t => { while (sim.tick < t) sim.run(t - sim.tick); };
      upTo(d.tick); lanes.forEach(l => faults.forEach((_, j) => { if (j !== l) sim.setFault(j, l, null); }));
      upTo(d.tick + 1); lanes.forEach(l => sim.setFault(l, l, null));
      this.drive(sim, end);
      const guilty = lanes.filter(l => see(l) !== want).map(l => ids[l]);
      d.runs += lanes.length; d.together = !guilty.length; if (guilty.length) d.cells = guilty;
    }
    return d;
  }
  // Not every strike matters to a trapped machine. Repair one copy after each of the last strikes and note when
  // each copy finishes: where the finishing time jumps, that strike changed the machine's path. Latest first.
  turning(run, d) {
    const n = Math.min(127, d.ticks.length), from = d.ticks.length - n, ids = run.faults.map(f => f.cell), at = new Array(n + 1).fill(Infinity);
    const sim = this.sim(`heal:${ids.join()}`, () => new Sim(this.cpu, { simd: true, faultCells: ids }));
    const lanes = this.heal(sim, run.rom, run.faults, [d.ticks[from], ...d.ticks.slice(from).map(t => t + 1)], 0);
    while (sim.tick < d.end && !this.done(sim)) { sim.run(8); for (const l of lanes) if (at[l] === Infinity && sim.stopped(l)) at[l] = sim.tick; }
    return lanes.slice(1).filter(l => Math.abs(at[l] - at[l - 1]) > 8).map(l => from + l - 1).reverse().slice(0, 4);
  }
  // Run one machine per heal time. Machine k has its broken gates until heal[k], then works perfectly.
  heal(sim, rom, faults, heal, end) {
    sim.reset(rom); sim.clearFaults();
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
    this.heal(sim, run.rom, run.faults, [d.tick, d.tick + 1], Math.min(cap, d.end));
    const data = sim.record();
    return { right: { rec: new Recording(data, 2, 0), log: sim.log(0) }, wrong: { rec: new Recording(data, 2, 1), log: sim.log(1) }, ticks: sim.tick };
  }

  pixel(run, lane, x, y) { return pageOf(run.logs[lane], run.widthWords, y * run.widthWords + (x >> 4)) >> (15 - (x & 15)) & 1; }

  why(x, y, run = this.last) {
    const h = this.pixel(run, 0, x, y), b = run.broken ? this.pixel(run, 1, x, y) : h;
    if (h === b) return b ? explainInk(this, run, run.broken ? 1 : 0, x, y) : { kind: 'blank', x, y, steps: [] };
    const d = this.decisive(run, x, y);
    if (!d.trapped) return explainDifference(this, run, d, this.pair(run, d), x, y);
    // Trapped: find a late strike that sent the machine round once more, and explain that instead.
    const about = i => { const one = { ...d, tick: d.ticks[i], index: i + 1, cells: run.faults.map(f => f.cell) }; return explainDifference(this, run, one, this.pair(run, one), x, y); };
    let e = about(d.ticks.length - 1);
    if (!e.complete) for (const i of this.turning(run, d)) { e = about(i); if (e.complete) break; }
    return { ...e, loop: loopOf(run.broken, run.ticks) };
  }
}

// The instructions a trapped machine keeps repeating, or none if it has frozen altogether.
function loopOf(rec, ticks) {
  const pcs = new Set(); let laps = 0;
  if (rec.stopped(ticks - 1)) return { frozen: true, pcs: [], laps: 0 };
  for (let t = Math.max(0, ticks - 1500); t < ticks; t++) if (rec.phase(t)) pcs.add(rec.pc(t) - 1 & 0xffff);
  const mark = Math.min(...pcs); let since = ticks;
  for (let t = ticks - 1; t >= 0; t--) if (rec.phase(t)) { const pc = rec.pc(t) - 1 & 0xffff; if (!pcs.has(pc)) break; since = t; if (pc === mark) laps++; }
  return { frozen: false, pcs: [...pcs].sort((a, b) => a - b), laps, since };
}

// Final value of one word of the page, from the list of writes.
export function pageOf(log, widthWords, addr) {
  const a = PAGE + addr;
  for (let i = log.length - 2; i >= 0; i -= 2) if (log[i + 1] >>> 16 === a) return log[i + 1] & 0xffff;
  return 0;
}
