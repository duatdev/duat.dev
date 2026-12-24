// What was done to the machine since it was last whole, tick by tick. The machine never does anything by chance, so the same start and
// the same touches at the same ticks give the same machine again. That is what "why" and a shared link are made from.
import { Live } from '../sim/live.js';
import { LoopLab } from '../trace/loop.js';
import { GateTeller } from './tell.js';
import { ram } from './rom.js';

const PAGE = 0x4000;

export class Story {
  constructor(keeper) { this.K = keeper; this.begin(); }
  begin() { const { K } = this; this.base = { ...K.save(), rom: K.live.rom.slice() }; this.events = []; }
  note(faults) { this.events.push({ now: this.K.now, faults: faults.map(f => ({ cell: f.cell, value: f.value })) }); }        // from now on these gates are broken
  wrote(cells) { this.events.push({ now: this.K.now, rom: cells }); }                                                       // the visitor typed or pressed: [address, value]

  // Live through it again on a second machine, and cut it into rounds. Each begins just after the machine stood at the top of the page.
  rounds(until = this.K.now) {
    const { K, base } = this, main = K.L.main, m = new Live(K.cpu, base.rom), out = []; m.ram.set(base.ram); m.bits = base.bits; let now = base.now, faults = [], cur = null, fresh = false;
    const open = () => { cur = { now, bits: m.bits, ram: m.ram.slice(), rom: m.rom.slice(), events: [{ t: 0, faults }] }; out.push(cur); if (out.length > 60) out.splice(1, 1); };
    open(); m.stop = main; const list = [...this.events, { now: until, end: true }];
    for (const e of list) {
      while (now < e.now) {
        if (m.word(0) === main && !m.phase) { const n = m.run(Math.min(2, e.now - now)); now += n; fresh = n === 2; if (cur) cur.ticks = now - cur.now; if (fresh) open(); continue; }
        now += m.run(e.now - now);
      }
      if (e.end) break;
      if (e.faults) { faults = e.faults; m.break(faults); m.stop = main; cur.events.push({ t: now - cur.now, faults }); }
      if (e.rom) { for (const [a, v] of e.rom) m.rom[a] = v; cur.changed = true; }
    }
    if (cur) cur.ticks = now - cur.now; this.replay = { m, now }; return out.filter(r => r.ticks > 0);
  }

  // Why is the gate open? The bolt is one word of memory: find the round in which it was drawn back, and ask about that word.
  whyOpen() {
    const at = ram('bolt'), rounds = this.rounds(), i = rounds.findIndex((r, k) => !r.ram[at] && (k + 1 < rounds.length ? rounds[k + 1].ram[at] : this.replay.m.ram[at])); if (i < 0) return null;
    return this.ask(rounds[i], () => ({ addr: PAGE + at, bit: 0 }), { bolt: true });
  }
  // Why is this dot wrong? It was last written in this round or in the one before.
  whyDot(x, y) {
    const { cols } = this.K.page, spot = { addr: PAGE + ((y >> 4) * cols + (x >> 4)) * 16 + (y & 15), bit: 15 - (x & 15) }, rounds = this.rounds().reverse().slice(0, 4);
    for (const r of rounds) { const a = this.ask(r, () => spot, { x, y }); if (a) return a; } return null;
  }
  ask(round, spot, about) {
    const { K } = this; this.lab ||= new LoopLab({ cpu: K.cpu, program: K.program, maxTicks: 360000 }); if (round.changed) return null;
    const run = this.lab.run({ ...round, spot, about, keeper: K, widthWords: K.page.cols }); if (!run.ok || this.lab.pixel(run, 0, 0, 0) === this.lab.pixel(run, 1, 0, 0)) return null;
    const e = this.lab.why(0, 0, run); this.teller ||= new GateTeller({ cpu: K.cpu, program: K.program }); return { e, run, told: this.teller.tell(e, run) };
  }
}
