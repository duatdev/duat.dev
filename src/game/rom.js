// Fills the machine's memory for one gate: the program, the letters, the guardian's words, the plan of the page and the picture.
// The program is the same at every gate. Only the words and numbers beside it change.
import { assemble } from '../asm/assembler.js';
import { buildFont, encode } from '../font/glyphs.js';
import { gatePicture } from './picture.js';

export const PAGE = 0x4000, BIG = 0x2000;
export const NOTES = ['band', 'back', 'edge', 'size', 'tiles', 'dest', 'next', 'after', 'bolt', 'knocks', 'seen', 'gone', 'number', 'ajar', 'place', 'wide', 'ret', 'wideopen'];
const NOTE = Object.fromEntries(NOTES.map((n, i) => [n, -1 - i]));                        // notes to self, from the top of memory down
export const ram = name => 0x3fff - NOTES.indexOf(name);                                   // where a note is, counted from the start of RAM
export const AT = { NOTHING: 0x380, TYPED: 0x400, NAME: 0x480, TENS: 0x500, NAME2: 0x580, ROWS: 0x600, TEXTS: 0x700, WORDS: 0x780, FONT: 0x1000, PICTURE: 0x2000, SWAP: 0x6000, PAGE, BUF: 0x6000, DIGITS: 0x7f00 };
export const compile = source => assemble(source, { ...NOTE, ...AT });
export const SECRET = 128;                                                                 // a sign no key can type is one lamp away from a letter
export const MAX_WORD = 8, MAX_TEXT = 400;

// The two shapes of the page. text: the strips for the guardian's words. lamps: the strips for the lamps. door: cells and strips.
export const SHAPES = {
  wide: { cols: 15, strips: 10, left: 7, right: 158, text: [2, 5], lamps: 6, across: 16, door: { col: 10, wide: 5, top: 0, bottom: 9 } },
  tall: { cols: 9, strips: 17, left: 5, right: 141, text: [2, 6], lamps: 12, across: 8, door: { col: 2, wide: 5, top: 7, bottom: 11 } },
};

let letters = null, plain = null;
const ownLetters = () => plain ||= Uint16Array.from(buildFont());
// The machine's letters. A sign no key can type is the letter with a mark under it. Codes below 32 are never written on purpose,
// so they repeat the signs above them; large letters are the small ones at twice the size.
export function lettering() {
  if (letters) return letters;
  const f = Uint16Array.from(buildFont()), big = new Uint16Array(128 * 64);
  for (let c = 0; c < 26; c++) { const from = (65 + c) * 16, to = from + SECRET * 16, w = f[from]; for (let r = 0; r < 16; r++) f[to + r] = f[from + r]; const m = w - 1 >> 1; f[to + 14] = 0x8000 >> m - 1 | 0x8000 >> m; f[to + 15] = f[to + 14]; f[to + 1] = f[to + 2] = 0; }
  for (let c = 0; c < 32; c++) for (let r = 0; r < 16; r++) f[c * 16 + r] = f[(c + 32) * 16 + r];
  for (let c = 32; c < 128; c++) for (let r = 1; r < 16; r++) { const v = f[c * 16 + r]; let l = 0, h = 0; for (let b = 0; b < 8; b++) { if (v >> 15 - b & 1) h |= 3 << 14 - 2 * b; if (v >> 7 - b & 1) l |= 3 << 14 - 2 * b; }
    for (const y of [2 * r, 2 * r + 1]) { const half = y >> 4, o = c * 64 + half * 32 + (y & 15); big[o] = h; big[o + 16] = l; } }
  return letters = { small: f, big };
}

export const codesOf = text => { // plain text to the machine's codes
  const out = []; for (const part of text.split(/(\{.\}|[@#])/)) { if (!part) continue; if (part === '#') out.push(1); else if (part === '@') out.push(2); else if (/^\{.\}$/.test(part)) out.push(part.charCodeAt(1) + SECRET); else out.push(...encode(part).codes.filter(Boolean)); } return out; };
export function wrap(text, width) { // break a text into lines no wider than this
  const { small } = lettering(), wide = s => codesOf(s).reduce((n, c) => n + (c === 1 ? 34 : c === 2 ? 34 : c === 32 ? 4 : small[c * 16]), 0);
  return text.split('\n').flatMap(par => { const lines = []; let line = ''; for (const w of par.split(' ')) { const next = line ? line + ' ' + w : w; if (line && wide(next) > width) { lines.push(line); line = w; } else line = next; } lines.push(line); return lines; });
}

// change: rewrite the guardian's page, to find out what it should weigh.
export function buildROM(program, gate, n, kind, { typed = gate.typed || '', change = null } = {}) {
  if (gate.free) return ownPage(program, gate, kind, typed);
  const rom = new Uint16Array(0x4000), S = SHAPES[kind], { small, big } = lettering(), L = program.labels, W = S.cols * 16, H = S.strips * 16, set = (k, v) => { rom[L[k]] = v; };
  if (program.words.length > AT.NOTHING) throw new Error('the program is too long');
  rom.set(program.words, 0); rom.set(small, AT.FONT); rom.set(big.subarray(32 * 64), BIG + 32 * 64);
  [10000, 1000, 100, 10, 1, 0].forEach((v, i) => { rom[AT.TENS + i] = v; });
  writeWord(rom, typed); if (gate.name) rom.set([...codesOf(gate.name), 0], gate.far ? AT.NAME2 : AT.NAME);
  (gate.numbers || []).forEach((v, i) => set(`n${i + 1}`, v));
  // the words
  let at = AT.WORDS; const put = text => { const a = at; for (const c of codesOf(text)) rom[at++] = c; rom[at++] = 0; if (at > 0x1000) throw new Error('too many words'); return a; };
  const text = (id, shut, open) => { rom[AT.TEXTS + id * 2] = shut ? put(shut) : AT.NOTHING; rom[AT.TEXTS + id * 2 + 1] = open === shut ? rom[AT.TEXTS + id * 2] : open ? put(open) : AT.NOTHING; };
  const as = change || (t => t), lines = wrap(gate.body, S.right - S.left), room = S.text[1] - S.text[0] + 1; if (lines.length > room) throw new Error(`${gate.id}: ${lines.length} lines do not fit in ${room}`);
  text(1, as(gate.title), as(gate.title)); text(2, as(lines.join('\n')), wrap(gate.after, S.right - S.left).join('\n')); text(3, 'The gate is shut.', 'The gate is open.'); text(7, '', '');
  // the plan: for each strip its text, left and right edge, size of letters, part of the picture, and place on the page
  const plan = Array.from({ length: S.strips }, (_, k) => [7, S.left, k >= S.door.top && k <= S.door.bottom && kind === 'wide' ? S.right : W - 2, 0, 0, PAGE + k * S.cols * 16, 0, 0]);
  plan[0][0] = plan[1][0] = 1; plan[0][3] = 1; plan[1][3] = 2; plan[0][2] = plan[1][2] = S.right; for (let k = S.text[0]; k <= S.text[1]; k++) plan[k][0] = k === S.text[0] ? 2 : 0; plan[S.strips - 1][0] = 3;
  const lamps = []; let strip = S.lamps;
  gate.lamps.forEach((r, i) => { text(4 + i, r.label, ''); plan[strip][0] = 4 + i; const across = Math.min(r.n, S.across), step = across > 10 ? 6.5 : kind === 'wide' ? 11.5 : 11.6, x0 = kind === 'wide' ? 55 : 53;
    for (let k = r.n - 1; k >= 0; k--) { const j = r.n - 1 - k, line = kind === 'wide' ? 0 : r.n > across ? (k >= across ? 0 : 1) : 0, col = kind === 'wide' ? j : r.n > across ? (k >= across ? j + 2 * across - r.n : across - 1 - k) : j; lamps.push({ row: i, reg: r.reg, bit: k + (r.from || 0), x: x0 + (col + .5) * step, y: (strip + line) * 16 + 8.5, r: across > 10 ? 2.6 : 3.8 }); }
    strip += kind === 'wide' ? 1 : r.n > across ? 2 : 1; });
  if (strip > S.strips - 1) throw new Error(`${gate.id}: too many lamps`);
  // the picture, shut and open, cut into cells
  const d = S.door, dh = d.bottom - d.top + 1, size = d.wide * dh, seen = new Map(); let ma = AT.PICTURE, ta = ma + size * 2; const pictures = [0, 1].map(o => gatePicture(n, d.wide * 16, dh * 16, o));
  for (const g of pictures) for (let r = 0; r < dh; r++) for (let c = 0; c < d.wide; c++) { const t = Array.from({ length: 16 }, (_, y) => { let b = 0; for (let x = 0; x < 16; x++) if (g[r * 16 + y][c * 16 + x]) b |= 0x8000 >> x; return b; }), key = t.join(); let a = seen.get(key); if (a === undefined) { a = ta; ta += 16; if (ta > 0x2800) throw new Error('the picture is too large'); rom.set(t, a); seen.set(key, a); } rom[ma++] = a; }
  for (let k = d.top; k <= d.bottom; k++) { plan[k][4] = AT.PICTURE + (k - d.top) * d.wide; plan[k][6] = plan[k][4] + size; }
  plan.forEach((p, k) => rom.set(p, AT.ROWS + k * 8));
  set('cols', S.cols); set('strips', S.strips); set('guard', L[gate.orders]); set('doorat', d.col * 16); set('doorw', d.wide);
  set('doorx0', d.col * 16); set('doorx1', (d.col + d.wide) * 16); set('doory0', d.top * 16); set('doory1', (d.bottom + 1) * 16);
  if (gate.orders === 'gpage') set('n2', (S.text[1] + 1) * S.cols * 16);                    // it weighs the title and the words
  return { rom, W, H, cols: S.cols, strips: S.strips, kind, lamps, pictures, door: { x: d.col * 16, y: d.top * 16, w: d.wide * 16, h: dh * 16 }, words: S.cols * S.strips * 16, heft: (S.text[1] + 1) * S.cols * 16, lines };
}
// A page with nothing on it but the visitor's words, and one row of lamps.
function ownPage(program, gate, kind, typed) {
  const rom = new Uint16Array(0x4000), S = SHAPES[kind], L = program.labels, W = S.cols * 16, H = S.strips * 16, set = (k, v) => { rom[L[k]] = v; }, two = kind === 'tall', last = S.strips - (two ? 2 : 1), lamps = [];
  rom.set(program.words, 0); rom.set(ownLetters(), AT.FONT); [10000, 1000, 100, 10, 1, 0].forEach((v, i) => { rom[AT.TENS + i] = v; });
  codesOf('letter').forEach((c, i) => { rom[AT.WORDS - 16 + i] = c; }); rom[AT.TEXTS + 2] = rom[AT.TEXTS + 3] = AT.WORDS; rom[AT.TEXTS + 4] = rom[AT.TEXTS + 5] = AT.WORDS - 16; rom[AT.TEXTS + 14] = rom[AT.TEXTS + 15] = AT.NOTHING;
  for (let k = 0; k < S.strips; k++) rom.set([k === 0 ? 1 : k === last ? 2 : k > last ? 7 : 0, S.left, W - 3, 0, 0, PAGE + k * S.cols * 16, 0, 0], AT.ROWS + k * 8);
  gate.lamps.forEach((r, i) => { for (let b = 15; b >= 0; b--) { const j = 15 - b, step = two ? 11.6 : 9.5; lamps.push({ row: i, reg: r.reg, bit: b, x: (two ? 53 : 58) + (j % (two ? 8 : 16) + .5) * step, y: (last + (two ? j >> 3 : 0)) * 16 + 8.5, r: two ? 3.8 : 3.4 }); } });
  set('cols', S.cols); set('strips', S.strips); set('guard', L[gate.orders]); writeText(rom, typed, W - 3 - S.left);
  return { rom, W, H, cols: S.cols, strips: S.strips, kind, lamps, pictures: null, door: null, words: S.cols * H, heft: last * S.cols * 16, room: W - 3 - S.left };
}
// A word too long for a line would stop the machine's page there, so it is cut into pieces before it goes in.
export function writeText(rom, text, room) {
  const font = ownLetters(), out = []; let w = 0; for (const c of encode(text).codes.slice(0, MAX_TEXT)) { if (c <= 32) w = 0; else { w += font[c * 16]; if (w > room) { out.push(10); w = font[c * 16]; } } out.push(c); }
  rom.fill(0, AT.WORDS, AT.WORDS + 2 * MAX_TEXT + 2); rom.set(out, AT.WORDS);
}
export function writeWord(rom, typed) { rom.fill(0, AT.TYPED, AT.TYPED + 32); rom.set([...typed].slice(0, MAX_WORD).map(c => c.charCodeAt(0) & 127), AT.TYPED); }
// The page as the guardian weighs it.
export const weigh = (page, n) => { let w = 0; for (let i = 0; i < n; i++) { w = ((w >>> 7) ^ (w << 1)) & 65535; w = w + page[i] & 65535; } return w; };
// One byte per dot, from the machine's cells.
export function dotsOf(page, { cols, strips }, out = new Uint8Array(cols * strips * 256)) {
  const W = cols * 16; for (let s = 0, a = 0; s < strips; s++) for (let c = 0; c < cols; c++) for (let r = 0; r < 16; r++, a++) { const v = page[a], o = (s * 16 + r) * W + c * 16; for (let x = 0; x < 16; x++) out[o + x] = v >> 15 - x & 1; } return out; }
