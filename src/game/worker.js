// Runs the machine away from the page, and decides how fast its clock goes. The clock is the one thing the visitor's hands
// really control: it stands still while they look, creeps while they touch, and runs when they let go.
import { buildCPU } from '../hdl/cpu.js';
import { evaluate } from '../trace/nets.js';
import { Live, moduleFor } from '../sim/live.js';
import { compile } from './rom.js';
import { GATES, WORDS } from './gates.js';
import { Keeper } from './keeper.js';
import { Story, pack, unpack } from './story.js';

const cpu = buildCPU(); let story, K, mode = 'none', timer = 0, sent = 0, id = 0, queue = [];
let trying = 0, found = null, index = 0, beats = [], good = null, before = null, pins = [], held = null, t0 = 0, done = 0, plan = null, instant = false, quiet = false, touched = false;
const PAGES = [...GATES, WORDS], back = m => { K.restore(m); return story.back(m); };
const fault = list => { K.break(list); story.note(list); };                // break exactly these gates from now on, and remember when
const clock = () => performance.now();
const LETTERS = c => c === 32 ? 'a gap' : c > 32 && c < 127 ? `“${String.fromCharCode(c)}”` : 'a sign';

const memory = a => (a &= 0x7fff, a & 0x4000 ? K.live.ram[a & 0x3fff] : K.live.rom[a]);
// Every wire of the machine as it stands, worked out here for show. With the same state and no broken gates it also tells which wires are wrong.
function wires(faults) { const state = K.live.bits, F = new Map(faults.map(f => [f.cell, f.value])); const first = evaluate(cpu, state, 0, F); let a = 0; cpu.out.adr.forEach((n, i) => { a |= first[n] << i; }); return [evaluate(cpu, state, memory(a), F), state, memory(a)]; }

function post(extra = {}) {
  const faults = K.faults, [v, state, md] = wires(faults), ok = faults.length ? evaluate(cpu, state, md) : v, gates = new Uint8Array(cpu.cells.length);
  for (let i = 0; i < gates.length; i++) { const o = cpu.cells[i].o; gates[i] = v[o] | (v[o] !== ok[o]) << 1; }
  const lamps = Uint8Array.from(K.lampCells, c => v[cpu.cells[c].o]), dots = K.dots(), ref = K.fair(dots), b = beats[index], pc = K.live.word(0);
  sent = clock(); if (ears) setTimeout(hum, 0);
  postMessage({ type: 'state', id, mode, dots, ref, lamps, gates, quiet, typed: K.typed, index, count: beats.length, now: K.now, rate: plan?.rate || 0, open: mode === 'open', pins: pins.map(p => ({ ...p })), pc, number: K.note(K.gate.knocks ? 'knocks' : 'number'),
    say: mode === 'still' ? K.gate.letters ? `draw ${LETTERS(b.code)}` : K.program.lines[pc]?.say || '' : '', code: b?.code, at: mode === 'still' && b?.pen !== undefined ? { x: b.pen, y: b.strip * 16 } : null, ...extra }, [dots.buffer, ref.buffer, gates.buffer]);
}

// ---- standing still
const marks = b => K.gate.letters ? b.map(m => ({ x: m.pen, y: m.strip * 16, code: m.code })) : null;
function still(keep = true) {
  if (!pins.length) good = story.snap();
  let b = K.look(); if (!b.ok && K.gate.free && !pins.length && !K.typed.trim()) { b = [{ strip: 0, pen: 0, code: 32, pc: K.pc, now: K.now, at: K.save() }]; b.ok = true; } if (!b.ok) { wander(); return; }   // an empty page is not a broken one
  const was = beats.length ? index : -1; beats = b; index = keep && was >= 0 ? Math.min(was, b.length - 1) : K.stopAt(b);
  if (!K.gate.letters && !keep) index = K.stopAt(b);
  back(b[index].at); mode = 'still'; plan = null; post({ marks: marks(b) }); prepare();
}
function step(to) { if (mode !== 'still') return; trying = 0; found = null; index = Math.max(0, Math.min(beats.length - 1, to)); back(beats[index].at); post(); prepare(); }
// Get the broken machines ready before anyone asks for them, a few at a time, so that a touch is answered at once.
function prepare() {
  const mine = id, key = index; queue = K.gate.tool === 'under' ? [] : K.lampCells.map((c, j) => ({ cell: c, value: K.reg(K.page.lamps[j].reg) >> K.page.lamps[j].bit & 1 ^ 1 }));
  const next = () => { if (mode !== 'still' || id !== mine || index !== key || !queue.length) return; const f = queue.shift(); if (!pins.some(p => p.cell === f.cell)) moduleFor(cpu, [...pins, f]); setTimeout(next, 25); }; setTimeout(next, 200);
}

// ---- running. A plan is a list of stretches: how many rounds, and how long each should take.
function go(name, rounds, then) { mode = name; plan = { rounds, then, k: 0, rate: 0, last: clock(), left: 0, late: 0 }; tick(); }
function wake() { clearTimeout(timer); timer = setTimeout(tick, 8); }
function tick() {
  clearTimeout(timer); const t = clock();
  if (mode === 'held') { // the first tick is already done. Hold on, and time creeps, then runs.
    const e = (t - t0 - 260) / 1000, want = e <= 0 ? 1 : 1 + Math.min(2 ** (22 * e), 5e8), cap = K.round / 700 * 16;
    if (e > 0) { if (!K.faults.length || K.faults.at(-1) !== held) K.break([...pins, held]); const n = Math.min(cap, want - done) | 0; if (n > 0) { K.run(n); done += n; } }
    post(); wake(); return;
  }
  if (!plan) return;
  const dt = Math.min(60, t - plan.last); plan.last = t;
  if (plan.steps > 0) { // after a short touch, show the guardian's next few steps one by one
    if (t - (plan.stepAt || 0) > 75) { plan.stepAt = t; plan.steps--; K.run(K.live.phase ? 1 : 2); const pc = K.pc; if (pc === K.L.main || pc === K.L.shut || pc === K.L.open) plan.steps = 0; post(); }
    wake(); return;
  }
  const ms = plan.rounds[Math.min(plan.k, plan.rounds.length - 1)]; plan.rate = K.round / ms;
  let n = Math.max(2, plan.rate * dt | 0);
  while (n > 0) {
    if (!plan.off) { K.run(2); n -= 2; plan.late += 2; plan.off = true; }
    const a = K.now, there = K.toRound(n); n -= K.now - a; plan.late += K.now - a;
    if (there) { plan.off = false; plan.k++; plan.late = 0; if (plan.k >= plan.rounds.length) { const { then } = plan; plan = null; then(true); return; } }
  }
  if (plan.late > K.round * 5) { const { then } = plan; plan = null; then(false); return; }
  if (t - sent > 15) post(); wake();
}
const whole = () => { const a = K.dots(), b = K.right(); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
// One round of the machine as it now is, lived through on a copy, as a wave: how far on in its program it stands, one sample an instruction.
let ears = false, heard = '', watched = false;          // watched: the page is ready to show a break
function hum() {
  const runs = ['draw', 'held', 'after', 'pinned', 'wander', 'dead', 'lost', 'again'].includes(mode), key = runs ? mode + JSON.stringify(K.faults) : ''; if (!ears || key === heard) return; heard = key; if (!runs) { postMessage({ type: 'hum', wave: null }); return; }
  const m = new Live(cpu, K.live.rom); m.ram.set(K.live.ram); m.bits = K.live.bits; m.break(K.faults); const n = 11025 * 4, w = new Float32Array(n); let mean = 0; for (let i = 0; i < n; i++) { m.run(2); w[i] = (m.word(0) & 63) / 32 - 1; mean += w[i] / n; }
  for (let i = 0; i < n; i++) w[i] = (w[i] - mean) * Math.min(1, i / 400, (n - i) / 400); postMessage({ type: 'hum', wave: w }, [w.buffer]);
}
const pace = (...l) => instant ? l.map(() => 1) : l;

function open() { mode = 'open'; plan = null; if (!pins.length) good = story.snap(); post(); }
function judge(there) { // after letting go
  quiet = false;
  if (there && K.isOpen()) return open();
  if (there && whole()) return still();
  mode = 'lost'; post(); const mine = id; setTimeout(() => { if (mode === 'lost' && id === mine) { back(before || good); still(); } }, instant ? 900 : 1900);
}
function judgePins(there) {
  if (there && K.isOpen()) return open(); if (there && !K.bolt) return still(); if (!there) return wander();
  mode = 'ajar'; plan = null; post();                       // the bolt is back, but with these pins in he cannot draw the open gate
}
// A machine that no longer finds its way back to the top of the page. Watch it for a while. If the page stands still, look forty rounds
// ahead: if nothing changes in all that time, it is called dead.
const PATIENCE = 40;
function look40() { const m = K.save(), was = K.dots(); let same = true; for (let i = 0; same && i < PATIENCE * 7; i++) { K.run(K.round / 7 | 0); const d = K.dots(); for (let j = 0; same && j < d.length; j++) same = d[j] === was[j]; } K.restore(m); return same; }
function wander() {
  mode = 'wander'; let calm = 0, last = ''; plan = null; const mine = id, count = 0;
  const on = () => { if (mode !== 'wander' || id !== mine) return; K.run(Math.max(2, K.round / 700 * 30 | 0)); if (K.isOpen()) return open(); let h = 0; const r = K.live.ram; for (let i = 0; i < K.page.words; i++) h = Math.imul(h ^ r[i], 16777619); calm = h === last ? calm + 1 : 0; last = h; if (calm > 45) { if (look40()) mode = 'dead'; else calm = 0; } post(); if (mode === 'wander') timer = setTimeout(on, 30); };
  post(); clearTimeout(timer); timer = setTimeout(on, 30);
}

function fresh(word) { K.load(K.gate, K.n, K.kind, word); story = new Story(K); good = before = story.snap(); beats = []; index = 0; quiet = true; still(false); quiet = false; }

const act = {
  load({ n, kind, typed, fast }) {
    id++; found = null; trying = 0; clearTimeout(timer); pins = []; held = null; beats = []; index = 0; plan = null; instant = !!fast; K.load(PAGES[n], n, kind, typed ?? PAGES[n].typed); story = new Story(K); good = before = story.snap(); const { rom, ...page } = K.page; page.cells = K.lampCells;
    postMessage({ type: 'page', id, n, kind, typed: K.typed, page, round: K.round }); quiet = true;
    if (instant) { still(false); quiet = false; return; }
    K.restore(K.begin); go('draw', [1100, 1], () => { still(false); quiet = false; });
  },
  step({ to }) { step(to); },
  watched() { watched = true; },
  ears({ on }) { ears = on; heard = ''; if (on) hum(); },
  // The gates that this lamp hangs on right now: flip any one of them for this tick, and the lamp comes out different.
  // Why is the gate open, or why is this dot wrong?
  why({ x, y }) {
    if (!['still', 'open', 'ajar', 'wander', 'dead'].includes(mode)) return; clearTimeout(timer); const a = x === undefined ? story.whyOpen() : story.whyDot(x, y);
    postMessage({ type: 'answer', id, x, y, answer: a && { title: a.told.title, tests: a.told.tests, steps: a.told.steps.map(s => ({ say: s.say, cells: s.path || s.at?.light?.cells || [] })) } }); if (mode === 'wander') wander();
  },
  // Everything since the page was drawn, as text for an address.
  share() { const { base } = story, text = pack({ kind: K.kind, typed: base.typed, base: base.now, events: story.events, until: K.now }); postMessage({ type: 'link', id, text: unpack(text, cpu.cells.length) && text.length < 30000 ? text : null }); },
  // Someone else's story: draw their page, then let it all happen again, slowed so that it can be watched.
  again({ text, n, calm }) {
    const s = unpack(text, cpu.cells.length); if (!s || !PAGES[n]) { postMessage({ type: 'nolink' }); return; }
    act.load({ n, kind: s.kind, typed: s.typed, fast: true }); const t = story.base.now, mine = id; clearTimeout(timer); back(story.base); quiet = true; mode = 'again'; post(); const list = s.events.map(e => ({ ...e, now: e.now + t })), end = s.until + t; let k = 0, last = 0;
    const first = list.findIndex(e => e.faults), jump = first < 0 ? end : list[first].now, happen = e => { if (e.faults) { quiet = false; pins = e.faults.slice(); fault(pins); } else if (e.press) { K.press(...e.press); story.add({ press: e.press }); } else { K.type(e.word); story.add({ word: e.word }); } };
    const run = () => {
      if (mode !== 'again' || id !== mine) return; const now = clock(), dt = Math.min(60, now - (last || now)); last = now;
      let left = K.now < jump ? 5e6 : Math.max(2, dt * Math.max(K.round / 1100, (end - jump) / 9000) | 0);
      while (left > 0 && (K.now < end || k < list.length)) { const to = k < list.length ? list[k].now : end, a = K.now; if (a < to) { if (K.pc === K.L.main && !K.live.phase) { top = story.snap(); K.run(Math.min(2, to - a)); } else K.to(K.L.main, Math.min(left, to - a)); left -= K.now - a; continue; } if (k < list.length) { if (k === first && !again) { if (!again && !watched && (waited += 60) < 9000) { timer = setTimeout(run, 60); last = 0; return; } again = true; post(); timer = setTimeout(run, 1100); last = 0; return; } happen(list[k++]); } }
      if (K.now < end || k < list.length) { post(); timer = setTimeout(run, 8); return; }
      instant = CALM; pins = K.faults.slice(); if (pins.length) end_(end); else go('after', pace(300, 300, 300), judge);
    }; let again = false, waited = 0, top = null; const CALM = !!calm;
    // The replay is over, and pins are in. Put the page in the state it was in for the one who sent it.
    const end_ = end => {
      if (K.isOpen()) return open(); const m = story.snap(), last = list.at(-1)?.now ?? 0;
      if (K.bolt) { const ok = K.past(K.L.main, K.round * 5); K.restore(m); if (!ok) return wander(); mode = 'ajar'; return post(); }
      if (top && last <= top.now) { // the sender was looking at one of the steps after this pass through the top of the page
        K.restore(top); const b = K.look(), i = b.ok ? b.findIndex(x => x.now === end) : -1; if (i >= 0) { beats = b; index = i; K.restore(b[i].at); mode = 'still'; plan = null; post({ marks: marks(b) }); prepare(); return; } K.restore(m); }
      const ok = K.toRound(K.round * 5); K.restore(m); if (ok) still(false); else wander();
    };
    timer = setTimeout(run, 60);
  },
  under({ j }) {
    if (mode !== 'still') return; const at = K.save(); K.run(1); const F = new Map(pins.map(p => [p.cell, p.value])), state = K.live.bits, l = K.page.lamps[j]; K.restore(at);
    const a = K.lampCells[j], d = cpu.cells[a].a, v = evaluate(cpu, state, 0, F), list = [];
    for (let c = 0; c < cpu.G; c++) { if (F.has(c)) continue; const value = v[cpu.cells[c].o] ^ 1; if (evaluate(cpu, state, 0, new Map([...F, [c, value]]))[d] !== v[d]) list.push({ cell: c, value }); }
    found = { j, at, list }; trying = 0; postMessage({ type: 'under', id, j, bit: l.bit, list });
  },
  // Pin every one of those gates in turn, on this very machine, and see which ones he survives. Takes some seconds.
  try() {
    if (mode !== 'still' || !found || !found.list.length) return; const mine = ++trying || (trying = 1), { list, at } = found, left = list.slice(), alive = []; const here = id;
    const next = () => {
      if (trying !== mine || id !== here || mode !== 'still') return; const f = left.shift();
      if (f) { K.restore(at); K.break([...pins, f]); let ok = true; for (let i = 0; ok && i < 3; i++) ok = K.past(K.L.main, K.round * 5); K.break(pins); K.restore(at); if (ok) alive.push(f); }
      postMessage({ type: 'tried', id, left: left.length, list: [...alive, ...left], alive: alive.length, all: list.length }); if (left.length) setTimeout(next, 0); else found = { ...found, list: alive };
    }; next();
  },
  // The gate's own solution, done by the site for a visitor who asked for it.
  async show() {
    // He starts from the beginning, with the word this gate was made with: what the visitor has done so far may be in the way.
    if (!K.gate.solve.length) return; const calm = instant; act.load({ n: K.n, kind: K.kind, fast: true }); instant = calm;
    const mine = id, until = async (...m) => { while (id === mine && !m.includes(mode)) await new Promise(r => setTimeout(r, 40)); return id === mine; }, rest = ms => new Promise(r => setTimeout(r, ms));
    for (const s of K.gate.solve) {
      if (id !== mine || !await until('still', 'open')) return; if (mode === 'open') return; const f = K.find(beats, s); step(f.i); await rest(700); if (id !== mine) return;
      postMessage({ type: 'shown', id, j: f.j, cell: f.cell });
      if (K.gate.tool === 'hold') { act.hold({ j: f.j }); await rest(160); act.release(); } else act.pin({ cell: f.cell, value: f.value }); await rest(300); if (K.gate.tool === 'under') { if (!await until('ajar', 'open')) return; await rest(1200); if (mode === 'ajar') act.pin({ cell: f.cell }); }
    }
  },
  hold({ j }) {
    if (K.gate.tool !== 'hold') return;                      // each gate allows one kind of break
    if (mode === 'held') { K.break(pins); done = 0; } else { if (mode !== 'still') return; before = story.snap(); }
    const l = K.page.lamps[j], cell = K.lampCells[j]; held = { cell, value: K.reg(l.reg) >> l.bit & 1 ^ 1 }; story.note([...pins, held]); plan = null; mode = 'held'; t0 = clock(); done = 1; touched = true;
    // the very first tick is worked out here from the same list of gates, because building the fast version takes a moment
    const [v] = wires([...pins, held]); let a = 0, d = 0; cpu.out.adr.forEach((n, i) => { a |= v[n] << i; }); cpu.out.wd.forEach((n, i) => { d |= v[n] << i; }); if (v[cpu.out.we] && a & 0x4000) K.live.ram[a & 0x3fff] = d;
    K.live.bits = Array.from({ length: cpu.F }, (_, i) => v[cpu.cells[cpu.G + i].a]); K.now++; K.faults = [...pins, held]; post(); wake();
  },
  release() { if (mode !== 'held') return; const short = done < 60; held = null; fault(pins); go('after', pace(420, 420, 200), judge); if (short && !K.gate.letters) plan.steps = instant ? 0 : 14; },
  pin({ cell, value }) {
    if (K.gate.tool === 'hold') return;
    if (!['still', 'wander', 'dead', 'pinned', 'open', 'ajar'].includes(mode)) return; trying = 0; const i = pins.findIndex(p => p.cell === cell);
    if (i >= 0) pins.splice(i, 1); else { if (pins.length > 2) { post({ full: true }); return; } if (value === undefined) { const [v] = wires(pins); value = v[cpu.cells[cell].o] ^ 1; } if (!pins.length) before = good; pins.push({ cell, value }); }
    clearTimeout(timer); touched = true; if (!pins.length && !K.bolt && beats.length === 0) back(good); fault(pins);
    if (!pins.length && !K.bolt) { go('after', pace(500, 400, 300), judge); } else go('pinned', pace(1300, 900, 500, 300), judgePins);
  },
  mend() { if (mode === 'none' || mode === 'draw') return; clearTimeout(timer); id++; pins = []; held = null; K.break([]); const old = back(good); beats = []; if (old && K.gate.free) fresh(K.typed); else if (old) { mode = 'after'; quiet = true; post({ mended: true }); go('after', [60, 60, 60], judge); return; } else if (K.bolt) open(); else still(false); post({ id, mended: true }); },
  type({ word }) {
    if (!K || word === K.typed || mode === 'gone') return; clearTimeout(timer); trying = 0;
    // On the visitor's own page nothing is remembered of the words before these, so a link holds only what was there when it was broken.
    if (K.gate.free && !pins.length && ['still', 'draw'].includes(mode)) return fresh(word);
    K.type(word); story.add({ word }); quiet = !pins.length; go(pins.length ? 'pinned' : 'after', [60, 60, 60], pins.length ? judgePins : judge);   // a new number is on the page after three rounds
  },
  press({ x, y }) { if (!['still', 'open'].includes(mode)) return; const was = mode; K.press(x, y); story.add({ press: [x, y] }); quiet = !pins.length; go(pins.length ? 'pinned' : 'after', [60, 60, 60], there => { quiet = false; if (K.gone) { postMessage({ type: 'gone', id, n: K.n }); mode = 'gone'; return; } if (was === 'open') return open(); (pins.length ? judgePins : judge)(there); }); },
};
onmessage = ({ data: m }) => {
  if (m.type === 'start') { K = new Keeper(cpu, compile(m.source)); postMessage({ type: 'ready' }); return; }
  try { act[m.type]?.(m); } catch (e) { postMessage({ type: 'error', what: e.stack }); }
};
