// The keeper of the clock. The machine only ever runs; everything done to it from outside is here: stopping time in front of
// one instruction, going back, forcing a lamp, pulling a pin. None of this is made of gates, and the site says so.
//
// Time is counted in ticks since the machine was started. A moment is a copy of the whole machine: 145 bits and its memory.
import { Live } from '../sim/live.js';
import { FF } from '../hdl/cpu.js';
import { buildROM, ram, weigh, dotsOf, writeWord, writeText } from './rom.js';

export const lampCell = (cpu, l) => cpu.G + (l.reg === 'pc' ? FF.pc : FF.r(l.reg)) + l.bit;
const NEVER = -1;

export class Keeper {
  constructor(cpu, program) { this.cpu = cpu; this.program = program; this.L = program.labels; }

  // Put the machine in front of gate n, switch it on and let it draw its page twice.
  load(gate, n, kind, typed = gate.typed || '') {
    const { cpu, program } = this; this.gate = gate; this.n = n; this.kind = kind; this.typed = typed;
    this.page = buildROM(program, gate, n, kind, { typed }); const { rom } = this.page;
    if (gate.want) { const t = new Live(cpu, buildROM(program, gate, n, kind, { typed, change: gate.want }).rom); t.stop = this.L[gate.orders]; t.run(4e6); rom[this.L.n1] = weigh(t.ram, this.page.heft); }
    this.live = new Live(cpu, rom); this.now = 0; this.begin = null; this.faults = []; this.beats = []; this.refs = new Map(); this.aim = this.was = undefined; this.since = 0; this.lampCells = this.page.lamps.map(l => lampCell(cpu, l));
    this.begin = this.save(); this.toRound(4e6); const t = this.now; this.run(2); this.toRound(4e6); this.round = this.now - t;    // round: ticks to draw the page once
    return this;
  }
  get bolt() { return this.live.ram[ram('bolt')]; }
  get gone() { return this.live.ram[ram('gone')]; }
  get pc() { return this.live.word(0); }
  note(name) { return this.live.ram[ram(name)]; }
  reg(k) { return k === 'pc' ? this.live.word(0) : this.live.word(1 + k); }

  run(ticks) { const n = this.live.run(ticks); this.now += n; return n; }
  // Run until the machine stands in front of the instruction at this address. False if it never gets there in time.
  to(pc, limit) { limit = Math.floor(limit); const end = this.now + limit; this.live.stop = pc; this.run(Math.max(0, limit)); this.live.stop = NEVER; return this.now < end || (this.pc === pc && !this.live.phase); }
  past(pc, limit) { this.run(2); return this.to(pc, limit); }
  toRound(limit) { return this.to(this.L.main, limit); }

  save() { return { now: this.now, bits: this.live.bits, ram: this.live.ram.slice() }; }
  restore(m) { this.now = m.now; this.live.ram.set(m.ram); this.live.bits = m.bits; }
  break(faults) { this.faults = faults; this.live.break(faults); }

  press(x, y, { rom } = this.live) { const L = this.L; rom[L.px] = x; rom[L.py] = y; rom[L.presses]++; }
  type(word, { rom } = this.live) { if (rom === this.live.rom) this.typed = word; if (this.gate.free) writeText(rom, word, this.page.room); else writeWord(rom, word); }

  // Go through one round and note every moment worth stopping at: each letter drawn, or each of the guardian's own steps.
  // Works on a broken machine too, if it still gets that far. Leaves the machine where it was.
  look({ limit = this.round * 3, keep = true } = {}) {
    const { gate, L } = this, start = this.save(), beats = [], take = o => beats.push({ ...o, now: this.now, at: keep ? this.save() : null }), last = this.now + limit;
    let ok = true;
    if (gate.letters) {
      const top = ram('band'), size = ram('size');
      while (true) { // stops in front of both labels in turn: whichever comes first
        const here = this.save(), left = last - this.now; if (left <= 0) { ok = false; break; }
        this.to(L.seek, left); const a = this.now, sa = this.pc === L.seek; this.restore(here);
        this.to(L.leave, Math.min(left, a - here.now + 1)); let b = this.now; const sb = this.pc === L.leave && b < a;
        if (!sb) { if (!sa) break; this.restore(here); this.to(L.seek, left); }
        const s = this.live.ram[top]; if (s > this.page.strips || s < 0) { ok = false; break; } if (beats.length && s < beats.at(-1).strip) break;
        const lower = this.live.ram[size] === 2; if (s * this.page.cols * 16 < this.page.heft && !lower) take({ strip: s, pen: this.live.word(3), code: sb ? 32 : this.live.word(4), pc: this.pc }); else if (s * this.page.cols * 16 >= this.page.heft) break;
        this.run(2);
      }
    } else {
      ok = this.to(L[gate.orders], limit); let refused = -1;
      while (ok && beats.length < 400) { const pc = this.pc; if (pc === L.shut || pc === L.open || pc === L.main) { refused = pc === L.shut ? beats.length - 1 : -1; break; } take({ pc }); this.run(2); }
      beats.refused = refused;
    }
    this.restore(start); beats.ok = ok && beats.length > 0; return beats;
  }
  // Which of those moments is the one to stop at first?
  stopAt(beats) {
    const { stop } = this.gate, { L } = this; if (stop.at === 'refused') return beats.refused >= 0 ? beats.refused : beats.length - 1;
    const all = beats.map((b, i) => i).filter(i => stop.at === 'seek' || beats[i].pc === L[stop.at]); return all[Math.min(all.length - 1, stop.nth || 0)] ?? 0;
  }

  // Where a step of a gate's own solution happens: which moment, and what is broken there.
  find(beats, s) {
    let i = this.stopAt(beats); const codes = beats.map(b => b.code);
    if (s.letter) i = codes.indexOf(s.letter.charCodeAt(0)); if (s.word) i = codes.findIndex((_, k) => [...s.word].every((c, m) => codes[k + m] === c.charCodeAt(0)));
    if (s.cell !== undefined) return { i, cell: s.cell, value: s.value };
    const j = this.page.lamps.findIndex(l => l.row === s.row && l.bit === s.bit); return { i, j, cell: this.lampCells[j] };
  }

  // What a working machine draws when its memory says the same as this one's.
  right() {
    const open = this.bolt ? 1 : 0, key = [open, this.typed, this.note('knocks'), this.gate.digits ? this.note('number') : 0, this.live.rom[this.L.presses]].join(); let r = this.refs.get(key);
    if (!r) { const g = new Live(this.cpu, this.live.rom), set = (k, v) => { g.ram[ram(k)] = v; }; set('bolt', open); for (const k of ['knocks', 'number', 'seen']) set(k, this.note(k)); set('seen', this.live.rom[this.L.presses]);
      g.stop = this.L.main; for (let i = 0; i < 2; i++) { g.stop = NEVER; g.run(2); g.stop = this.L.main; g.run(this.round * 2); } r = dotsOf(g.ram, this.page); if (this.refs.size > 12) this.refs.clear(); this.refs.set(key, r); }
    return r;
  }
  // The same, but fair to a machine that has only just been told something new: until it has had time to draw the whole page again,
  // a dot is right if it belongs to the page before or to the page after.
  fair(dots) {
    const r = this.right(); if (this.aim !== r) { this.was = this.aim; this.aim = r; this.since = this.now; }
    if (Math.abs(this.now - this.since) > this.round * 1.25) this.was = null; const out = r.slice(), w = this.was;
    if (w !== null) for (let i = 0; i < out.length; i++) if (dots[i] !== r[i] && dots[i] === (w ? w[i] : 0)) out[i] = dots[i];
    return out;
  }
  dots(out) { return dotsOf(this.live.ram, this.page, out); }
  // Is the gate really open? Its memory must say so, and it must have drawn it: the picture on the page is nearer to the open gate than to the shut one.
  isOpen() {
    if (!this.bolt || !this.page.door) return false; const d = this.dots(), { door, pictures, W } = this.page; let open = 0, shut = 0;
    for (let y = 0; y < door.h; y++) for (let x = 0; x < door.w; x++) { const v = d[(door.y + y) * W + door.x + x]; open += v ^ pictures[1][y][x]; shut += v ^ pictures[0][y][x]; }
    return open < shut;
  }
}
