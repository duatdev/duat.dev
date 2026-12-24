// "Why" on a machine that never stops.
//
// The tracer in lab.js wants a run with a beginning and an end. The gates' program goes round and round, but it does have a beginning:
// the top of the page. So one round is taken out of the machine's life. It begins with a copy of the whole machine, and ends when the
// machine is back at the top, where the program is changed to stop. Everything in between is the real program on the real gates, with
// the same gates broken at the same ticks as they were for the visitor.
//
// Ticks are counted from the beginning of the round. Tick 0 stands for everything that was already in memory.
import { Sim } from '../sim/engine.js';
import { Recording } from '../sim/record.js';
import { OPS } from '../hdl/cpu.js';
import { Lab } from './lab.js';
import { stateAt, evaluate } from './nets.js';
import { bitOf } from './spot.js';

const HALT = OPS.indexOf('halt') << 12, PAGE = 0x4000;

export class LoopLab extends Lab {
  // round: { rom, ram, bits: the machine as it stood. events: [{ t, faults }], from tick t on exactly these gates are broken.
  //   ticks: how far the visitor's machine got at least. spot(x, y): which bit of memory is asked about. }
  run(round) {
    const { cpu, program } = this, { labels } = program, rom = round.rom.slice(); rom[labels.main] = HALT;
    if (!round.program) { const words = program.words.slice(); words[labels.main] = HALT; this.once ||= { ...program, words, meet: null }; }
    const events = round.events.map(e => ({ t: e.t + 1, faults: e.faults })).sort((a, b) => a.t - b.t), all = new Map(); for (const e of events) for (const f of e.faults) all.set(f.cell, f);
    const faults = [...all.values()], ids = faults.map(f => f.cell), cap = this.maxTicks, n = [];
    for (let i = 0; i < round.ram.length; i++) if (round.ram[i]) n.push(0, ((PAGE + i) << 16 | round.ram[i]) >>> 0);
    const run = { ...round, rom, events, faults, program: this.once, before: Uint32Array.from(n), bits: Array.from(round.bits), budget: cap };
    const sim = this.sim(`run:${ids.join()}`, () => new Sim(cpu, { lanes: 3, record: 2, shadow: true, recTicks: cap, logCap: cap >> 3, faultCells: ids }));
    this.begin(sim, run); sim.ignoreLanes(2); sim.wait = [0, 1];
    this.follow(sim, run, [1], [Infinity], Math.min(cap, round.ticks + 1));
    while (sim.tick < cap && !sim.stopped(0)) sim.run(Math.min(2000, cap - sim.tick));
    const data = sim.record(), whole = l => { const g = sim.log(l), o = new Uint32Array(n.length + g.length); o.set(run.before); o.set(g, n.length); return o; };
    Object.assign(run, { data, ticks: sim.tick, healthy: new Recording(data, 2, 0), broken: new Recording(data, 2, 1), logs: [whole(0), whole(1)], finished: !!sim.stopped(1) });
    let h = 1; while (h < run.ticks && !run.healthy.stopped(h)) h++; run.healthyTicks = h; run.ok = h < run.ticks || !!sim.stopped(0);
    this.last = run; return run;
  }
  begin(sim, run) { sim.reset(run.rom); sim.restore(1, run.bits, run.before); sim.clearFaults(); }
  // What is broken at tick t.
  brokenAt(run, t) { let f = []; for (const e of run.events) if (e.t <= t) f = e.faults; return f; }
  set(sim, run, lane, faults) { run.faults.forEach((f, j) => { const g = faults.find(q => q.cell === f.cell); sim.setFault(j, lane, g ? g.value : null); }); }
  // Let these machines go through the same breaks as the visitor's, each until its own moment of repair.
  follow(sim, run, lanes, heal, until) {
    const stops = [...new Set([sim.tick, ...run.events.map(e => e.t), ...heal])].filter(t => t >= sim.tick && t < until).sort((a, b) => a - b);
    for (const t of stops) { while (sim.tick < t) if (!sim.run(t - sim.tick)) return; const f = this.brokenAt(run, t); lanes.forEach((l, i) => this.set(sim, run, l, t < heal[i] ? f : [])); }
    if (until < Infinity) this.drive(sim, until);
  }
  moment(run, t) {
    if (t <= 1) return run.bits; const f = this.brokenAt(run, t - 1);
    const v = evaluate(this.cpu, stateAt(run.broken, t - 1), run.broken.md(t - 1), new Map(f.map(x => [x.cell, x.value]))); return Array.from({ length: this.cpu.F }, (_, i) => v[this.cpu.cells[this.cpu.G + i].a]);
  }
  heal(sim, run, heal, end) {
    const t0 = Math.max(1, Math.min(...heal)), lanes = [...heal.keys()];
    sim.reset(run.rom); sim.restore(t0, this.moment(run, t0), run.logs[1]); sim.clearFaults(); sim.ignoreLanes(heal.length); sim.wait = lanes;
    this.follow(sim, run, lanes, heal, Math.max(...heal) + 1); for (const l of lanes) this.set(sim, run, l, []);
    this.drive(sim, end); return lanes;
  }
  guilty(sim, run, d, right) {
    const now = this.brokenAt(run, d.tick), ids = now.map(f => f.cell); d.cells = ids; if (now.length < 2) return; const lanes = now.map((_, l) => l);
    sim.reset(run.rom); sim.restore(d.tick, this.moment(run, d.tick), run.logs[1]); sim.clearFaults(); sim.ignoreLanes(lanes.length); sim.wait = lanes;
    lanes.forEach(l => this.set(sim, run, l, [now[l]])); sim.run(1); lanes.forEach(l => this.set(sim, run, l, [])); this.drive(sim, d.end);
    this.judge(d, ids, lanes, right);
  }
  pair(run, d) { const p = super.pair(run, d), sim = this.sim(`pair:${run.faults.map(f => f.cell).join()}`); p.done = !!sim.stopped(0) && !!sim.stopped(1); return p; }
  pixel(run, lane, x, y) { return bitOf(run.logs[lane], run, x, y); }
}
