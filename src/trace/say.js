// Turns an answer from why.js into plain sentences. Every number quoted here comes from the recording.
import { PAGE, FONT, TEXT } from '../sim/engine.js';
import { strikePath } from './light.js';
import { decode } from './why.js';
import { cellName, cellPlace } from './names.js';
import { charOf } from '../font/glyphs.js';
import { disassemble } from '../asm/assembler.js';

const fmt = n => n.toLocaleString('en-US');
const signed = v => v > 32767 ? v - 65536 : v;
export const nameOf = c => c === 10 ? 'a new line' : c === 32 ? 'a space' : c === 0 ? 'the end of the text' : c > 32 && c < 256 && c !== 127 ? `“${charOf(c)}”` : `code ${fmt(c)}, which is not a letter`;
const cap = s => s[0].toUpperCase() + s.slice(1);


const isInk = what => /ink|spills|moved to the pen|on the page|letter added/.test(what) && !/^the place/.test(what);

export class Teller {
  constructor({ cpu, program }) { this.cpu = cpu; this.program = program; }
  line(pc) { return this.program.lines[pc]; }

  // A value in the terms of the line that made it: letters as letters, places as places.
  value(what, v, run) {
    if (v === null || v === undefined) return 'nothing';
    if (what === 'the character') return nameOf(v);
    if (/^whether/.test(what)) return v ? 'yes' : 'no';
    if (/place in the text|place being looked at/.test(what)) { const i = (v & 0x7fff) - TEXT; return i >= 0 && i <= run.codes.length ? `character ${i + 1}` : `address ${fmt(v)}, outside your text`; }
    if (/letter's place in the font/.test(what) && v >= FONT && v < FONT + 4096) return `the picture of ${nameOf(v - FONT >> 4)}`;
    if (what === 'the row of the letter' && v >= FONT && v < FONT + 4096) return `row ${v & 15} of ${nameOf(v - FONT >> 4)}`;
    if (/place on the page|line being written/.test(what)) { const i = (v & 0x7fff) - PAGE; return i >= 0 ? // memory ignores the top address bit
      `row ${fmt(i / run.widthWords | 0)}, column ${i % run.widthWords * 16}${i / run.widthWords > 400 ? ", far below the page" : ""}` : `address ${fmt(v)}, off the page`; }
    return fmt(signed(v));
  }

  tell(e, run) { const told = this.put(e, run); for (const s of told.steps) s.say = s.say.replace(/(\w)'(\w)/g, '$1’$2'); return told; }
  put(e, run) { return e.kind === 'ink' ? this.ink(e, run) : e.kind === 'blank' ? { title: 'Nothing is here, and nothing should be.', steps: [] } : this.damage(e, run); }

  ink(e, run) {
    const out = [], S = k => e.steps.find(s => s.kind === k), font = S('font'), text = S('text'), store = S('store'), slide = S('slide'), spill = S('spill');
    const last = e.steps.at(-1);
    if (last.kind === 'luck') return { title: 'This dot is right, but only by luck.', steps: [
      { say: `At tick ${fmt(last.tick)}, the damage put this ink here. It did not come from any letter.`, at: last },
      { say: `Ink happens to belong in this place, so the dot looks right. It was stored at tick ${fmt(store.tick)}.`, at: store, bits: store.value }] };
    if (text) out.push({ say: text.ch === 127 ? `You typed a character the machine does not have. It is character ${text.index + 1} of your text.` : `You typed ${nameOf(text.ch)}. It is character ${text.index + 1} of your text.`, at: text });
    if (font) out.push({ say: `${text && font.ch === text.ch ? 'The machine looked up its picture' : `The machine looked up the picture of ${nameOf(font.ch)}`} and read row ${font.row + 1}. The ${nth(font.col + 1)} dot of that row is ink.`, at: font, bits: font.bits });
    if (slide && !spill) out.push({ say: slide.by ? `It slid the row ${plural(slide.by, 'dot')} to the right, to where the pen was.` : 'The pen was already lined up, so the row did not need to move.', at: slide, bits: slide.after });
    if (spill) out.push({ say: 'The letter crosses into the next 16-dot word of the page, so it worked out the part that spills over.', at: spill, bits: spill.after });
    out.push({ say: `It added that ink to what was already on the page and stored it, at tick ${fmt(store.tick)}.`, at: store, bits: store.value });
    // what was drawn is not always what was typed
    const box = font?.ch === 127, title = box ? 'This dot is part of the empty box drawn for a character the machine does not have.' : text && font && font.ch !== text.ch ? `You typed ${nameOf(text.ch)}, but the machine drew ${nameOf(font.ch)} here.` : !text && font ? `This dot is part of ${nameOf(font.ch)}, which you did not type.` : text ? `This dot is part of the ${nameOf(text.ch)} you typed.` : last.kind === 'lost' ? 'This dot came from a value that was never set.' : 'This dot came from memory that is not a letter.';
    return { title, steps: out };
  }

  who(cells, run) { return cells.length > 1 ? `${cells.map(c => cap(cellName(this.cpu, c))).join(' and ')} are broken` : `${cap(cellName(this.cpu, cells[0]))}, ${cellPlace(this.cpu, cells[0])}, is stuck at ${run.faults.find(f => f.cell === cells[0]).value}`; }
  when(tick) { return `At tick ${fmt(tick)}`; }
  // the wire the broken gate changed, and what that did
  strike(e, run) {
    const s = e.strike, who = this.who(s.cells, run);
    const ffs = s.hit.filter(h => h.kind === 'ff'), reg = [...new Set(ffs.map(h => /^r\d/.exec(h.name)?.[0]).filter(Boolean))];
    const at = this.when(s.tick), path = strikePath(e), ln = this.line(s.pc);
    const wrongAdr = s.adrShould !== s.adrGot;
    let what;
    if (!s.phase) what = wrongAdr ? `it made the machine fetch its next instruction from address ${fmt(s.adrGot)} instead of ${fmt(s.adrShould)}` : ffs.some(h => h.name.startsWith('ir')) ? 'it damaged an instruction as it was being fetched' : ffs.some(h => h.name.startsWith('pc')) ? 'it damaged the machine’s place in the program' : `it damaged ${reg.length ? `register ${reg.join(', ')}` : 'the machine’s state'} between instructions`;
    else if (s.hit.some(h => h.kind === 'store')) what = 'it changed whether the machine wrote to memory';
    else if (wrongAdr && s.stores[0] && s.stores[1]) what = 'it sent a write to the wrong place';
    else if (s.hit.some(h => h.kind === 'data')) what = 'it changed a value on its way to memory';
    else if (s.misread) what = 'it made the machine read the wrong place in memory';
    else if (ffs.some(h => h.name.startsWith('pc')) && !reg.length) what = 'it sent the machine to the wrong instruction';
    else if (reg.length) what = `it changed a result on its way into register ${reg.join(', ')}`;
    else what = 'it upset the order in which the machine does things';
    const doing = ln?.say ? ` The machine was at the step “${ln.say.replace(/\?$/, '')}”.` : '';
    return { say: `${who}. ${at}, ${what}.${doing}`, at: { tick: s.tick, pc: s.pc }, path: path?.path };
  }

  step(st, run) {
    const ln = this.line(st.pc), times = st.times > 1 ? ` This happened ${fmt(st.times)} times, each passing the mistake on.` : '';
    if (!ln) return { say: `The machine was now reading memory that is not its program, at address ${fmt(st.pc)}.`, at: st };
    const what = ln.what, v = x => this.value(what, x, run);
    if (st.type === 'branch') {
      const go = t => this.line(t)?.section ? (this.line(t).say || 'carry on') : 'leave its program';
      return { say: `So it took a wrong turn. It should have gone on to “${go(st.toShould)}”, but went to “${go(st.toGot)}”.${times}`, at: st };
    }
    if (st.type === 'derailed') return { say: st.pcGot === st.pc ? `Where the program says “${ln.say || ln.text}”, it carried out a different instruction: “${disassemble(st.ir)}” instead of “${disassemble(this.program.words[st.pc])}”.` : `So it was in the wrong place. It should have been at the step “${ln.say || ln.text}”, but it was at ${this.line(st.pcGot) ? `“${this.line(st.pcGot).say}”` : `address ${fmt(st.pcGot)}, outside its program`}.`, at: st };
    if (st.type === 'store') {
      const page = a => a >= PAGE && a < PAGE + 0x3f00;
      if (st.otherTick < 0) return { say: st.machine === 'wrong' ? 'It wrote to the page here, which it should never have done.' : 'So it never made the write that should have put ink here.', at: st, bits: [st.should, st.got] };
      if (st.addrShould !== st.addrGot && ![st.addrShould, st.addrGot].some(a => a !== null && page(a))) return { say: `It put a note to itself in the wrong place.${times}`, at: st };
      if (st.addrShould !== st.addrGot) return { say: `So the ink was stored in the wrong place: ${st.addrGot === null ? 'somewhere that is not the page' : this.value('the place on the page', st.addrGot, run)}, instead of ${st.addrShould === null ? 'somewhere else' : this.value('the place on the page', st.addrShould, run)}.${times}`, at: st };
      return { say: `${page(st.addrShould) ? 'It stored that on the page' : 'It put that aside for later'}.${times}`, at: st, bits: [st.should, st.got] };
    }
    if (isInk(what)) return { say: st.got ? st.should ? `${cap(what)} came out wrong.${times}` : `${cap(what)} should have been empty, but it had ink in it.${times}` : `${cap(what)} should have had ink in it, but it came out empty.${times}`, at: st, bits: [st.should, st.got] };
    const a = v(st.should), b = v(st.got);
    if (st.otherTick < 0 || a === b) return { say: `${cap(what)} came out wrong.${times}`, at: st };
    const pic = /^the picture of (.+)$/, pa = pic.exec(a), pb = pic.exec(b);
    if (pa && pb) return { say: `The machine should have looked up the picture of ${pa[1]}. It looked up ${pb[1]} instead.${times}`, at: st };
    return { say: `${cap(what)} should have been ${a}, but it was ${b}.${times}`, at: st };
  }

  damage(e, run) {
    const d = e.decisive, steps = [this.strike(e, run), ...e.short.map(s => this.step(s, run))], tests = [];
    let title;
    if (e.kind === 'trapped') {
      title = 'Ink is missing here because the machine never got this far.';
      if (e.loop.frozen) steps.push({ say: `This holds the machine still. It has been frozen at the same step, and would stay there forever.` });
      else if (e.loop.lost) steps.push({ say: `The machine left its program at tick ${fmt(e.loop.left)} and wandered through other memory, treating it as instructions. It had not finished when we stopped it at tick ${fmt(run.ticks)}. The healthy machine finished at ${fmt(run.healthyTicks)}.` });
      else { const l = [...new Set(e.loop.pcs.map(p => this.line(p)?.section || 'memory that is not its program'))]; steps.push({ say: `It was still going round in circles when we stopped it at tick ${fmt(run.ticks)}. The healthy machine finished at ${fmt(run.healthyTicks)}. It was in: ${l.join(', ').toLowerCase()}.` }); }
      tests.push(`Checked by experiment: ${fmt(d.runs)} copies of this machine, each repaired at a different moment. Every one drew this dot correctly, so nothing had ruined it.`);
    } else {
      title = e.kind === 'extra' ? 'There should be no ink here.' : 'There should be ink here.';
      tests.push(`Checked by experiment: we ran ${d.runs > 1 ? `${fmt(d.runs)} copies of this machine and repaired each at a different moment` : 'this machine again and repaired it'}. Repaired just before tick ${fmt(d.tick)}, this dot comes out right. Repaired one tick later, it comes out wrong.`);
      if (d.strikes > 1) tests.push(`${run.faults.length > 1 ? 'The broken gates together' : 'The broken gate'} changed what the machine did ${fmt(d.strikes)} times. This was number ${fmt(d.index)}.`);
      if (d.again) tests.push('The machine later lost its way and started again.');
    }
    return { title, steps, tests };
  }
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const nth = n => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
