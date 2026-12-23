import { buildCPU } from '../hdl/cpu.js';
import { Engine } from '../engine/client.js';
import { Breaks } from '../engine/breaks.js';
import { Recording } from '../sim/record.js';
import { PAGE } from '../sim/engine.js';
import { stateAt, evaluate } from '../trace/nets.js';
import { cellPlace, cellName } from '../trace/names.js';
import { encode, charOf } from '../font/glyphs.js';
import { Sheet } from './sheet.js';
import { Player } from './player.js';
import { Thread } from './thread.js';
import { Why } from './why.js';
import * as link from './link.js';

const $ = id => document.getElementById(id), fmt = n => n.toLocaleString('en-US'), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const calm = matchMedia('(prefers-reduced-motion: reduce)'), narrow = matchMedia('(max-width: 900px)');
const press = matchMedia('(hover: hover)').matches ? 'Click' : 'Tap';
const began = performance.now(), cpu = buildCPU(), slow = performance.now() - began > 30;
const engine = new Engine(), breaks = new Breaks(cpu.G + cpu.F);
const sheet = new Sheet($('sheet')), player = new Player(), thread = new Thread($('thread'));
document.querySelectorAll('[data-gates]').forEach(e => { e.textContent = fmt(cpu.G); });
document.querySelectorAll('[data-bits]').forEach(e => { e.textContent = fmt(cpu.F); });

const INTRO = `This page is drawn by a computer made of ${fmt(cpu.G)} gates. Type over it. Then break a gate, and ask why.`;
const shared = link.read(location.hash);
const state = { text: shared ? shared.text.slice(0, 200) : INTRO, words: shared?.words || 0, fixed: !!shared?.words, broken: [], dot: null, run: null, touched: !!shared, harm: false };
let view = null;

// ---------- the chip ----------
const caption = cell => {
  if (!view) return;
  const c = cell ?? -1; caption.cell = c;
  if (c < 0) { $('caption').textContent = state.harm ? `The redder a gate, the more these words suffer if it breaks alone. ${caption.done ? 'Blue ones do little or nothing.' : 'Dark ones are not tried yet.'}` : `Every gate in the computer. ${press} one to break it.`; return; }
  const b = state.broken.find(f => f.cell === c);
  $('caption').textContent = `${cap(cellName(cpu, c))}, ${cellPlace(cpu, c)}. ${b ? `Stuck at ${b.value}. ${press} to repair it.` : `${press} to break it.`}`;
};
const cap = s => s[0].toUpperCase() + s.slice(1);
// The words come first. Laying out the chip holds up the page for a moment, so a slow device does it after the first drawing.
async function chip(first) {
  $('caption').textContent = `Placing ${fmt(cpu.G)} gates.`;
  await first; await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
  if (slow) while (player.playing) await new Promise(r => setTimeout(r, 60));
  try {
    const { DieView } = await import('../die/view.js'); view = new DieView($('chip'), cpu, { labels: $('labels') });
    view.onTap = c => { if (c >= 0) toggle(c); }; view.onHover = c => { caption(c); wake(); };
    view.resize(); new ResizeObserver(() => { view.resize(); wake(); }).observe($('chip').parentElement); if (state.run) view.setBroken(state.run.faults); lit = -1; if (window.gates) window.gates.view = view;
  } catch (e) { console.warn(e); $('chip').hidden = true; $('harm').parentElement.hidden = true; $('caption').textContent = 'The chip needs WebGL2, which this browser does not offer. Everything else still works.'; }
  caption(); wake();
}

// ---------- running the machine ----------
const sentence = () => { const e = encode(state.text); return e; };
function measure() {
  const box = $('sheet').parentElement.clientWidth, dpr = Math.min(devicePixelRatio || 1, 4);
  if (!state.fixed) state.words = clamp(Math.floor(box / (16 * (box >= 520 ? 3 : 2))), 9, 15);
  return { box, dpr };
}
function linesOf(log) { let m = 0; for (let i = 1; i < log.length; i += 2) { const a = (log[i] >>> 16) - PAGE; if (a >= 0 && a < 0x3f00) m = Math.max(m, a / state.words | 0); } return (m >> 4) + 1; }

let running = false, again = null;
// Only the newest request matters. While one run is under way, later ones wait and all but the last are dropped.
async function run(reason, extra = {}) {
  if (running) { again = [reason, { ...again?.[1], ...extra }]; return; }
  running = true;
  const { codes, missing } = sentence(), faults = state.broken.map(f => ({ ...f }));
  measure(); note(missing);
  try {
    const r = await engine.ask('run', { codes, widthWords: state.words, faults });
    await extra.wait;
    if (!again) present(r, reason, extra);
  } catch (e) { $('status').textContent = `The machine could not run: ${e.message}`; }
  running = false;
  if (again) { const [a, b] = again; again = null; run(a, b); } else breaks.paused = false;
}

function present(r, reason, extra) {
  const before = state.run, now = performance.now(), broken = r.faults.length > 0;
  const { box } = measure(), lines = clamp(linesOf(r.logs[0]) + 1, narrow.matches ? 5 : 5, 15);
  sheet.layout(box, state.words, lines);
  const old = before && before.widthWords === r.widthWords ? sheet.final : null;
  sheet.show(r.logs, broken);
  r.rec = new Recording(r.data, r.lanes, r.lanes - 1); r.map = new Map(r.faults.map(f => [f.cell, f.value])); r.last = Math.max(0, r.ticks - 1);
  state.run = r; r.marks = sheet.count();
  $('scrub').max = r.last; player.load(r.last);
  thread.hide(); if (reason !== 'link') unask();
  view?.setBroken(r.faults); view?.setMistake(null);
  const total = r.last, quick = calm.matches;
  let plan = [];
  if (quick) plan = [];
  else if (reason === 'first') plan = [{ from: 0, to: total, ms: 2600 }];
  else if (reason === 'heal') plan = [{ from: 0, to: total, ms: 1100 }];
  else if (reason === 'break') {
    const w = sheet.firstWrong(extra.before && extra.before.length === sheet.page.length ? extra.before : null);
    if (w) {
      const lead = Math.max(0, w.t - 14), out = Math.min(total, w.t + 170);
      plan = [{ from: 0, to: lead, ms: clamp(lead / total * 2600, 160, 1100), then: () => pull(extra.cell, w) }, { from: lead, to: out, ms: 900 }, { from: out, to: total, ms: clamp((total - out) / total * 2800, 500, 2800) }];
    } else plan = [{ from: 0, to: total, ms: 2200 }];
  } else { // typing: carry on from the first thing that changed
    let k = 0; const a = sheet.writes, b = before?.writes || [];
    if (before && before.widthWords === r.widthWords) while (k < a.length && k < b.length && a[k].i === b[k].i && a[k].v === b[k].v) k++;
    const from = k < a.length ? Math.max(0, a[k].t - 1) : total;
    sheet.seek(from, now, true); plan = [{ from, to: total, ms: clamp((total - from) / 28, 90, 650) }];
  }
  r.writes = sheet.writes;
  player.onEnd = finish;
  if (plan.length) player.play(plan, now); else player.seek(total);
  if (!player.playing) { sheet.seek(total, now, true); finish(); }
  listBroken(); say(); wake();
  clearTimeout(run.sweep); run.sweep = setTimeout(sweep, reason === 'first' ? 500 : 700);
}

function pull(cell, dot) {
  if (!view || !(cell >= 0)) return;
  thread.show(() => gateEnd(cell), () => dotEnd(dot));
  clearTimeout(pull.t); pull.t = setTimeout(() => { if (!state.dot) thread.hide(); }, 1900);
}
const onScreen = p => p.y > -4 && p.y < innerHeight + 4 && p.x > -4 && p.x < innerWidth + 4;
function dotEnd(d) { const p = sheet.pointOf(d), g = sheet.gapUnder(d); return onScreen(p) ? { ...p, gap: g.y, edge: Math.min(innerWidth - 7, g.right + 8) } : null; }
function gateEnd(cell) {
  const r = $('chip').getBoundingClientRect(), p = view.pointOf(cell), x = r.left + p.x, y = r.top + p.y;
  if (!onScreen({ x, y }) || p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height) return null;
  return { x, y, gutter: narrow.matches ? { vertical: false, at: r.top - 8 } : { vertical: true, at: r.left } };
}

function finish() {
  sheet.done = true; const r = state.run; say();
  hint();
  if (state.ask) { const d = state.ask; state.ask = null; ask(d); }
  wake();
}
function hint() {
  const r = state.run, h = $('hint'); if (!r) return;
  h.textContent = state.dot || player.playing ? '' : r.faults.length ? r.marks.extra + r.marks.missing ? `${press} a red dot to ask why it went wrong.` : '' : r.marks.all ? `${press} any dot to ask why it is there.` : '';
}
function say() {
  const r = state.run; if (!r) return;
  const m = r.marks, s = $('status');
  if (!r.faults.length) s.textContent = m.all ? `Worked out in ${fmt(Math.max(1, Math.round(r.ms)))} ms. This is the replay.` : 'Nothing to draw.';
  else if (player.playing) s.textContent = `Drawing with ${r.faults.length === 1 ? 'a broken gate' : `${r.faults.length} broken gates`}.`;
  else if (!m.extra && !m.missing) s.textContent = `${r.faults.length === 1 ? 'That gate makes' : 'Those gates make'} no difference to these words.`;
  else s.textContent = `${fmt(m.right)} of ${fmt(m.all)} dots are right${m.extra ? `, ${fmt(m.extra)} are stray` : ''}.${r.finished ? '' : ' It never finished, so we stopped it.'}`;
}
function note(missing) { const n = $('note'); n.hidden = !missing.length; if (missing.length) n.textContent = `The machine has no letter for ${missing.slice(0, 5).map(m => [...m].slice(0, 8).join('')).join(' ')}${missing.length > 5 ? ' and others' : ''}, so it draws an empty box.`; }

// ---------- breaking and repairing ----------
async function snap(cell, value) {
  if (state.broken.length >= 6 || state.broken.some(f => f.cell === cell)) return;
  touch(); unask(); thread.hide(); player.playing = false; breaks.paused = true; // the visitor comes before the background work
  const before = sheet.final ? sheet.final.slice() : null;
  let reached; const front = new Promise(r => { reached = r; }), floor = new Promise(r => setTimeout(r, calm.matches ? 0 : 480));
  if (view) view.shock(cell, { onReach: () => reached() }); else reached();
  setTimeout(reached, 900);
  navigator.vibrate?.(18);
  $('status').textContent = ''; $('hint').textContent = ''; wake();
  if (value === undefined) value = await choose(cell);
  state.broken = [...state.broken, { cell, value }]; if (caption.cell === cell) caption(cell);
  const hit = Promise.all([front, floor]).then(() => { if (!calm.matches) { const s = $('sheet').parentElement; s.classList.remove('hit'); void s.offsetWidth; s.classList.add('hit'); } });
  run('break', { cell, before, wait: hit });
}
// A tapped gate can stick at 0 or at 1. Try both on these words and take the one that shows more.
async function choose(cell) {
  let a = breaks.get(cell, 0), b = breaks.get(cell, 1);
  if (!a || !b || state.broken.length) {
    const { codes } = sentence();
    try { [a, b] = await engine.ask('sweep', { codes, widthWords: state.words, rows: sheet.rows, already: state.broken, breaks: [{ cell, value: 0 }, { cell, value: 1 }] }); } catch { return 1; }
  }
  const score = r => { const d = Breaks.damage(r); return d === 0 ? -1 : Breaks.kept(r) < .12 ? .2 : d; };
  return score(a) > score(b) ? 0 : 1;
}
function mend(cell) { state.broken = state.broken.filter(f => f.cell !== cell); view?.heal(cell); touch(); unask(); run('heal'); }
function toggle(cell) { state.broken.some(f => f.cell === cell) ? mend(cell) : snap(cell); }
const recent = new Set();
$('break').onclick = async () => {
  const b = $('break'); if (b.disabled) return;
  if (state.broken.length) { state.broken.forEach(f => view?.heal(f.cell)); state.broken = []; } // a fresh machine each time, so one break shows one effect
  let p = breaks.pick(recent);
  if (!p) { b.disabled = true; for (let i = 0; i < 60 && !(p = breaks.pick(recent)); i++) await new Promise(r => setTimeout(r, 100)); b.disabled = false; }
  if (!p) { $('status').textContent = 'No single gate spoils these words without wiping them out. Try tapping one on the chip.'; return; }
  recent.add(p.cell); snap(p.cell, p.value);
};
$('repair').onclick = () => { state.broken.forEach(f => view?.heal(f.cell)); state.broken = []; touch(); unask(); run('heal'); };
function listBroken() {
  const u = $('broken'), many = state.broken.length > 1; u.replaceChildren(); u.classList.toggle('many', many); if (view) caption(caption.cell); $('repair').disabled = !state.broken.length;
  for (const f of state.broken) {
    const li = document.createElement('li'); li.textContent = `${cap(cellName(cpu, f.cell))}, ${cellPlace(cpu, f.cell)}, is stuck at\u00a0${f.value}.`;
    if (many) { const k = document.createElement('button'); k.type = 'button'; k.textContent = 'Repair'; k.onclick = () => mend(f.cell); li.append(' ', k); }
    u.append(li);
  }
}
function sweep() {
  if (document.hidden) return;
  const { codes } = sentence(); if (!codes.length) { breaks.stop(); return; }
  breaks.start({ codes, widthWords: state.words, rows: sheet.rows });
}
breaks.onProgress = k => {
  const done = k >= 1; if (done !== !!caption.done) { caption.done = done; caption(caption.cell); }
  $('harm-done').textContent = k < 1 ? `${Math.floor(k * 100)}% tried` : 'all tried';
  if (state.harm) { view?.setHarm(breaks.harm()); wake(); }
};
$('harm').onchange = e => { state.harm = e.target.checked; view?.setHarm(state.harm ? breaks.harm() : null); caption(caption.cell); wake(); };

// ---------- asking why ----------
const why = new Why($('why'), { onStep: step, onClose: () => { unask(); touch(false); wake(); } });
let question = 0;
async function ask(d) {
  const r = state.run; if (!r || sheet.kind(d.x, d.y) === 'blank') return;
  const mine = ++question; state.dot = d; sheet.dot = d; sheet.hover = null; $('hint').textContent = ''; thread.hide(); touch(false);
  if (player.playing) { player.seek(r.last); sheet.seek(r.last, performance.now(), true); sheet.done = true; say(); }
  const slow = setTimeout(() => { if (mine === question) why.busy(); }, 160); wake(); breaks.paused = true;
  try {
    const a = await engine.ask('why', d); clearTimeout(slow); if (mine !== question) return;
    why.show(a);
    if (a.cells.length && view) thread.show(() => gateEnd(a.cells[0]), () => dotEnd(d));
    if (narrow.matches) $('sheet').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
  } catch (e) { clearTimeout(slow); if (mine === question) { why.close(); $('status').textContent = `That question failed: ${e.message}`; } }
  breaks.paused = false; wake();
}
function unask() { question++; if (!state.dot && !why.answer) return; state.dot = null; sheet.dot = null; why.close(); thread.hide(); view?.setMistake(null); view?.setSelected(-1); }
function step(s, i, first) {
  if (!first && s.tick >= 0) { player.seek(s.tick); sheet.seek(player.pos, performance.now(), true); }
  lit = -1;
  if (view) {
    if (s.light) { view.settle(s.light.values); view.setMistake({ cells: s.light.cells, nets: s.light.nets }); } else view.setMistake(null);
  }
  wake();
}

// ---------- sharing ----------
function touch(changed = true) { if (changed) state.touched = true; clearTimeout(touch.t); touch.t = setTimeout(() => { if (state.touched) history.replaceState(null, '', address()); }, 250); }
const address = () => link.write({ text: state.text, words: state.words, broken: state.broken, dot: state.dot });
$('share').onclick = async () => {
  state.touched = true; const url = new URL(address(), location.href).href, b = $('share'); history.replaceState(null, '', url);
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: 'The Book of Gates', url }); return; }
    await navigator.clipboard.writeText(url); b.textContent = 'Link copied';
  } catch (e) { if (e.name === 'AbortError') return; b.textContent = 'Copy it from the address bar'; }
  setTimeout(() => { b.textContent = 'Copy link'; }, 1800);
};

// ---------- hands ----------
const words = $('words'); words.value = state.text;
const grow = () => { words.style.height = 'auto'; words.style.height = `${words.scrollHeight + 3}px`; }; grow(); document.fonts?.ready.then(grow);
words.oninput = () => { grow(); state.text = words.value; state.fixed = false; touch(); run('type'); };
words.onfocus = () => { if (!state.touched) words.select(); };
$('form').onsubmit = e => e.preventDefault();
addEventListener('hashchange', () => location.reload());
const canvas = $('sheet');
canvas.onpointermove = e => { if (e.pointerType !== 'mouse' || !state.run) return; const d = sheet.dotAt(e.clientX, e.clientY, 7); if (d?.x !== sheet.hover?.x || d?.y !== sheet.hover?.y) { sheet.hover = d; wake(); } };
canvas.onpointerleave = () => { if (sheet.hover) { sheet.hover = null; wake(); } };
canvas.onclick = e => { const d = sheet.dotAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 7 : 16); if (d) ask(d); else if (state.dot) { unask(); touch(false); wake(); } };
canvas.onkeydown = e => {
  const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (m) { e.preventDefault(); const h = sheet.hover || state.dot || { x: 0, y: 6 }, k = e.shiftKey ? 8 : 1; sheet.hover = { x: clamp(h.x + m[0] * k, 0, sheet.words * 16 - 1), y: clamp(h.y + m[1] * k, 0, sheet.rows - 1) }; wake(); }
  else if ((e.key === 'Enter' || e.key === ' ') && sheet.hover) { e.preventDefault(); ask(sheet.hover); }
};
$('play').onclick = () => {
  const r = state.run; if (!r) return;
  if (player.playing) player.seek(player.pos);
  else { const from = player.pos >= r.last ? 0 : player.pos; view?.setMistake(null); if (from === 0) { sheet.done = false; sheet.seek(-1, 0, true); } player.play([{ from, to: r.last, ms: (r.last - from) / r.last * 7000 }], performance.now()); }
  lit = -1; wake();
};
$('scrub').oninput = e => { player.seek(+e.target.value); view?.setMistake(null); lit = -1; wake(); };
let sizing; addEventListener('resize', () => { clearTimeout(sizing); sizing = setTimeout(() => { grow(); view?.resize(); const w = state.words; measure(); if (w !== state.words) run('type'); else if (state.run) { sheet.layout($('sheet').parentElement.clientWidth, state.words, sheet.rows / 16); } wake(); }, 80); });
addEventListener('scroll', () => { thread.place(); wake(); }, { passive: true });
addEventListener('keydown', e => { if (e.key === 'Escape' && state.dot) { unask(); touch(false); wake(); } });
document.addEventListener('visibilitychange', () => { document.hidden ? breaks.stop() : breaks.results.size < (cpu.G + cpu.F) * 2 && sweep(); });

// ---------- the loop ----------
let awake = false, lit = -1, lamp = 0;
function wake() { if (!awake) { awake = true; requestAnimationFrame(frame); } }
function frame(now) {
  awake = false; const r = state.run; let more = false;
  if (r) {
    const was = player.playing, t = player.step(now);
    sheet.seek(t, now); if (sheet.draw(now)) more = true;
    if (view && t !== lit && !(state.dot && !was && lit === -1 && why.answer?.steps[why.at]?.light)) {
      // While it plays, show single real ticks a few times a second: what changed between one tick and the next.
      if (!was || now - lamp > 95) { lamp = now; lit = t; const at = k => evaluate(cpu, stateAt(r.rec, k), r.rec.md(k), r.map); view.settle(at(was && t ? t - 1 : t)); if (was && t) view.activity(at(t)); }
    }
    const s = $('scrub'); if (+s.value !== t) s.value = t; s.style.setProperty('--at', `${t / Math.max(1, r.last) * 100}%`);
    $('clock').textContent = `tick ${fmt(t)} of ${fmt(r.last)}`;
    $('play').classList.toggle('playing', player.playing); $('play').setAttribute('aria-label', player.playing ? 'Pause' : 'Replay');
    more ||= player.playing;
  }
  if (view?.frame(now)) more = true;
  if (thread.ends) thread.place();
  if (more) wake();
}

// ---------- start ----------
measure();
(async () => {
  const first = run('first'), drawn = chip(first);
  await first;
  if (shared?.broken.length) { await drawn; // the link shows the break happening, as it did for the person who sent it
    await new Promise(r => setTimeout(r, calm.matches ? 0 : 1500));
    state.ask = shared.dot; const valid = shared.broken.filter(f => f.cell < cpu.G + cpu.F), last = valid.pop();
    state.broken = valid; if (last) snap(last.cell, last.value);
  } else if (shared?.dot) state.ask = shared.dot;
})();
if (new URLSearchParams(location.search).has('test')) window.gates = { state, sheet, player, view, breaks, engine, snap, ask, cpu, thread };
