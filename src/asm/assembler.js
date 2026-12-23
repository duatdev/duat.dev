// A small assembler. Source lines look like:
//   label:
//     add  r2, r2, r3        ; move the pen past the letter :: the pen
// The comment is not decoration. The part before "::" says what the instruction does and the part
// after names the value it produces, and the page quotes both when it explains a pixel.

import { OPS, FNS } from '../hdl/cpu.js';

const reg = s => { const m = /^r([0-7])$/.exec(s); if (!m) throw new Error(`bad register ${s}`); return +m[1]; };

export function assemble(source, symbols = {}) {
  const labels = { ...symbols }, lines = [];
  let section = '';
  for (const raw of source.split('\n')) {
    const [code, ...rest] = raw.split(';'), text = code.trim(), comment = rest.join(';').trim();
    if (!text) { if (comment.startsWith('#')) section = comment.slice(1).trim(); continue; }
    let t = text;
    const lm = /^(\w+):\s*(.*)$/.exec(t);
    if (lm) { labels[lm[1]] = lines.length; t = lm[2].trim(); if (!t) continue; }
    const [say, what] = comment.split('::').map(s => s && s.trim());
    lines.push({ text: t.replace(/\s+/g, ' '), say: say || '', what: what || '', section, at: lines.length });
  }
  const num = s => { if (s in labels) return labels[s]; const v = Number(s); if (Number.isNaN(v)) throw new Error(`unknown symbol ${s}`); return v; };
  const range = (v, lo, hi, l) => { if (v < lo || v > hi) throw new Error(`${l.text}: ${v} out of range ${lo}..${hi}`); return v; };
  for (const l of lines) {
    const [op, ...a] = l.text.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    const R = (o, d, s, t, f) => o << 12 | d << 9 | s << 6 | t << 3 | f;
    const mem = s => { const m = /^\[(r\d)(?:\+(\w+)|(-\d+))?\]$/.exec(s); if (!m) throw new Error(`bad address ${s}`); return [reg(m[1]), m[2] ? num(m[2]) : m[3] ? +m[3] : 0]; };
    const o = OPS.indexOf(op), f = FNS.indexOf(op), fi = op.endsWith('i') ? FNS.indexOf(op.slice(0, -1)) : -1;
    const rel = s => range(num(s) - l.at - 1, -256, 255, l) & 511;
    if (op === 'word') l.w = num(a[0]) & 65535;
    else if (op === 'mov') l.w = R(1, reg(a[0]), reg(a[1]), 0, 0);
    else if (op === 'jmp') l.w = 8 << 12 | rel(a[0]);
    else if (op === 'call') l.w = 8 << 12 | reg(a[0]) << 9 | rel(a[1]);
    else if (op === 'jr') l.w = R(9, 0, reg(a[0]), 0, 0);
    else if (op === 'halt') l.w = 11 << 12;
    else if (op === 'addi') l.w = 1 << 12 | reg(a[0]) << 9 | reg(a[1]) << 6 | range(num(a[2]), -32, 31, l) & 63;
    else if (op === 'andi') l.w = 12 << 12 | reg(a[0]) << 9 | reg(a[1]) << 6 | range(num(a[2]), 0, 63, l);
    else if (op === 'li') l.w = 2 << 12 | reg(a[0]) << 9 | range(num(a[1]), -256, 255, l) & 511;
    else if (op === 'lui') { const v = num(a[1]); if (v & 127) throw new Error(`${l.text}: low bits set`); l.w = 3 << 12 | reg(a[0]) << 9 | v >> 7; }
    else if (op === 'lw' || op === 'sw') { const [b, i] = mem(a[1]); l.w = o << 12 | reg(a[0]) << 9 | b << 6 | range(i, -32, 31, l) & 63; }
    else if (op === 'bz' || op === 'bnz') l.w = o << 12 | reg(a[0]) << 9 | rel(a[1]);
    else if (f >= 0) l.w = R(0, reg(a[0]), reg(a[1]), reg(a[2]), f);
    else if (fi >= 0) l.w = R(10, reg(a[0]), reg(a[1]), range(num(a[2]), 0, 7, l), fi);
    else throw new Error(`unknown instruction ${l.text}`);
  }
  return { words: lines.map(l => l.w), lines, labels };
}

export function disassemble(w) {
  const op = OPS[w >> 12], d = `r${w >> 9 & 7}`, s = `r${w >> 6 & 7}`, t = `r${w >> 3 & 7}`, fn = FNS[w & 7];
  const s6 = (w & 63) << 26 >> 26, s9 = (w & 511) << 23 >> 23, off = s6 ? (s6 > 0 ? `+${s6}` : `${s6}`) : '';
  switch (op) {
    case 'alu': return `${fn} ${d}, ${s}, ${t}`;
    case 'alui': return `${fn}i ${d}, ${s}, ${w >> 3 & 7}`;
    case 'addi': return s6 ? `addi ${d}, ${s}, ${s6}` : `mov ${d}, ${s}`;
    case 'andi': return `andi ${d}, ${s}, ${w & 63}`;
    case 'li': return `li ${d}, ${s9}`;
    case 'lui': return `lui ${d}, ${(w & 511) << 7}`;
    case 'lw': return `lw ${d}, [${s}${off}]`;
    case 'sw': return `sw ${d}, [${s}${off}]`;
    case 'bz': case 'bnz': return `${op} ${d}, ${s9 >= 0 ? '+' : ''}${s9}`;
    case 'jal': return (w >> 9 & 7) ? `call ${d}, ${s9 >= 0 ? '+' : ''}${s9}` : `jmp ${s9 >= 0 ? '+' : ''}${s9}`;
    case 'jr': return `jr ${s}`;
    case 'halt': return 'halt';
    default: return 'nothing (unused code)';
  }
}
