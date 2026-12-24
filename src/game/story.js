// What was done to the machine since it was last whole, tick by tick. The machine never does anything by chance, so the same start and
// the same touches at the same ticks give the same machine again. That is what "why" and a shared link are made from.
import { Live } from '../sim/live.js';
import { LoopLab } from '../trace/loop.js';
import { GateTeller } from './tell.js';
import { ram } from './rom.js';

const PAGE = 0x4000;

// An event: { now, faults: [{ cell, value }] } from now on exactly these gates are broken. { now, word } the visitor's word is this.
// { now, press: [x, y] } the visitor pressed there.
export class Story {
  constructor(keeper) { this.K = keeper; this.base = { ...keeper.save(), rom: keeper.live.rom.slice(), typed: keeper.typed, mark: 0 }; this.events = []; }
  add(e) { this.events.push({ now: this.K.now, ...e }); }
  note(faults) { this.add({ faults: faults.map(f => ({ cell: f.cell, value: f.value })) }); }
  // Time was turned back to this moment: nothing after it has happened. Only the visitor's word stays as it now is.
  // A copy taken with snap() knows how much had happened by then, even within one tick.
  snap() { return { ...this.K.save(), mark: this.events.length }; }
  back(m) {
    const { K } = this; this.events = m.mark === undefined ? this.events.filter(e => e.now <= m.now) : this.events.slice(0, m.mark); const word = this.events.findLast(e => e.word !== undefined)?.word ?? this.base.typed;
    K.live.rom[K.L.presses] = this.base.rom[K.L.presses] + this.events.filter(e => e.press).length; if (word === K.typed) return false; this.add({ word: K.typed }); return true;      // true: the page still shows the word from before
  }
  get broke() { return this.events.some(e => e.faults?.length); }

  // Live through it again on a second machine, and cut it into rounds. Each begins just after the machine stood at the top of the page,
  // or at the moment the visitor's own word or press changed what the machine reads.
  rounds(until = this.K.now) {
    const { K, base } = this, main = K.L.main, m = new Live(K.cpu, base.rom), out = []; m.ram.set(base.ram); m.bits = base.bits; let now = base.now, faults = [], cur = null;
    const open = () => { cur = { now, bits: m.bits, ram: m.ram.slice(), rom: m.rom.slice(), ticks: 0, events: [{ t: 0, faults }] }; out.push(cur); if (out.length > 40) out.shift(); };
    open(); m.stop = main;
    for (const e of [...this.events, { now: until }]) {
      while (now < e.now) {
        const top = m.word(0) === main && !m.phase, n = m.run(top ? Math.min(2, e.now - now) : e.now - now); now += n; cur.ticks = now - cur.now; if (top && n === 2) open();
      }
      if (e.faults) { faults = e.faults; m.break(faults); m.stop = main; cur.events.push({ t: now - cur.now, faults }); }
      if (e.word !== undefined) { K.type(e.word, m); open(); } if (e.press) { K.press(...e.press, m); open(); }
    }
    this.replay = { m, now }; return out.filter(r => r.ticks > 0);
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
    const { K } = this; this.lab ||= new LoopLab({ cpu: K.cpu, program: K.program, maxTicks: 360000 });
    const run = this.lab.run({ ...round, spot, about, keeper: K, widthWords: K.page.cols }); if (!run.ok || this.lab.pixel(run, 0, 0, 0) === this.lab.pixel(run, 1, 0, 0)) return null;
    const e = this.lab.why(0, 0, run); if (e.kind !== 'trapped' && e.pair && !e.pair.done) return null;   // a repaired copy ran out of time, so the experiment proves nothing
    this.teller ||= new GateTeller({ cpu: K.cpu, program: K.program }); return { e, run, told: this.teller.tell(e, run) };
  }
}

// ---- a link: everything that happened, small enough for an address. The numbers of the gates never change once links exist.
const E = s => encodeURIComponent(s.toWellFormed ? s.toWellFormed() : s).replaceAll('.', '%2E').replaceAll('~', '%7E').replaceAll('_', '%5F'), B = n => n.toString(36), P = t => parseInt(t, 36), VERSION = '1';
export function pack({ kind, typed, base, events, until }) { // times are counted from the moment the gate had drawn itself
  let last = base; const step = now => { const d = B(now - last); last = now; return d; }; let old = typed;
  // a word that begins like the one before it is written as how much of that to keep, and what follows
  const word = e => { let k = 0; while (k < old.length && old[k] === e.word[k]) k++; if (k && /[\ud800-\udbff]/.test(old[k - 1])) k--; old = e.word; return k > 2 ? `d${step(e.now)}_${B(k)}_${E(e.word.slice(k))}` : `t${step(e.now)}_${E(e.word)}`; };
  return [VERSION + (kind === 'wide' ? 'w' : 't'), E(typed), ...events.map(e => e.faults ? `f${step(e.now)}${e.faults.map(f => `_${B(f.cell * 2 + f.value)}`).join('')}` : e.press ? `p${step(e.now)}_${B(e.press[0])}_${B(e.press[1])}` : word(e)), `z${step(until)}`].join('~');
}
export function unpack(text, cells) { // null if it makes no sense
  try {
    const [head, typed, ...rest] = text.split('~'); if (head[0] !== VERSION || !'wt'.includes(head[1]) || rest.length < 2 || rest.length > 3000) return null; let old = decodeURIComponent(typed).slice(0, 400), now = 0, until = -1; const events = [];
    for (const r of rest) { const [t, ...v] = r.slice(1).split('_'), d = P(t); if (!(d >= 0) || until >= 0) return null; now += d; if (r[0] === 'z') until = now; else if (r[0] === 'f') { const faults = v.map(P).map(x => ({ cell: x >> 1, value: x & 1 })); if (faults.length > 4 || faults.some(f => !(f.cell >= 0 && f.cell < cells))) return null; events.push({ now, faults }); } else if (r[0] === 'p') { const q = v.map(P); if (q.length !== 2 || q.some(x => !(x >= 0 && x < 1000))) return null; events.push({ now, press: q }); } else if (r[0] === 't' || (r[0] === 'd' && P(v[0]) >= 0)) { old = (r[0] === 'd' ? old.slice(0, P(v[0])) + decodeURIComponent(v[1] || '') : decodeURIComponent(v[0] || '')).slice(0, 400); events.push({ now, word: old }); } else return null; }
    return until < 0 || until > 2e8 ? null : { kind: head[1] === 'w' ? 'wide' : 'tall', typed: decodeURIComponent(typed).slice(0, 400), events, until };
  } catch { return null; }
}
