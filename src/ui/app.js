// The visitor's side of the glass. Everything inside the picture is drawn by the machine; this file only carries fingers and keys to
// its keeper, and what the machine has drawn to the stone. The dark ledge below speaks from outside the machine, in italics.
import { buildCPU } from '../hdl/cpu.js';
import { GATES, WORDS } from '../game/gates.js';
import { layout } from '../stone/layout.js';
import { createFlat } from './flat.js';
import { createSteady } from './steady.js';
import { createSound } from './sound.js';

const $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)'), CALM = calm.matches || new URLSearchParams(location.search).has('calm');
const cpu = buildCPU(), worker = new Worker(new URL('../game/worker.js', import.meta.url), { type: 'module' }), send = (type, m = {}) => worker.postMessage({ type, ...m });
const store = { read() { try { return JSON.parse(localStorage.getItem('gates') || '{}'); } catch { return {}; } }, write(v) { try { localStorage.setItem('gates', JSON.stringify(v)); } catch { /* private window */ } } };
const PAGES = [...GATES, WORDS], LAST = GATES.length, find = id => PAGES.findIndex(g => g.id === id);
const kept = { passed: {}, ...store.read() };

const steady = createSteady(), sound = createSound(); let settling = 0, later = 0;
const G = { n: 0, view: null, page: null, s: null, marks: null, told: false, stepped: false, hint: 0, chosen: null, under: [], hot: null, finger: null, held: -1, dirty: false, last: '', id: 0, why: null };
const flat = createFlat($('flat'), { view: { cssW: innerWidth, cssH: innerHeight, dpr: 1, dot: 4, W: 1, H: 1, ox: 0, oy: 0, w: 1, h: 1, sill: 0 }, reduced: CALM });
let stone = null, carving = false; const noStone = new URLSearchParams(location.search).has('flat');
// The stone takes a second or two to cut. Until then, and wherever there is no WebGL2, the flat page is the page.
async function carve() {
  if (carving) return; carving = true; if (noStone) { send('watched'); return; }
  try {
    const { createStone } = await import('../stone/stone.js'), v = G.view, s = await createStone($('stone'), { chip: cpu, view: lower(v), reduced: CALM }); if (v !== G.view) await s.resize(lower(G.view));
    const now = G.s; s.night(night()); s.quiet(true); if (now && now.dots.length === G.view.w * G.view.h) { s.page(now.dots, now.ref); s.gates(now.gates); } s.frame(performance.now()); stone = s; if (now) { s.quiet(now.quiet || now.mode === 'draw'); s.dead(now.mode === 'dead'); }
    document.body.classList.add('stone'); paint(); wake();
  } catch (e) { console.warn('No stone here, so the page stays flat:', e.message); }
  setTimeout(send, 700, 'watched');
}
// The stone's ledge is seen from slightly above, so its edge covers a little more than the flat one. Set it lower, or it cuts the last line.
const lower = v => ({ ...v, sill: v.sill - 2.4 }), fit = () => { flat.resize(G.view); stone?.resize(lower(G.view)); };
// The browser may take the graphics chip away at any time. The flat page stands in until it is given back.
$('stone').addEventListener('webglcontextlost', () => { document.body.classList.add('lost'); paint(); wake(); }); $('stone').addEventListener('stoneback', () => { document.body.classList.remove('lost'); paint(); wake(); });
const night = () => PAGES[G.n].free ? -1 : G.n / 11;
const each = f => { f(flat); if (stone) f(stone); };

// ---- The shape of the window
const kindNow = () => innerWidth >= innerHeight * 1.05 ? 'wide' : 'tall';
function look(kind = kindNow()) {
  const w = kind === 'wide' ? 240 : 144, h = kind === 'wide' ? 160 : 272, cssW = innerWidth, cssH = innerHeight, sill = G.sill = $('sill').offsetHeight, top = 5;
  const dot = Math.min((cssH - sill) / (h + top), cssW / (w + (kind === 'wide' ? 12 : 4))), W = cssW / dot, H = cssH / dot, ox = Math.round((W - w) / 2), oy = Math.floor((cssH - sill) / dot + 1e-6) - h;
  return G.view = { kind, cssW, cssH, dpr: Math.min(devicePixelRatio || 1, 3), dot, W, H, ox, oy, w, h, sill: H - oy - h };
}
const toPage = (x, y) => ({ x: x / G.view.dot - G.view.ox, y: y / G.view.dot - G.view.oy });
function put(el, x, y, w, h) { const d = G.view.dot; Object.assign(el.style, { left: `${(G.view.ox + x) * d}px`, top: `${(G.view.oy + y) * d}px`, width: `${w * d}px`, height: `${h * d}px` }); }

// ---- Coming to a gate
const gate = () => PAGES[G.n], here = () => { const [id, story] = location.hash.slice(1).split('/'); return { n: find(id), story }; };
function go(n, { fast = false, story = null } = {}) {
  clearTimeout(later); G.n = n; const g = gate(); Object.assign(G, { showing: false, keep: null, page: null, s: null, marks: null, told: false, stepped: false, hint: 0, chosen: null, under: [], hot: null, held: -1, dirty: false, why: null });
  if (!story) history.replaceState({ n }, '', `#${g.id}`); document.title = `${g.title} · The Book of Gates`;
  $('word').hidden = !g.typed; $('sill').classList.toggle('typing', !!g.typed); $('sill').classList.toggle('own', !!g.free); $('typed').maxLength = g.free ? 400 : 8; $('typed').value = g.typed || ''; if (g.free && kept.words !== undefined && !story) $('typed').value = kept.words; $('pins').hidden = g.tool === 'hold';
  look(); fit(); each(r => { r.clear(); r.quiet(true); r.night(night()); r.points([]); r.dead(false); }); note(''); hours(); tools(); stand();
  steady.clear(); lampRest.clear(); clearTimeout(settling); clearTimeout(glowing); G.story = !!story; if (story) { send('again', { n, text: story, calm: CALM }); } else send('load', { n, kind: G.view.kind, fast: fast || CALM || !!g.free, typed: g.free ? $('typed').value : undefined });
}
// Where each gate stands behind the page, for the flat view. The stone works out the same for itself.
function stand() { const v = G.view, foot = v.H - v.sill; layout(cpu, v.W / foot).then(a => { G.at = a; flat.layout(c => ({ x: a[c * 6] * v.W - v.ox, y: a[c * 6 + 1] * foot - v.oy })); paint(); wake(); }).catch(() => {}); }
function lampButtons() {
  const { lamps, door } = G.page, box = $('lamps'); box.textContent = '';
  lamps.forEach((l, j) => { const b = document.createElement('button'), r = Math.max(l.r + 1.6, 12 / G.view.dot); b.type = 'button'; b.dataset.j = j; b.tabIndex = j ? -1 : 0; put(b, l.x - r, l.y - r, 2 * r, 2 * r); box.append(b); });
  $('door').hidden = !door; if (door) put($('door'), door.x, door.y, door.w, door.h);
}

// The gates that can be pinned now, and those that are, for people who use keys or a screen reader.
const pointList = () => { const s = G.s, p = G.page; if (!s || !p || s.mode === 'open') return []; const pins = s.pins.filter(q => !p.cells.includes(q.cell)).map(q => ({ ...q, pinned: true })); return [...pins, ...G.under.filter(u => !pins.some(q => q.cell === u.cell))]; };
const pointKey = () => pointList().map(q => q.cell + (q.pinned ? 'p' : '')).join();
function pointButtons() {
  const box = $('points'), at = box.contains(document.activeElement) ? document.activeElement.dataset.c : null, list = pointList(), r = 12 / G.view.dot; box.textContent = ''; box.hidden = !list.length; G.points = pointKey();
  list.forEach((q, i) => { const b = document.createElement('button'), p = (stone || flat).place(q.cell); b.type = 'button'; b.dataset.c = q.cell; if (q.value !== undefined && !q.pinned) b.dataset.v = q.value; b.tabIndex = i ? -1 : 0; b.setAttribute('aria-label', `gate ${q.cell}${q.pinned ? ', pinned' : `, ${i + 1} of ${list.length}`}`); put(b, p.x - r, p.y - r, 2 * r, 2 * r); box.append(b); });
  if (at !== null) (box.querySelector(`[data-c="${at}"]`) || box.firstChild || $('lamps').firstChild)?.focus();
}

// ---- What the ledge says. Always from outside the machine, always short.
function note(t, soft = '') { const k = t + soft; if (k === G.last) return; G.last = k; const p = $('note'); p.textContent = ''; if (soft) { const b = document.createElement('b'); b.textContent = soft + ' '; p.append(b); } p.append(t); }
const upper = s => s[0].toUpperCase() + s.slice(1), dot = s => /[.?!]$/.test(s) ? s : s + '.';
function speak() {
  const s = G.s, g = gate(); if (!s || G.why) return;
  if (G.keep && G.keep.split(' ').includes(s.mode)) return; G.keep = null;
  if (s.mode === 'draw') return note(G.n || kept.passed.lamp ? '' : 'A machine of 2,637 gates is writing this page. Its clock is slowed so you can watch.');
  if (s.mode === 'again') return note(s.quiet ? 'Somebody broke this one, and sent it to you. Watch.' : 'This is what they did, to the tick. Only the clock is slower.');
  if (s.mode === 'still') { if (G.stepped || (G.told && s.pins.length)) return note(dot(upper(s.say)), 'His next step:'); G.told = true; return note(g.tell); }
  if (s.mode === 'held') return note('Wrong for as long as you touch it. Let go and it mends.');
  if (s.mode === 'after') return note(s.quiet ? '' : 'Mended. The machine draws the page again.');
  if (s.mode === 'lost') return note('That hurt him more than the lamp. Going back to the moment before you touched it.');
  if (s.mode === 'pinned') return note(s.quiet ? '' : 'The pin is in, and the machine runs on with it.');
  if (s.mode === 'wander') return note('He no longer finds his way back to the top of the page. Pull the pin, or turn back time.');
  if (s.mode === 'dead') return note('He is stuck. Even forty rounds from now, nothing on the page will have changed. Turn back time.');
  if (s.mode === 'ajar') return note('He has drawn the bolt back, but with this pin in he cannot draw the open gate. Pull it out.');
  if (s.mode === 'open') return note(kept.passed[g.id] === 'shown' ? 'Open. That one was done for you. Touch the gate to go in.' : 'Open. Touch the gate to go in.');
}
function hours() {
  const box = $('hours'); if (!box.children.length) PAGES.forEach((g, n) => { const b = document.createElement('button'); b.type = 'button'; b.onclick = () => go(n); box.append(b); });
  [...box.children].forEach((b, n) => { const g = PAGES[n], p = kept.passed[g.id]; b.className = p ? 'done' : g.free ? 'own' : ''; b.title = g.free ? g.title : ''; b.setAttribute('aria-label', g.free ? 'Your own words' : `Gate ${n + 1}, ${g.title}${p === 'shown' ? ', opened for you' : p ? ', opened' : ''}`); if (n === G.n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
}
function tools() {
  const s = G.s, still = s?.mode === 'still', p = $('pins'), used = s?.pins.length || 0; if (p.children.length !== 3) p.innerHTML = '<i></i><i></i><i></i>'; [...p.children].forEach((e, i) => { e.className = i < used ? 'out' : ''; }); p.setAttribute('aria-label', `${3 - used} of 3 pins left`);
  if (G.why?.steps) { $('back').disabled = G.why.i <= 0; $('on').disabled = G.why.i >= G.why.steps.length - 1; } else { $('back').disabled = !still || s.index <= 0; $('on').disabled = !still || s.index >= s.count - 1; }
  const wrong = s && s.dots.some((d, i) => d !== s.ref[i]), bad = s && (s.mode === 'open' || (['still', 'ajar', 'wander', 'dead'].includes(s.mode) && used)); $('share').hidden = !bad; $('why').hidden = !bad || (s.mode !== 'open' && !wrong); $('why').textContent = G.why ? 'enough' : 'why?'; $('help').hidden = s?.mode === 'open' || (!!bad && innerWidth < 760);
  $('mend').disabled = !s || (!used && !['held', 'after', 'wander', 'dead', 'lost', 'open'].includes(s.mode)) || s.mode === 'draw';
  const h = gate().hints.length; $('help').textContent = !G.hint || G.hint > h || (G.hint === h && !gate().solve.length) ? 'help me' : G.hint === h ? 'show me' : 'more help';
}

// ---- What the machine says
worker.onerror = e => note(`The machine could not start: ${e.message}`);
worker.onmessage = ({ data: m }) => {
  if (m.type === 'ready') { const { n, story } = here(); go(n >= 0 ? n : Math.max(0, GATES.findIndex(g => !kept.passed[g.id])), { story }); return; }
  if (m.type === 'nolink') { const { n } = here(); go(Math.max(0, n)); note('That link is not complete, so here is the page as it was before.'); G.keep = 'draw still'; return; }
  if (m.type === 'hum') { sound.hum(m.wave, true); return; }
  if (m.type === 'link') { if (m.text) share(m.text); else { note('Too much has happened here to fit in a link. Turn back, break it again, and share that.'); G.keep = G.s?.mode; } return; }
  if (m.type === 'error') { console.error(m.what); return; }
  if (m.type === 'page') { if (m.n !== G.n) return; G.id = m.id; if (G.story && m.kind !== G.view.kind) { look(m.kind); fit(); stand(); } if ($('typed').value !== m.typed && document.activeElement !== $('typed')) $('typed').value = m.typed; G.page = m.page; lampButtons(); return; }
  if (m.type === 'gone') { if (G.n === GATES.length - 1) { finish(); later = setTimeout(() => enter(LAST), 4200); } else enter(G.n + 1); return; }
  if (m.type === 'under') { G.under = m.list; G.chosen = m.j; note(`${m.list.length} gates decide this lamp right now. Pin one of the shining ones, and it comes out the other way round.`); G.keep = 'still'; pointButtons(); paint(); return; }
  if (m.type === 'answer') { answer(m.answer); return; }
  if (m.type === 'tried') { G.under = m.list; note(m.left ? 'Trying them all, one after another. The ones that stop him go out.' : `${m.all} gates decide this lamp. A pin in ${m.all - m.alive} of them stops him. He lives through these ${m.alive}.`); if (!m.left) pointButtons(); G.keep = 'still'; paint(); wake(); return; }
  if (m.type === 'shown') { G.showing = true; const l = m.j >= 0 ? G.page.lamps[m.j] : (stone || flat).place(m.cell); each(r => r.light(l.x, l.y)); return; }
  if (m.type === 'state' && m.id === G.id) requestAnimationFrame(() => carve());      // as soon as the first ink is on the page
  if (m.type !== 'state' || !G.page || (m.id !== G.id && !m.mended)) return;
  if (G.story && $('typed').value !== m.typed && document.activeElement !== $('typed')) $('typed').value = m.typed;
  G.id = m.id; const was = G.s?.mode, hush = G.s?.quiet; G.s = m; if (m.mended && !G.story && G.view.kind !== kindNow()) return go(G.n, { fast: true }); glow(lampRest.take(m.lamps, NONE.subarray(0, m.lamps.length), performance.now())); show(steady.take(m.dots, m.ref, performance.now())); if (m.marks !== undefined) G.marks = m.marks;
  if (m.full) { note('All three pins are in. Touch a pinned one to pull it out.'); G.keep = m.mode; }
  each(r => { r.quiet(m.quiet || m.mode === 'draw'); if (was !== m.mode && ['after', 'still'].includes(m.mode) && !m.pins.length) r.mend(); if (m.mended) r.mend(); r.gates(m.gates); r.page(m.dots, m.ref); r.dead(m.mode === 'dead'); });
  if (was !== m.mode) G.why = null; if (was !== m.mode || m.mode === 'still') { if (m.mode !== 'still' || m.pins.length) { if (was !== m.mode) G.chosen = null, G.under = []; }
    if (m.mode === 'open' && was !== 'open' && !G.story) { if (!kept.passed[gate().id]) kept.passed[gate().id] = G.showing ? 'shown' : 'own'; store.write(kept); hours(); } if (m.mode === 'open') G.showing = false;
    words(); speak(); tools(); } else if (m.mode === 'again' && hush !== m.quiet) speak();
  if (G.points !== pointKey()) pointButtons();
  paint(); wake();
};
// The lamps rest as long as the dots do.
const lampRest = createSteady(), NONE = new Uint8Array(256); let glowing = 0;
function glow(o) { clearTimeout(glowing); if (!o || !G.s) return; G.s.lit = o.dots; if (o.wait < Infinity) glowing = setTimeout(() => { glow(lampRest.next(performance.now())); paint(); }, Math.ceil(o.wait) + 1); }
// What may be shown of the page right now. Dots that flicker follow a little later.
function show(o) {
  clearTimeout(settling); if (!o || !G.s) return; const { dots, ref, wait } = o; if (sound.on) { let bad = 0; for (let i = 0; i < dots.length; i++) bad += dots[i] ^ ref[i]; if (bad > (G.bad || 0)) sound.crack((bad - G.bad) / dots.length); G.bad = bad; } G.s.dots = dots; G.s.ref = ref;
  if (wait < Infinity) settling = setTimeout(() => { show(steady.next(performance.now())); each(r => r.page(G.s.dots, G.s.ref)); wake(); }, Math.ceil(wait) + 1);
}
// The same words for people who listen. They come from the site, not from the machine, so no break can take them away.
function words() {
  const g = gate(), s = G.s, w = $('typed').value || g.typed || '', plain = t => t.replace(/\{(.)\}/g, '$1 (a sign that is not on any key)').replaceAll('@', w).replace('#', s.number ?? '');
  $('h-title').textContent = g.title; $('h-text').textContent = plain(s.mode === 'open' ? g.after : g.body); const st = s.mode === 'open' ? 'The gate is open.' : 'The gate is shut.'; if ($('h-gate').textContent !== st) $('h-gate').textContent = st;
  $('door').setAttribute('aria-label', s.mode === 'open' ? 'Go in through the open gate' : 'Knock on the gate');
  [...$('lamps').children].forEach((b, j) => { const l = G.page.lamps[j]; b.setAttribute('aria-label', `${g.lamps[l.row].label}, lamp ${l.bit - (g.lamps[l.row].from || 0) + 1} from the right, ${s.lamps[j] ? 'lit' : 'dark'}${pinned(j) ? ', pinned' : ''}`); });
}
const pinned = j => G.s?.pins.some(p => p.cell === G.page.cells[j]);
function paint() {
  const s = G.s, p = G.page; if (!s || !p) return; const can = ['still', 'held'].includes(s.mode) || (gate().tool === 'pin' && ['pinned', 'wander', 'dead', 'ajar'].includes(s.mode)), open = s.mode === 'open';
  const lamps = open ? [] : p.lamps.map((l, j) => ({ x: l.x, y: l.y, r: l.r, lit: s.lit[j], state: G.held === j ? 'held' : pinned(j) ? 'pinned' : can ? 'free' : 'off', hot: G.hot === j || G.chosen === j ? 1 : 0, wrong: s.gates[p.cells[j]] >> 1 & 1 || s.pins.some(q => q.cell === p.cells[j]) ? 1 : 0 }));
  const points = G.why?.steps ? G.why.steps[G.why.i].cells.map(cell => ({ cell, hot: 1, state: 'free' })) : open ? [] : [...G.under.filter(u => !s.pins.some(q => q.cell === u.cell)).map(u => ({ cell: u.cell, hot: G.hot === `g${u.cell}` ? 1 : 0, state: 'free' })), ...s.pins.filter(q => !p.cells.includes(q.cell)).map(q => ({ cell: q.cell, hot: 0, state: 'pinned' })), ...(gate().free && String(G.hot)[0] === 'g' && !s.pins.some(q => `g${q.cell}` === G.hot) ? [{ cell: +G.hot.slice(1), hot: 1, state: 'free' }] : [])];
  each(r => { r.lamps(lamps); r.points(points); }); wake(); $('hands').style.cursor = G.hot !== null ? 'pointer' : '';
}

// ---- Why. An answer is a handful of steps; the arrows walk through them, and the gates that carried the mistake shine at each one.
function answer(a) {
  if (!G.why) return; if (!a) { G.why = { ask: true }; note('The site has no sure answer about that one. Try another wrong dot.'); return tools(); }
  G.why = { i: 0, steps: [{ say: a.title, cells: [] }, ...a.steps, ...a.tests.map(say => ({ say, cells: [] }))] }; tell();
}
function tell() { const w = G.why, s = w.steps[w.i]; note(s.say, w.i ? `${w.i} of ${w.steps.length - 1}.` : 'Why?'); tools(); paint(); }
function enough() { if (!G.why) return; G.why = null; G.last = ''; speak(); tools(); paint(); }
$('why').onclick = e => { if (G.why) return enough(); const s = G.s; if (!e.detail && s.mode !== 'open') { // from the keyboard: the site picks the first wrong dot
    const i = s.dots.findIndex((d, i) => d !== s.ref[i]); G.why = {}; note('The first wrong dot, then. Living through it again, with every gate watched.'); send('why', { x: i % G.view.w, y: i / G.view.w | 0 }); } else if (s.mode === 'open') { G.why = {}; note('Living through it again, with every gate watched.'); send('why'); } else { G.why = { ask: true }; note('Touch a dot that is wrong: a black one, or a place where one is missing.'); } tools(); };

// ---- Fingers. Whatever is nearest and close enough is meant.
function under(x, y) {
  const p = toPage(x, y), s = G.s, page = G.page; if (!s || !page) return null; const reach = 22 / G.view.dot, near = (list, lim) => { let best = null, d = lim; for (const q of list) { const e = Math.hypot(q.x - p.x, q.y - p.y); if (e < d) { d = e; best = q; } } return best; };
  if (s.mode !== 'open') {
    const R = stone || flat, pts = [...G.under, ...s.pins.filter(q => !page.cells.includes(q.cell))].map(u => ({ ...u, ...R.place(u.cell) })), l = near(page.lamps.map((l, j) => ({ ...l, j })), Math.max(5, reach * .8)); if (l) return { what: 'lamp', j: l.j, key: l.j };
    const c = near(pts, Math.max(4, reach)); if (c) return { what: 'gate', cell: c.cell, value: c.value, key: `g${c.cell}` };
  }
  const d = page.door; if (d && p.x >= d.x && p.x < d.x + d.w && p.y >= d.y && p.y < d.y + d.h) return { what: 'door', key: 'door', x: p.x | 0, y: p.y | 0 };
  if (G.marks && s.mode === 'still') { let best = -1; G.marks.forEach((m, i) => { if (p.y >= m.y && p.y < m.y + 16 && p.x >= m.x - 1) best = i; }); if (best >= 0 && p.x < G.marks[best].x + 14) return { what: 'letter', i: best, key: `l${best}` }; }
  if (gate().free && ['still', 'pinned', 'wander', 'dead', 'ajar'].includes(s.mode)) { const c = nearest(p.x, p.y); if (c >= 0) return { what: 'gate', cell: c, key: `g${c}` }; }
  return null;
}
function nearest(x, y, far = 5) { const a = G.at, v = G.view, foot = v.H - v.sill; if (!a) return -1; let best = -1, d = far; for (let c = 0; c < cpu.G; c++) { const e = Math.hypot(a[c * 6] * v.W - v.ox - x, a[c * 6 + 1] * foot - v.oy - y); if (e < d) { d = e; best = c; } } return best; }
function seekLamp(e) { const p = toPage(e.clientX, e.clientY); each(r => r.light(p.x, p.y)); wake(); }
const hands = $('hands');
function touch(t, at = null) {
  const s = G.s, g = gate(); if (!s || G.away) return;
  if (G.why?.ask) { const x = Math.floor(at.x), y = Math.floor(at.y), v = G.view; let best = null, d = 9; for (let b = y - 8; b <= y + 8; b++) for (let a = x - 8; a <= x + 8; a++) if (a >= 0 && b >= 0 && a < v.w && b < v.h && s.dots[b * v.w + a] !== s.ref[b * v.w + a]) { const e = Math.hypot(a - x, b - y); if (e < d) { d = e; best = [a, b]; } }
    if (!best) { note('That part of the page is as it should be. Touch a dot that is wrong.'); return; } G.why = {}; note('Living through it again, with every gate watched.'); send('why', { x: best[0], y: best[1] }); return; }
  if (!t) return; if (G.why) enough();
  if (t.what === 'door') { sound.knock(); if (['still', 'open'].includes(s.mode)) send('press', { x: t.x, y: t.y }); return; }
  if (t.what === 'letter') { G.stepped = true; G.under = []; send('step', { to: t.i }); return; }
  if (t.what === 'gate') { mark(); hit((stone || flat).place(t.cell)); send('pin', { cell: t.cell, value: t.value }); return; }
  if (g.tool === 'under') { send('under', { j: t.j }); return; }
  if (g.tool === 'pin') { mark(); hit(G.page.lamps[t.j]); send('pin', { cell: G.page.cells[t.j] }); return; }
  if (s.mode === 'still' || s.mode === 'held') { mark(); G.held = t.j; hit(G.page.lamps[t.j]); send('hold', { j: t.j }); }
}
let struck = 0; const hit = p => { sound.knock(); const t = performance.now(); if (stone && !CALM && t - struck > 450) { struck = t; stone.strike(p.x, p.y, .8); } };   // the light flares at most twice a second
const letGo = () => { if (G.held < 0) return; G.held = -1; send('release'); paint(); };
hands.addEventListener('pointerdown', e => {
  if (e.button) return; e.preventDefault(); seekLamp(e); document.activeElement?.blur?.(); const t = under(e.clientX, e.clientY); G.finger = e.pointerId; try { hands.setPointerCapture(e.pointerId); } catch { /* gone already */ } touch(t, toPage(e.clientX, e.clientY)); G.hot = t?.key ?? null; paint();
});
hands.addEventListener('pointermove', e => {
  seekLamp(e); const t = under(e.clientX, e.clientY);
  if (G.held >= 0 && e.pointerId === G.finger) { if (t?.what === 'lamp' && t.j !== G.held) touch(t); return; }   // drag along the lamps: each is wrong while the finger is on it
  const k = t?.key ?? null; if (k !== G.hot) { G.hot = k; paint(); }
});
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) hands.addEventListener(n, letGo);
hands.addEventListener('pointerleave', () => { G.hot = null; paint(); }); hands.addEventListener('contextmenu', e => e.preventDefault()); addEventListener('blur', letGo);

const pinPoint = b => touch({ what: 'gate', cell: +b.dataset.c, value: b.dataset.v === undefined ? undefined : +b.dataset.v });
// ---- Keys. Every lamp is a real button; arrows walk along the rows, and a key held down is a finger held down.
const keyLamp = e => e.target.dataset?.j !== undefined ? +e.target.dataset.j : -1;
hands.addEventListener('keydown', e => {
  if (e.target.dataset?.c) {
    const all = [...$('points').children], i = all.indexOf(e.target), d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); const b = all[(i + d + all.length) % all.length]; all[i].tabIndex = -1; b.tabIndex = 0; b.focus(); G.hot = `g${b.dataset.c}`; paint(); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) pinPoint(e.target); } return;
  }
  const j = keyLamp(e); if (j < 0) return; const all = $('lamps').children, L = G.page.lamps, step = { ArrowLeft: -1, ArrowRight: 1 }[e.key], row = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (step || row) { e.preventDefault(); e.stopPropagation(); let to = j + (step || 0); if (row) { const c = L.map((l, i) => [i, l]).filter(([, l]) => row * (l.y - L[j].y) > 1).sort((a, b) => Math.abs(a[1].y - L[j].y) - Math.abs(b[1].y - L[j].y) || Math.abs(a[1].x - L[j].x) - Math.abs(b[1].x - L[j].x))[0]; to = c ? c[0] : j; } const b = all[to]; if (b) { all[j].tabIndex = -1; b.tabIndex = 0; b.focus(); G.hot = to; each(r => r.light(L[to].x, L[to].y)); paint(); } return; }
  if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) touch({ what: 'lamp', j }); }
});
hands.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') letGo(); });
hands.addEventListener('focusout', letGo);
// A click that no finger or key announced comes from a screen reader: a short touch.
hands.addEventListener('click', e => { if (e.detail) return; if (e.target.dataset?.c) return pinPoint(e.target); const j = keyLamp(e); if (j >= 0) { touch({ what: 'lamp', j }); setTimeout(letGo, 60); } else if (e.target.id === 'door') { const d = G.page.door; touch({ what: 'door', x: d.x + (d.w >> 1), y: d.y + (d.h >> 1) }); } });
addEventListener('keydown', e => {
  if (e.target.id === 'typed') { if (e.key === 'Enter' || e.key === 'Escape') e.target.blur(); return; } if (about.open) return; if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') { e.preventDefault(); mend(); } else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
});
const step = d => { if (G.why?.steps) { G.why.i = Math.max(0, Math.min(G.why.steps.length - 1, G.why.i + d)); return tell(); } if (G.s?.mode !== 'still') return; G.stepped = true; G.under = []; G.chosen = null; G.keep = null; send('step', { to: G.s.index + d }); };
for (const [id, d] of [['back', -1], ['on', 1]]) { let t = 0; const stop = () => { clearTimeout(t); t = 0; }, again = () => { step(d); t = setTimeout(again, 90); }; $(id).addEventListener('pointerdown', e => { if (e.button) return; step(d); t = setTimeout(again, 380); }); for (const n of ['pointerup', 'pointerleave', 'pointercancel']) $(id).addEventListener(n, stop); $(id).addEventListener('click', e => { if (!e.detail) step(d); }); }

// ---- Going back. The browser's own Back button mends as well.
const own = () => { if (G.story) { G.story = false; history.replaceState(history.state, '', `#${gate().id}`); } };       // from here on it is the visitor's own doing
function mark() { G.keep = null; own(); if (!history.state?.broken) history.pushState({ broken: true, n: G.n }, ''); }
function mend() { if (G.s?.mode === 'open' && !G.s.pins.length) return go(G.n, { fast: true });      // nothing to pull out: start this gate again
  G.why = null; own(); G.keep = null; G.last = ''; G.showing = false; G.under = []; G.chosen = null; G.held = -1; G.stepped = false; send('mend'); if (history.state?.broken) { G.back = true; history.back(); } }
addEventListener('popstate', () => { if (G.back) { G.back = false; return; } const { n, story } = here(); if (n >= 0 && (n !== G.n || story)) go(n, { story }); else send('mend'); });
addEventListener('hashchange', () => { const { n, story } = here(); if (n >= 0 && (n !== G.n || story)) go(n, { story }); });
$('mend').onclick = mend;
$('help').onclick = () => { const h = gate().hints; if (G.hint >= h.length && !gate().solve.length) G.hint = 0; if (h[G.hint] === '!try') { if (!G.under.length) { note('Touch the last lamp first.'); G.keep = G.s?.mode; return; } G.hint++; send('try'); } else if (G.hint < h.length) { note(h[G.hint++]); G.keep = G.s?.mode; } else { G.showing = true; mark(); note('Watch. The site is doing this one, not you.'); G.keep = 'still'; send('show'); G.hint = 0; } tools(); };
$('typed').addEventListener('input', e => { own(); if (gate().free) { kept.words = e.target.value; store.write(kept); send('type', { word: e.target.value }); return; } const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (v !== e.target.value) e.target.value = v; send('type', { word: v }); });

// ---- Sharing. The link holds what happened to the machine since the page was drawn, and the visitor's words. Nothing else.
$('share').onclick = () => send('share');
async function share(text) {
  const url = `${location.origin}${location.pathname}#${gate().id}/${text}`; history.replaceState(history.state, '', url);
  try { if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ url, title: 'The Book of Gates' }); note('Sent. It replays what you typed and what you broke, tick for tick.'); } else { await navigator.clipboard.writeText(url); note('The link is copied. It replays what you typed and what you broke, tick for tick.'); } }
  catch (e) { if (e.name === 'AbortError') return; note('The link is in the address bar now. Copy it from there.'); }
  G.keep = G.s?.mode;
}

// ---- What this is, for whoever asks. It opens over the ledge and the machine waits behind it.
const about = $('about');
$('what').onclick = () => { const [t, by] = gate().old; $('old').textContent = t; $('old-by').textContent = by; about.showModal(); };
$('close').onclick = () => about.close(); about.addEventListener('click', e => { if (e.target === about) about.close(); });
$('sound').onclick = () => { if (sound.on) sound.stop(); else sound.start(); send('ears', { on: sound.on }); $('sound').textContent = sound.on ? 'turn the sound off' : 'turn the sound on'; $('sound').setAttribute('aria-pressed', sound.on); };

// Going in: through the stone, between the real gates behind the door, and out in front of the next page.
const away = on => { G.away = on; document.body.classList.toggle('away', on); }, home = () => { wake(); Promise.race([stone.through(null), new Promise(r => setTimeout(r, 4000))]).then(() => away(false)); };
async function enter(n) {
  const from = G.n, d = G.page?.door; if (stone && !CALM && d && !document.body.classList.contains('lost')) { away(true); const c = nearest(d.x + d.w / 2, d.y + d.h * .55, 40); wake(); if (c >= 0) await Promise.race([stone.through(c), new Promise(r => setTimeout(r, 4000))]); if (G.n !== from) { home(); return; } }
  go(n); if (G.away) home();
}
function finish() { each(r => r.night?.(-1)); const left = GATES.filter(g => !kept.passed[g.id]).length; note(left ? `It is morning. ${left === 1 ? 'One gate is' : `${left} gates are`} still shut behind you.` : 'It is morning. All twelve gates are behind you.'); G.keep = 'gone after'; }

// ---- Drawing. Sleeps when nothing moves.
// When only the lamp is drifting, thirty frames a second are enough, and after a while with nobody there it stops to save the battery.
let ticking = false, seen = performance.now(); function wake() { seen = performance.now(); if (!ticking) { ticking = true; requestAnimationFrame(draw); } }
function draw(ms) {
  ticking = false; if (!stone || document.body.classList.contains('lost')) { if (flat.frame(ms)) wake(); return; }
  const busy = stone.frame(ms); if (busy) { ticking = true; requestAnimationFrame(draw); } else if (!CALM && ms - seen < 45000 && !document.hidden) { ticking = true; setTimeout(() => requestAnimationFrame(draw), 22); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
// While something is broken, open or being replayed, the page keeps its shape; it takes the new one at the next gate or when time is turned back.
function refit() {
  if (!G.view || document.activeElement === $('typed') || (innerWidth === G.view.cssW && innerHeight === G.view.cssH && $('sill').offsetHeight === G.sill)) return;
  const s = G.s, k = G.view.kind, busy = G.story || G.away || (s && (s.pins.length || !['still', 'draw'].includes(s.mode))); look(busy ? k : undefined); if (k !== G.view.kind) return go(G.n, { fast: true });
  fit(); stand(); if (G.page) { lampButtons(); pointButtons(); } if (s) { each(r => { r.quiet(true); r.page(s.dots, s.ref); r.quiet(s.quiet || s.mode === 'draw'); }); paint(); } wake();
}
let sizing = 0; addEventListener('resize', () => { clearTimeout(sizing); sizing = setTimeout(refit, 150); }); $('typed').addEventListener('blur', () => setTimeout(refit, 60));

fetch(new URL('../../firmware/gates.asm', import.meta.url)).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(source => send('start', { source })).catch(e => note(`The machine's program did not arrive (${e.message}). Reload to try again.`));
window.gates = { G, cpu, send, get stone() { return stone; } };
