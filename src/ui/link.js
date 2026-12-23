// The whole result fits in the link after the "#", which browsers never send to a server.
// t = words, w = page width in 16-dot words, b = broken gates as cell.value, d = the dot asked about, v = machine version
export const VERSION = 1;
export function read(hash) {
  const p = new URLSearchParams(hash.replace(/^#/, '')); if (!p.has('t')) return null;
  const int = (s, lo, hi) => { const n = Number(s); return Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
  const broken = []; for (const s of (p.get('b') || '').split('-').filter(Boolean).slice(0, 8)) { const [c, v] = s.split('.').map(Number); if (Number.isInteger(c) && c >= 0 && (v === 0 || v === 1) && !broken.some(f => f.cell === c)) broken.push({ cell: c, value: v }); }
  const d = (p.get('d') || '').split('.'), x = int(d[0], 0, 255), y = d.length > 1 ? int(d[1], 0, 999) : null;
  return { text: p.get('t'), words: int(p.get('w') || NaN, 6, 15), broken, dot: x !== null && y !== null && d[0] !== '' ? { x, y } : null, version: int(p.get('v') || 1, 1, 999) };
}
export function write({ text, words, broken, dot }) {
  const p = new URLSearchParams(); p.set('t', text); p.set('w', words);
  if (broken.length) p.set('b', broken.map(f => `${f.cell}.${f.value}`).join('-'));
  if (dot) p.set('d', `${dot.x}.${dot.y}`);
  if (VERSION !== 1) p.set('v', VERSION);
  return `#${p}`;
}
