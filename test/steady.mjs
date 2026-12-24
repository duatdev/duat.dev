// Whatever the machine does, no dot may flash quickly, the first change must show at once, and what is left on show must be the truth.
import assert from 'node:assert';
import { createSteady, REST } from '../src/ui/steady.js';
const N = 500, s = createSteady(), last = new Float64Array(N).fill(-1e9); let prev = null, seed = 5, flips = 0; const rnd = () => (seed = Math.imul(seed, 1103515245) + 12345 >>> 0) / 2 ** 32;
let t = 0, dots, ref = Uint8Array.from({ length: N }, () => rnd() < .3); const check = o => { for (let i = 0; i < N; i++) { const v = o.dots[i] | o.ref[i] << 1; if (prev && v !== prev[i]) { assert.ok(t - last[i] >= REST); last[i] = t; flips++; } } prev = Uint8Array.from(o.dots, (d, i) => d | o.ref[i] << 1); return o; };
dots = ref.slice(); check(s.take(dots, ref, t)); t = 1000; dots = dots.map(d => d ^ 1); const first = check(s.take(dots, ref, t)); assert.deepEqual(first.dots, dots, 'the first change shows at once');
for (let k = 0; k < 600; k++) { t += 16; dots = k % 3 ? dots.slice() : k < 300 ? dots.map(d => d ^ 1) : Uint8Array.from(dots, d => rnd() < .3 ? d ^ 1 : d); check(s.take(dots, ref, t)); }
let o, w = 1; while (w < Infinity) { o = check(s.next(t)); w = o.wait; if (w < Infinity) t += w; } assert.deepEqual(o.dots, dots); assert.deepEqual(o.ref, ref); assert.ok(flips > N * 5);
console.log(`steady: ${flips} changes shown, never two on one dot within ${REST} ms, and the end is the truth`);
