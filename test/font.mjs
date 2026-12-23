// Checks the typeface: every letter is there, fits its space, is told apart from the others, and text survives the trip to codes and back.
import fs from 'node:fs';
import { buildFont, encode, charOf } from '../src/font/glyphs.js';
const fail = [], check = (ok, what) => { if (!ok) fail.push(what); };
const font = buildFont(), rows = c => [...font.subarray(c * 16 + 1, c * 16 + 16)], width = c => font[c * 16];
const printable = Array.from({ length: 223 }, (_, i) => i + 33).filter(c => c !== 160 && c !== 173);
const name = c => `${charOf(c)} (${c})`;
check(font.length === 4096, 'the font is not 4096 words');

const seen = new Map();
for (const c of printable) {
  const ink = rows(c), all = ink.reduce((a, r) => a | r, 0), w = width(c);
  check(all, `${name(c)} has no ink`);
  check(w >= 2 && w <= 15, `${name(c)} has width ${w}`);
  check(!(all & 0xffff >> w - 1), `${name(c)} leaves no gap on the right`);
  check(all >> 16 - w + 1 & 1, `${name(c)} has more than one empty dot on the right`);
  const key = ink.join(); // the width is left out on purpose: two letters may not differ by spacing alone
  check(!seen.has(key), `${name(c)} looks the same as ${name(seen.get(key) ?? 0)}`);
  seen.set(key, c);
}
// Accents hang above the capitals, descenders below the line, and everything else keeps to its own rows.
const top = c => rows(c).findIndex(Boolean), bottom = c => rows(c).findLastIndex(Boolean);
for (const c of encode('ABCDEFGHIKLMNOPRSTUVWXYZ0123456789').codes) check(top(c) === 3 && bottom(c) === 11, `${name(c)} is not 9 dots tall`);
for (const c of encode('acemnorsuvwxz').codes) check(top(c) === 6 && bottom(c) === 11, `${name(c)} is not 6 dots tall`);
for (const c of encode('gpqy').codes) check(top(c) === 6 && bottom(c) === 14, `${name(c)} does not reach row 14`);
for (const c of encode('bdfhkl').codes) check(top(c) === 2 && bottom(c) === 11, `${name(c)} does not reach row 2`);
check(new Set(encode('0123456789').codes.map(width)).size === 1, 'the figures have different widths');
// Letters people mix up must differ by a good few dots, wherever one is slid over the other.
const apart = (a, b) => { let best = 999; for (let s = -4; s <= 4; s++) { let n = 0; rows(a).forEach((r, y) => { let d = r << 8 ^ rows(b)[y] << 8 + s; while (d) { n++; d &= d - 1; } }); best = Math.min(best, n); } return best; };
for (const set of ['Il1|!i', 'O0QDo', 'ce', 'uvy', 'B8', 'S5', 'Z2z', 'hnb', '-–—', 'ceo', '3689', 'gq9', 'ij']) { const s = encode(set).codes; s.forEach((a, i) => s.slice(i + 1).forEach(b => check(apart(a, b) >= 3, `${name(a)} and ${name(b)} differ by only ${apart(a, b)} dots`))); }

const all = printable.map(charOf).join(''), back = encode(all);
check(back.codes.join() === printable.join() && !back.missing.length, 'some characters do not survive the round trip');
const same = (text, codes, missing = []) => { const r = encode(text); check(r.codes.join() === codes.join() && r.missing.join() === missing.join(), `encode(${JSON.stringify(text)}) gave ${JSON.stringify(r)}`); };
same('a\tb\u00a0c\r\nd\n', [97, 32, 98, 32, 99, 10, 100, 10]);
same('e\u0301\u00adé', [233, 233]);
same('“x’s” — 5€', [147, 120, 146, 115, 148, 32, 151, 32, 53, 128]);
same('\u2011\u22125\u2032\u2033', [45, 150, 53, 39, 34]);
same('ﬁ Ａ', [102, 105, 32, 65]);
same('łął x⁴', [127, 127, 127, 32, 120, 127], ['ł', 'ą', '⁴']);
same('👩‍🚀🐍⛵️', [127, 143, 157], ['👩‍🚀']);
same('a\vb\fc\u2028d', [97, 10, 98, 10, 99, 10, 100]); // line breaks from word processors
same('\u2067abc\u2069\u202e\u061c d\u034f\u0091', [97, 98, 99, 32, 100]); // marks nobody can see leave no box
same('שלום ok', [127, 127, 127, 127, 32, 111, 107], [...'שלום']);
same('\ud83d!\udc0d', [127, 33, 127], ['\ud83d', '\udc0d']);
for (const nothing of [undefined, null, '']) same(nothing, []);
same(2640, [50, 54, 52, 48]);
// Whatever is typed or pasted, the machine only ever gets a new line, a space or a character it can draw.
const safe = (text, what) => { try { const { codes } = encode(text); check(codes.every(c => c === 10 || c >= 32 && c < 256), `${what} gave a code the machine cannot draw`); return codes.length; } catch (e) { check(false, `${what} stopped encode: ${e.message}`); } };
for (let c = 0; c < 0x110000; c += c < 0x3000 ? 1 : 37) safe('a' + String.fromCodePoint(c) + 'b', 'U+' + c.toString(16));
check(safe('🐍\u200d'.repeat(200000), 'a long joined emoji') === 200000, 'joined emoji were lost');
check(safe('a' + '\u0301'.repeat(200000), 'a letter with endless accents') === 1, 'a letter with endless accents is not one box');
for (let c = 0; c < 256; c++) check(typeof charOf(c) === 'string', `charOf(${c})`);

const english = 'This page is drawn by a computer made of 2,640 gates. Type over it. Then break a gate, and ask why. All human beings are born free and equal in dignity and rights. They are endowed with reason and conscience and should act towards one another in a spirit of brotherhood.';
const inked = encode(english).codes.filter(c => c > 32), average = inked.reduce((n, c) => n + width(c), 0) / inked.length;
check(average <= 7.6, `the average width is ${average.toFixed(2)} dots`);
const size = fs.statSync(new URL('../src/font/glyphs.js', import.meta.url)).size;
check(size < 24576, `glyphs.js is ${size} bytes`);

if (fail.length) { console.log(`font: ${fail.length} problems\n  ${fail.join('\n  ')}`); process.exit(1); }
console.log(`font: ${printable.length} characters, ${average.toFixed(2)} dots wide on average, ${size} bytes`);
