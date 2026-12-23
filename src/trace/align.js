// Pairs up what two runs of the same program did, so that "should have been" is always compared with the
// right "was". The runs march together until a branch sends them different ways. Then each is followed to the
// place where every route from that branch must meet again (its immediate post-dominator), and they march on.
// Everything done in between has no partner, and we remember which branch was responsible.
import { OPS } from '../hdl/cpu.js';

export function meetingPoints(program) {
  if (program.meet) return program.meet;
  const n = program.words.length, EXIT = n, next = program.words.map((w, i) => {
    const op = OPS[w >> 12], to = i + 1 + ((w & 511) << 23 >> 23);
    if (op === 'halt' || op === 'jr') return [EXIT];
    if (op === 'jal') return (w >> 9 & 7) ? [i + 1] : [to];     // a call comes back, so step over it
    return op === 'bz' || op === 'bnz' ? [i + 1, to] : [i + 1];
  }).map(l => l.map(x => x < 0 || x > n ? EXIT : x));
  const all = new Set([...Array(n + 1).keys()]), post = Array.from({ length: n + 1 }, () => new Set(all));
  post[EXIT] = new Set([EXIT]);
  for (let changed = true; changed;) {
    changed = false;
    for (let i = n - 1; i >= 0; i--) {
      const s = new Set([...post[next[i][0]]].filter(x => next[i].every(y => post[y].has(x)))); s.add(i);
      if (s.size !== post[i].size) { post[i] = s; changed = true; }
    }
  }
  // nearest first: the nearest post-dominator is the one that all the others post-dominate
  return program.meet = post.map((s, i) => [...s].filter(x => x !== i && x !== EXIT).sort((a, b) => post[b].size - post[a].size));
}

// p and q: { rec, t: [ticks at which an instruction was carried out] }
export function align(p, q, meet) {
  const np = p.t.length, nq = q.t.length, twinP = new Int32Array(np).fill(-1), twinQ = new Int32Array(nq).fill(-1);
  const causeP = new Int32Array(np).fill(-1), causeQ = new Int32Array(nq).fill(-1), partings = [];
  const pc = (z, i) => z.rec.pc(z.t[i]), after = (z, i) => z.rec.pc(z.t[i] + 1);
  let i = 0, j = 0;
  while (i < np && j < nq) {
    const same = pc(p, i) === pc(q, j);
    if (same) { twinP[i] = j; twinQ[j] = i; if (after(p, i) === after(q, j)) { i++; j++; continue; } }
    const here = partings.length, i0 = same ? i + 1 : i, j0 = same ? j + 1 : j;
    partings.push({ a: p.t[i], b: q.t[j], together: same });
    let ni = np, nj = nq;
    for (const m of meet[pc(p, i) - 1] || []) {        // rec.pc is one past the instruction being done
      let x = i0, y = j0; while (x < np && pc(p, x) - 1 !== m) x++; while (y < nq && pc(q, y) - 1 !== m) y++;
      if (x < np && y < nq) { ni = x; nj = y; break; }
    }
    for (let x = i0; x < ni; x++) causeP[x] = here;
    for (let y = j0; y < nj; y++) causeQ[y] = here;
    if (ni === i && nj === j) break;
    i = ni; j = nj;
  }
  // One run ended and the other went on: the last thing they did together is where they parted.
  if ((i < np) !== (j < nq) && i > 0 && j > 0) partings.push({ a: p.t[i - 1], b: q.t[j - 1], together: true });
  for (; i < np; i++) if (twinP[i] < 0 && causeP[i] < 0) causeP[i] = partings.length - 1;
  for (; j < nq; j++) if (twinQ[j] < 0 && causeQ[j] < 0) causeQ[j] = partings.length - 1;
  return { twinP, twinQ, causeP, causeQ, partings };
}
