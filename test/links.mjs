// A link must bring back the very same machine: every bit of it, at the last tick. Links made today must still work later, so one is kept here.
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { buildCPU } from '../src/hdl/cpu.js';
import { GATES, WORDS } from '../src/game/gates.js';
import { compile } from '../src/game/rom.js';
import { Keeper } from '../src/game/keeper.js';
import { Story, pack, unpack } from '../src/game/story.js';
const cpu = buildCPU(), program = compile(fs.readFileSync(new URL('../firmware/gates.asm', import.meta.url), 'utf8')), A = new Keeper(cpu, program), B = new Keeper(cpu, program), PAGES = [...GATES, WORDS];
let seed = 99; const rnd = n => { seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ seed >>> 12) >>> 0) % n; };
const WORD = ['MAAT', 'Naïve café', 'a~b_c.d/e', 'HAL', '', 'Αθήνα, ½ + 5 €'];
function play(K, s) { const t = K.now; for (const e of [...s.events, { now: s.until }]) { while (K.now < e.now + t) K.run(e.now + t - K.now); if (e.faults) K.break(e.faults); if (e.press) K.press(...e.press); if (e.word !== undefined) K.type(e.word); } }
let n = 0, longest = 0;
for (let k = 0; k < 26; k++) {
  const i = k % PAGES.length, g = PAGES[i], kind = k % 2 ? 'tall' : 'wide'; A.load(g, i, kind); const S = new Story(A);
  for (let j = 0; j < 1 + rnd(5); j++) { const q = rnd(4); A.run(rnd(A.round)); if (q === 0) { const word = WORD[rnd(g.free ? 6 : 1)]; A.type(word); S.add({ word }); } else if (q === 1) { const press = [rnd(200), rnd(150)]; A.press(...press); S.add({ press }); } else { const f = rnd(4) ? [{ cell: rnd(cpu.cells.length), value: rnd(2) }] : []; A.break(f); S.note(f); } if (!rnd(5)) { const m = S.snap(); A.run(3000); A.restore(m); S.back(m); } }
  A.run(rnd(2 * A.round)); const text = pack({ kind, typed: S.base.typed, base: S.base.now, events: S.events, until: A.now }), s = unpack(decodeURI(encodeURI(text)), cpu.cells.length); assert.ok(s, text); assert.deepEqual(s.events.map(e => e.word), S.events.map(e => e.word), text); longest = Math.max(longest, text.length);
  B.load(g, i, s.kind, s.typed); B.break([]); play(B, s); assert.deepEqual(B.live.bits, A.live.bits, `${g.id}: ${text}`); assert.deepEqual(B.live.ram, A.live.ram, g.id); S.rounds(); assert.deepEqual(S.replay.m.bits, A.live.bits, g.id); A.break([]); n++;
}
for (const bad of ['', '1w', '1w~HAL', '2w~HAL~z1', '1w~HAL~f1_zzzz~z1', '1w~HAL~f-1_1~z1', '1w~%E0%A4%A~f1_1~z1', '1w~HAL~z99999999', 'x'.repeat(5000)]) assert.equal(unpack(bad, cpu.cells.length), null, bad);
// This link was made on 24 December 2026. If this fails, the program, the numbers of the gates or the page has changed, and every link already sent is broken.
const gold = unpack('1w~LIVE%20and%20let%20live%2E~trs_LIVE%20and%20learn%2E~f3uw_34f~z16us', cpu.cells.length); B.load(WORDS, PAGES.indexOf(WORDS), gold.kind, gold.typed); B.break([]); play(B, gold);
assert.equal(crypto.createHash('sha256').update(B.live.ram.slice()).update(JSON.stringify([...B.live.bits])).digest('hex').slice(0, 24), '0cd64ebdb6ce6e1134525d63', 'an old link no longer brings back the same machine');
console.log(`links: ${n} random stories came back bit for bit; the longest took ${longest} characters`);
