// The words of an answer to "why" at the gates. The sentences are built from the recording by ../trace/say.js; this file only knows what
// the numbers of this program stand for.
import { Teller, nameOf } from '../trace/say.js';
import { ram, AT, SECRET } from './rom.js';
import { cellName, cellPlace } from '../trace/names.js';

const cap = s => s[0].toUpperCase() + s.slice(1), fmt = n => n.toLocaleString('en-US'), nth = n => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const BOLT = 0x4000 + ram('bolt');
export const signOf = c => c >= SECRET && c < SECRET + 128 ? c >= SECRET + 65 && c <= SECRET + 90 ? `“${String.fromCharCode(c - SECRET)}” with a mark under it` : `code ${c}, which is not a letter` : c === 0 ? 'the end of the word' : nameOf(c);

export class GateTeller extends Teller {
  who(cells, run) {
    const { keeper: K } = run, place = c => { const l = K.page.lamps[K.lampCells.indexOf(c)]; return [nth(l.bit - Math.min(...K.page.lamps.filter(q => q.row === l.row).map(q => q.bit)) + 1), K.gate.lamps[l.row].label, run.faults.find(f => f.cell === c).value]; };
    if (cells.length > 1 && cells.every(c => K.lampCells.includes(c))) { const p = cells.map(place); if (p.every(q => q[1] === p[0][1] && q[2] === p[0][2])) return `The ${p.map(q => q[0]).join(' and ')} lamps from the right in the row “${p[0][1]}” were held ${p[0][2] ? 'lit' : 'dark'}`; }
    const names = cells.map(c => {
      const f = run.faults.find(q => q.cell === c); if (!K.lampCells.includes(c)) return `${cap(cellName(this.cpu, c))}, ${cellPlace(this.cpu, c)}, was held at ${f.value}`;
      const [k, row, v] = place(c); return `The ${k} lamp from the right in the row “${row}” was held ${v ? 'lit' : 'dark'}`; });
    return names.join('. ');
  }
  when(tick) { return `At tick ${fmt(tick)} of this round`; }
  value(what, v, run) {
    if (v === null || v === undefined) return 'nothing';
    if (/^whether/.test(what)) return v ? 'yes' : 'no';
    if (/^(your letter|my sign|our sign|the character)$/.test(what)) return signOf(v);
    const a = v & 0x7fff, { typed, page } = run.keeper;
    if (/^(the place in (your word|my name|the text)|where (your word|my name|our name) is|the place being looked at)$/.test(what)) {
      if (a >= AT.TYPED && a <= AT.TYPED + 8) return `letter ${a - AT.TYPED + 1} of your word`; if (a >= AT.NAME && a < AT.NAME + 9) return `sign ${a - AT.NAME + 1} of the name`; if (a >= AT.NAME2 && a < AT.NAME2 + 9) return `sign ${a - AT.NAME2 + 1} of the name`;
      return a >= AT.WORDS && a < 0x1000 ? `place ${a - AT.WORDS + 1} in the guardian’s words` : `address ${fmt(v)}, where no words are`; }
    if (/picture$/.test(what) && a >= AT.FONT && a < AT.FONT + 4096) return `the picture of ${signOf(a - AT.FONT >> 4)}`;
    if (what === 'the row of the letter') { if (v >= 0x4000 && v < 0x6000) return `in the large ${signOf(v - 0x4000 >> 6)}`; if (v >= 0x2800 && v < 0x4000) return `in the large ${signOf(v - 0x2000 >> 6)}`; if (v >= AT.FONT && v < AT.FONT + 4096) return `row ${v & 15} of ${signOf(v - AT.FONT >> 4)}`; }
    if (/^the place on the page$/.test(what)) { const i = a - AT.PAGE, n = page.cols * 16; return i >= 0 && i < page.words ? `line ${(i / n | 0) + 1}, ${(i % n >> 4) * 16} dots from the left` : `address ${fmt(v)}, off the page`; }
    return fmt(/weight|knocks|difference/.test(what) || v < 32768 ? v : v - 65536);
  }
  strike(e, run) { // a lamp that was touched between two steps: say it the way the visitor saw it
    const s = e.strike, { keeper: K } = run; if (s.phase || s.adrShould !== s.adrGot || !s.cells.every(c => K.lampCells.includes(c))) return super.strike(e, run);
    const say = this.line(s.pc)?.say; return { ...super.strike(e, run), say: `${this.who(s.cells, run)}${say ? `, just as he was about to do this step: “${say}”` : ''}.` };
  }
  step(st, run) {
    if (st.type === 'store' && st.addrGot === BOLT && st.got && run.about.bolt) return { say: 'So he drew the bolt back.', at: st };
    if (st.type === 'store' && run.about.bolt && (st.addrGot === BOLT || st.addrShould === BOLT)) return { say: 'So he never pushed the bolt home.', at: st };
    if (st.type === 'store') { const s = this.store(st, run); if (s) return { ...s, at: st, bits: [st.should, st.got] }; }
    return super.step(st, run);
  }
  // Which part of memory was written to. He draws a strip aside first, and only then copies it to the page.
  place(a, run) {
    a &= 0x7fff; const i = a - AT.PAGE, { page } = run.keeper; if (i >= 0 && i < page.words) return 'page'; if (a >= AT.BUF && a < AT.BUF + 0x400) return 'strip'; if (a >= AT.DIGITS && a < AT.DIGITS + 16) return 'number'; return a >= 0x7f80 ? 'note' : 'nowhere';
  }
  store(st, run) {
    const WHERE = { page: 'on the page', strip: 'in the strip he prepares first', number: 'in the number he was writing', note: 'in his notes to himself', nowhere: 'in a part of memory that nothing uses' }, times = st.times > 1 ? ` This happened ${fmt(st.times)} times, each passing the mistake on.` : '';
    if (st.otherTick < 0) { const wrong = st.machine === 'wrong', a = wrong ? st.addrGot : st.addrShould; if (a === null) return null; return { say: wrong ? `He wrote something ${WHERE[this.place(a, run)]}, which he should not have done here.` : `So he never wrote what he should have written ${WHERE[this.place(a, run)]}.` }; }
    if (st.addrShould === null || st.addrGot === null) return null; const p = this.place(st.addrShould, run), q = this.place(st.addrGot, run);
    if (st.addrShould === st.addrGot) return { say: `He put that ${WHERE[p]}.${times}` };
    if (p === q) return p === 'page' ? null : { say: `So he put that in the wrong place ${WHERE[p]}.${times}` };
    return { say: `So he put that ${WHERE[q]}. It belonged ${WHERE[p]}.${times}` };
  }
  damage(e, run) {
    const t = super.damage(e, run); if (!run.about.bolt) return t;
    t.title = 'He should have kept the bolt shut.'; t.tests = t.tests.map(s => s.replace('this dot comes out right', 'the gate stays shut').replace('it comes out wrong', 'it opens').replace('drew this dot correctly', 'kept the gate shut').replace('nothing had ruined it', 'nothing had opened it yet')); return t;
  }
}
