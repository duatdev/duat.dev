// Lays the whole netlist out like a processor datapath: one band per function, one column per bit
// (bit 15 on the left, as a binary number is written), control logic in its own strip on the right.
// Every bit of a band uses the same arrangement wherever its gates are the same, so the columns repeat.
// Coordinates have y down, h = 1000 and w = 1000 * aspect. Cells are given by their centre.

export const LABELS = {
  pc: 'instruction counter', ir: 'instruction', regs: 'registers', read: 'register reader', operand: 'input selector',
  adder: 'adder', logic: 'logic', shift: 'shifter', result: 'result selector', address: 'address',
  decode: 'control', branch: 'branch decider',
};
const BANDS = ['pc', 'ir', 'regs', 'read', 'operand', 'adder', 'logic', 'shift', 'result', 'address'];
const HOLDS = { pc: 1, ir: 1, regs: 7 };          // bands with flip-flops, and how many per bit
const MARK = 0.68, FF = 2, BIT_GAP = 0.95, BAND_GAP = 1.15, SPINE = 2.9;

// gutter: room for band names on the left, side: least width of the control strip, both as parts of the width.
// head: room above the first band, caption: room for the strip's two names, as parts of the height.
export function place(cpu, aspect, { gutter = aspect > 1.6 ? 0.08 : 0.125, side = gutter * 0.6, head = 0, caption = [0.04, 0.025] } = {}) {
  aspect = Math.min(4, Math.max(0.5, aspect));
  const S = study(cpu), H = 1000, W = H * aspect, headH = H * head, capB = H * caption[0], capD = H * caption[1], left = W * gutter, sideW = W * side;

  // Pick how many gates sit side by side in one bit of a band, and in the control strip.
  let best = null;
  for (let k = 2; k <= 12; k++) {
    const { rows, edge, sum } = S.shape(k), tall = sum + BANDS.length * BAND_GAP + 1.6;
    for (let ks = 2; ks <= 24; ks++) {
      const fixed = 16 * (k + BIT_GAP) + edge + 0.15 + SPINE + 0.5, px = Math.min((W - left) / (fixed + ks * 1.12), (W - left - sideW) / fixed), py = (H - headH) / tall;
      const need = Math.ceil(S.strip.branch.length / ks) + Math.ceil(S.strip.decode.length / ks), room = tall - (capB + capD) / py - 0.8;
      if (need * 0.98 > room) continue;
      const score = Math.min(px, py) + 0.12 * Math.max(px, py) - 0.25 * Math.abs((W - left - fixed * px) / ks / px - 1.2) - 0.6 * Math.abs(room / need - 1.3);
      if (!best || score > best.score) best = { k, ks, rows, edge, px, py, score };
    }
  }
  const { k, ks, rows, edge, px, py } = best, cw = px * MARK, ch = Math.min(py * MARK, px * MARK * 1.25), mw = Math.min(cw, ch * 1.2);
  const n = cpu.cells.length, cells = new Array(n), slotW = (k + BIT_GAP) * px;
  const colX = (bit, c) => left + (15 - bit) * slotW + (BIT_GAP + c + 0.5) * px;
  const edgeX = c => left + 16 * slotW + (BIT_GAP * 0.35 + 0.5 + c) * px;
  const spine0 = edgeX(edge - 1) + 0.45 * px, spine1 = spine0 + SPINE * px - 0.2 * px, sx = (W - spine1 - 0.5 * px) / ks, stripX = c => spine1 + (c + 0.55) * sx;

  // Rows from the top down. Each row has a channel of wires above it.
  const lines = [], bands = [], first = {};
  let y = headH + 0.5 * py;
  BANDS.forEach((b, i) => {
    const top = y; first[b] = lines.length; y += BAND_GAP * 0.55 * py;
    for (const r of rows[i]) {
      const h = r > 1 ? Math.min((r - 0.36) * py, 1.9 * px * (k < 3 ? 0.95 : 1)) : ch;
      lines.push({ cy: y + r * py - (r > 1 ? h : py * MARK) / 2, h, ff: r > 1 });
      y += r * py;
    }
    y += BAND_GAP * 0.45 * py;
    bands.push({ block: b, label: LABELS[b], x: left, y: top, w: edgeX(edge - 1) + 0.5 * px - left, h: y - top });
  });
  const bottom = y;

  // Slots
  for (const b of BANDS) {
    const t = template(cpu, S, b, k), r0 = first[b];
    for (const [id, [c, r]] of t.at) {
      const cell = cpu.cells[id], L = lines[r0 + r], ff = cell.type === 'ff', x = colX(cell.bit, c);
      cells[id] = ff ? { x, y: L.cy, w: L.h, h: L.h, line: r0 + r } : { x, y: L.ff ? L.cy + (t.lift?.(c) ?? 0) * L.h : L.cy, w: mw, h: ch, line: r0 + r };
    }
    // Gates that drive a whole band sit at its right edge, level with what they drive.
    const free = []; for (let c = 0; c < edge; c++) for (let r = 0; r < rows[BANDS.indexOf(b)].length; r++) free.push([r0 + r, c]);
    const want = (S.edge[b] || []).map(id => { const q = S.readers[cpu.cells[id].o].filter(q => cells[q]); return [id, q.length ? q.reduce((s, q) => s + cells[q].line, 0) / q.length : r0]; }).sort((p, q) => p[1] - q[1]);
    for (const [id, r] of want) {
      let bi = 0, bc = Infinity; free.forEach(([l, c], j) => { const d = Math.abs(l - r) + c * 1.6; if (d < bc) { bc = d; bi = j; } });
      const [l, c] = free.splice(bi, 1)[0]; cells[id] = { x: edgeX(c), y: lines[l].cy, w: mw, h: ch, line: l };
    }
  }

  // Control strip: its own rows, because it has no bits to line up with.
  const top = headH + 0.5 * py, bRows = Math.ceil(S.strip.branch.length / ks), dRows = Math.ceil(S.strip.decode.length / ks), space = bottom - top - capB - capD;
  const sp = Math.min(1.7 * py, space / (bRows + dRows + 0.8)), slack = space - sp * (bRows + dRows), split = top + capB + bRows * sp + slack * 0.4;
  const strip = [], stripBands = [];
  for (const [block, count, from, cap, h] of [['branch', bRows, top, capB, split - top], ['decode', dRows, split, capD, bottom - split]]) {
    const r0 = strip.length;
    for (let r = 0; r < count; r++) strip.push({ cy: from + cap + (r + 0.5) * sp, h: ch, zone: block });
    stripBands.push({ block, label: LABELS[block], x: spine1, y: from, w: W - spine1, h });
    settleStrip(cpu, S, block, cells, strip, r0, count, ks, stripX, mw, ch, Math.min(sx, sp) * 0.86);
  }
  bands.push(...stripBands);

  const g = { W, H, top, k, ks, px, py, sx, left, slotW, colX, spine0, spine1, stripX, lines, strip, bottom, mw, ch, edge, edgeX };
  const pads = padsOf(cpu, g), wires = route(cpu, S, cells, pads, g);
  return {
    w: W, h: H, cells, bands, wires, pads, gutter: left, pitch: Math.min(px, py),
    columns: Array.from({ length: 16 }, (_, b) => ({ bit: b, x: left + (15 - b) * slotW + BIT_GAP * 0.5 * px, w: slotW })),
    spine: [spine0, spine1], bottom, top,
    registers: Array.from({ length: 7 }, (_, i) => ({ k: i + 1, y: cells[cpu.G + 33 + i * 16].y })),
  };
}

// ---- What the netlist looks like, worked out once ----

const mix = (a, b) => { let h = Math.imul(a ^ 0x5bd1e995, 0x2c1b3c6d) + Math.imul(b ^ a >>> 15, 0x297a2d39) | 0; h ^= h >>> 13; h = Math.imul(h, 0x165667b1); return h ^ h >>> 16; };
const studied = new WeakMap();
function study(cpu) {
  if (studied.has(cpu)) return studied.get(cpu);
  const C = cpu.cells, readers = Array.from({ length: cpu.nets }, () => []);
  for (const c of C) { readers[c.a].push(c.id); if (c.b >= 0 && c.b !== c.a) readers[c.b].push(c.id); }
  const strip = { decode: [], branch: [] }, edge = {}, slots = {}, where = new Int8Array(C.length); // 0 slot, 1 edge, 2 strip
  for (const c of C) {
    if (strip[c.block]) { strip[c.block].push(c.id); where[c.id] = 2; continue; }
    const bits = new Set(readers[c.o].map(i => C[i].bit));
    if (c.type === 'nand' && (bits.size >= 5)) { (edge[c.block] ??= []).push(c.id); where[c.id] = 1; continue; }
    ((slots[c.block] ??= Array.from({ length: 16 }, () => []))[c.bit]).push(c.id);
  }
  // Name each gate by its surroundings, a little wider each round. Gates in different bits that play the same part get the same name.
  const names = new Map(), intern = s => { let i = names.get(s); if (i === undefined) names.set(s, i = names.size); return i; };
  const inSlot = (p, c) => p >= 0 && where[p] === 0 && C[p].block === c.block && C[p].bit === c.bit;
  const pair = C.map(c => c.b >= 0 && c.b !== c.a ? [c.a, c.b] : [c.a]), inputs = c => pair[c.id];
  const round = [new Int32Array(C.length)];
  for (const c of C) {
    if (where[c.id]) continue;
    const from = inputs(c).map(net => {
      const d = cpu.driver[net], p = C[d];
      if (d < 0) return 'm'; if (inSlot(d, c)) return 's'; if (where[d]) return 'n' + net; if (p.block === 'ir') return 'i';
      return p.block + (p.type === 'ff' ? p.name.split('.')[0] : '') + (p.bit - c.bit);
    }).sort();
    const to = readers[c.o].filter(q => !inSlot(q, c)).map(q => C[q].block).sort().join().slice(0, 40);
    round[0][c.id] = intern(`${c.type}${c.type === 'ff' ? c.name.split('.')[0] : ''}|${c.a === c.b}|${from}|${to}`);
  }
  for (let r = 1; r < 5; r++) {
    const was = round[r - 1], now = new Int32Array(C.length); round.push(now);
    for (const c of C) {
      if (where[c.id]) continue;
      let i = 0, o = 0;                             // sums, so the order of the neighbours does not matter
      for (const net of inputs(c)) { const d = cpu.driver[net]; if (inSlot(d, c)) i += mix(was[d], 1); }
      for (const q of readers[c.o]) if (inSlot(q, c)) o += mix(was[q], 2);
      now[c.id] = mix(was[c.id], mix(i | 0, o | 0));
    }
  }
  const s = { readers, strip, edge, slots, where, round, inputs, templates: new Map() };
  s.gates = Object.fromEntries(BANDS.map(b => [b, Math.max(...slots[b].map(q => q.length)) - (HOLDS[b] || 0)]));
  const shapes = [];
  s.shape = k => {
    if (shapes[k]) return shapes[k];
    const rows = BANDS.map(b => rowsOf(b, k, s)), across = Math.max(...BANDS.map((b, i) => Math.ceil((edge[b] || []).length / rows[i].length)));
    return shapes[k] = { rows, edge: across, sum: rows.flat().reduce((t, r) => t + r, 0) };
  };
  studied.set(cpu, s);
  return s;
}

// Heights of a band's rows, in pitches. Flip-flops get taller rows of their own.
function rowsOf(b, k, S) {
  if (b === 'pc') return [...Array(Math.ceil(S.gates[b] / k)).fill(1), FF];
  if (HOLDS[b]) return Array.from({ length: HOLDS[b] }, () => k >= 5 ? [FF + 0.1] : k > 2 ? [1, FF] : [1, 1, FF]).flat();
  return Array(Math.ceil(S.gates[b] / k)).fill(1);
}

// Where each gate of a band goes inside its bit: Map(cell -> [column, row]).
function template(cpu, S, b, k) {
  const key = b + k; if (S.templates.has(key)) return S.templates.get(key);
  const C = cpu.cells, at = new Map(), out = { at };
  if (b === 'regs' || b === 'ir') {                 // two gates choose between the old bit and the new one, a third joins them, the flip-flop keeps it
    for (const ids of S.slots[b]) for (const f of ids.filter(i => C[i].type === 'ff')) {
      const join = cpu.driver[C[f].a], [p, q] = [C[join].a, C[join].b].map(n => cpu.driver[n]), hold = C[p].a === C[f].o || C[p].b === C[f].o ? p : q, take = hold === p ? q : p;
      const row = b === 'ir' ? 0 : +C[f].name[1] - 1, mid = (k - 1) / 2;
      if (k >= 5) { const o = (k - 5) / 2; at.set(f, [o + 3.6, row]); at.set(hold, [o, row]); at.set(take, [o + 1, row]); at.set(join, [o + 2, row]); }
      else if (k > 2) { at.set(hold, [mid - 1, row * 2]); at.set(join, [mid, row * 2]); at.set(take, [mid + 1, row * 2]); at.set(f, [mid, row * 2 + 1]); }
      else { at.set(hold, [0, row * 3]); at.set(take, [1, row * 3]); at.set(join, [0.5, row * 3 + 1]); at.set(f, [0.5, row * 3 + 2]); }
    }
    S.templates.set(key, out); return out;
  }
  const rows = Math.ceil(S.gates[b] / k), spots = rows * k, slots = S.slots[b].map(s => s.filter(i => C[i].type !== 'ff'));
  // The bit most like the others is arranged first and the rest copy it.
  let ref = 0, most = -1;
  for (let i = 0; i < 16; i++) { const have = new Set(slots[i].map(id => S.round[4][id])); let m = 0; for (const s of slots) for (const id of s) if (have.has(S.round[4][id])) m++; m += slots[i].length * 0.5; if (m > most) { most = m; ref = i; } }
  const spot = arrange(cpu, S, b, slots[ref], rows, k);
  slots.forEach((ids, bit) => {
    const taken = new Set(), left = new Set(ids), put = (id, s) => { at.set(id, [s % k, s / k | 0]); taken.add(s); left.delete(id); };
    if (bit === ref) { for (const id of ids) put(id, spot.get(id)); return; }
    for (let r = 4; r >= 0; r--) for (const id of [...left]) {
      const twin = slots[ref].find(q => S.round[r][q] === S.round[r][id] && !taken.has(spot.get(q)));
      if (twin !== undefined) put(id, spot.get(twin));
    }
    for (const id of [...left]) {                   // no twin: take the free spot closest to what it is wired to
      let bs = -1, bc = Infinity;
      for (let s = 0; s < spots; s++) if (!taken.has(s)) {
        let c = 0; const near = q => { const p = at.get(q); if (p && C[q].bit === bit) c += Math.abs(p[0] - s % k) + Math.abs(p[1] - (s / k | 0)); };
        for (const net of S.inputs(C[id])) if (cpu.driver[net] >= 0) near(cpu.driver[net]);
        S.readers[C[id].o].forEach(near);
        if (c < bc) { bc = c; bs = s; }
      }
      put(id, bs);
    }
  });
  if (b === 'pc') for (const ids of S.slots.pc) for (const id of ids) if (C[id].type === 'ff') at.set(id, [(k - 1) / 2, rows]);
  S.templates.set(key, out);
  return out;
}

function random(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Swap gates about inside one bit, cooling down, until the wires are short and run downwards.
function arrange(cpu, S, b, ids, rows, k) {
  const C = cpu.cells, idx = new Map(ids.map((id, i) => [id, i])), N = ids.length, spots = rows * k, links = [], of = ids.map(() => []), up = new Float32Array(N), down = new Float32Array(N);
  const link = (p, q, dx) => { const l = [p, q, dx]; links.push(l); of[p].push(l); if (q !== p) of[q].push(l); };
  ids.forEach((id, i) => {
    for (const net of S.inputs(C[id])) {
      const d = cpu.driver[net], j = idx.get(d);
      if (j !== undefined) { link(j, i, 0); continue; }
      const twin = d >= 0 && !S.where[d] && C[d].block === b && Math.abs(C[d].bit - C[id].bit) === 1 ? ids.findIndex(q => S.round[1][q] === S.round[1][d]) : -1;
      if (twin >= 0) link(twin, i, (C[d].bit - C[id].bit) * (k + BIT_GAP)); else up[i] += 0.3;   // the carry comes from the next column
    }
    for (const q of S.readers[C[id].o]) if (!idx.has(q) && C[q].block !== b) { down[i] += 0.35; break; }
  });
  const at = new Int32Array(spots).fill(-1), pos = new Int32Array(N);
  const depth = ids.map(() => 0); for (let r = 0; r < 12; r++) for (const [p, q, dx] of links) if (!dx && p < q) depth[q] = Math.max(depth[q], depth[p] + 1);
  [...ids.keys()].sort((p, q) => depth[p] - depth[q] || p - q).forEach((i, s) => { at[s] = i; pos[i] = s; });
  const cost = i => {
    const x = pos[i] % k, y = pos[i] / k | 0; let c = up[i] * y + down[i] * (rows - 1 - y);
    for (const [p, q, dx] of of[i]) { const a = pos[p], z = pos[q], dy = (z / k | 0) - (a / k | 0); c += Math.abs(z % k - a % k + dx) + (dy > 0 ? (dy - 1) * 1.1 : 2.2 - dy * 1.3); }
    return c;
  };
  const rnd = random(7 + rows * 31 + k), M = 120 * N;
  for (let m = 0; m < M; m++) {
    const T = 3 * (1 - m / M) ** 2 + 0.02, s = rnd() * spots | 0, t = rnd() * spots | 0, i = at[s], j = at[t];
    if (s === t || i < 0 && j < 0) continue;
    const c0 = (i >= 0 ? cost(i) : 0) + (j >= 0 ? cost(j) : 0);
    at[s] = j; at[t] = i; if (i >= 0) pos[i] = t; if (j >= 0) pos[j] = s;
    const c1 = (i >= 0 ? cost(i) : 0) + (j >= 0 ? cost(j) : 0);
    if (c1 > c0 && rnd() > Math.exp((c0 - c1) / T)) { at[s] = i; at[t] = j; if (i >= 0) pos[i] = s; if (j >= 0) pos[j] = t; }
  }
  return new Map(ids.map((id, i) => [id, pos[i]]));
}

// The same idea for control logic, pulled towards the bands it talks to.
function settleStrip(cpu, S, block, cells, strip, r0, rows, ks, stripX, mw, ch, big) {
  const C = cpu.cells, ids = S.strip[block], idx = new Map(ids.map((id, i) => [id, i])), N = ids.length, spots = rows * ks;
  const links = ids.map(() => []), pull = ids.map(() => []), sp = rows > 1 ? strip[r0 + 1].cy - strip[r0].cy : 1;
  ids.forEach((id, i) => {
    for (const net of S.inputs(C[id])) { const d = cpu.driver[net], j = idx.get(d); if (j !== undefined) { links[i].push(j, 1); links[j].push(i, -1); } else if (d >= 0 && cells[d]) pull[i].push((cells[d].y - strip[r0].cy) / sp, 0.25); }
    const by = {}; for (const q of S.readers[C[id].o]) if (!idx.has(q) && cells[q]) (by[C[q].block] ??= []).push(cells[q].y);
    for (const g in by) pull[i].push((by[g].reduce((s, v) => s + v, 0) / by[g].length - strip[r0].cy) / sp, 0.8);
  });
  const at = new Int32Array(spots).fill(-1), pos = new Int32Array(N);
  const want = ids.map((_, i) => { let s = 0, w = 0; for (let p = 0; p < pull[i].length; p += 2) { s += pull[i][p] * pull[i][p + 1]; w += pull[i][p + 1]; } return w ? s / w : rows / 2; });
  [...ids.keys()].sort((p, q) => want[p] - want[q] || p - q).forEach((i, s) => { at[s] = i; pos[i] = s; });
  const cost = i => {
    const x = pos[i] % ks, y = pos[i] / ks | 0, l = links[i], u = pull[i]; let c = 0;
    for (let p = 0; p < l.length; p += 2) { const q = pos[l[p]], dy = l[p + 1] > 0 ? y - (q / ks | 0) : (q / ks | 0) - y; c += Math.abs(q % ks - x) * 0.6 + (dy > 0 ? dy - 1 : 1.6 - dy); }
    for (let p = 0; p < u.length; p += 2) c += Math.abs(u[p] - y) * u[p + 1];
    return c;
  };
  const rnd = random(11 + rows), M = 110 * N;
  for (let m = 0; m < M; m++) {
    const T = 5 * (1 - m / M) ** 2 + 0.02, s = rnd() * spots | 0, near = Math.max(1, rows * (1 - m / M) | 0);
    const ty = (s / ks | 0) + ((rnd() * 2 - 1) * near | 0), t = Math.min(rows - 1, Math.max(0, ty)) * ks + (rnd() * ks | 0), i = at[s], j = at[t];
    if (s === t || i < 0 && j < 0) continue;
    const c0 = (i >= 0 ? cost(i) : 0) + (j >= 0 ? cost(j) : 0);
    at[s] = j; at[t] = i; if (i >= 0) pos[i] = t; if (j >= 0) pos[j] = s;
    const c1 = (i >= 0 ? cost(i) : 0) + (j >= 0 ? cost(j) : 0);
    if (c1 > c0 && rnd() > Math.exp((c0 - c1) / T)) { at[s] = i; at[t] = j; if (i >= 0) pos[i] = s; if (j >= 0) pos[j] = t; }
  }
  ids.forEach((id, i) => { const r = r0 + (pos[i] / ks | 0), ff = C[id].type === 'ff'; cells[id] = { x: stripX(pos[i] % ks), y: strip[r].cy, w: ff ? big : mw, h: ff ? big : ch, line: r, strip: true }; });
}

// Where the memory's wires meet the chip: words come in at the top, addresses and stored words leave at the bottom.
function padsOf(cpu, g) {
  const pads = [], mid = b => g.colX(b, (g.k - 1) / 2);
  cpu.inputs.forEach((m, b) => pads.push({ net: m.n, x: mid(b), y: g.top - 0.38 * g.py, out: false }));
  const o = 0.55 * Math.min(g.px, g.slotW / 4), y = g.bottom + 0.42 * g.py;
  cpu.out.adr.forEach((net, b) => pads.push({ net, x: mid(b) - o, y, out: true }));
  cpu.out.wd.forEach((net, b) => pads.push({ net, x: mid(b) + o, y, out: true }));
  pads.push({ net: cpu.out.we, x: g.stripX(0) + g.mw * 0.4, y, out: true, strip: true }, { net: cpu.out.halt, x: g.stripX(1) + g.mw * 0.4, y, out: true, strip: true });
  return pads;
}

// ---- Wires ----
// Every wire is a comb: down from the gate that drives it, along a channel between two rows, up or down one trunk,
// along the channels of the rows that read it, and down into their pins. Wires sharing a channel get separate tracks.

function route(cpu, S, cells, pads, g) {
  const C = cpu.cells, nl = g.lines.length, ns = g.strip.length;
  // Channels: datapath 0..nl (channel i is above row i), then the strip the same way.
  const chan = [], add = (rows, end) => { rows.forEach((r, i) => { const up = i ? rows[i - 1].cy + rows[i - 1].h / 2 : r.cy - r.h / 2 - g.py * 0.72; chan.push({ y0: up, y1: r.cy - r.h / 2 }); }); const z = rows[rows.length - 1]; chan.push({ y0: z.cy + z.h / 2, y1: end }); };
  add(g.lines, g.bottom + 0.3 * g.py); add(g.strip, g.bottom + 0.3 * g.py);
  const above = c => c.strip ? nl + 1 + c.line : c.line, below = c => above(c) + 1;
  // Gaps a trunk can use: left of each column, then beside the edge, the spine, and between strip columns.
  const gaps = [], k = g.k, half = g.mw / 2;
  for (let j = 0; j < 16; j++) for (let c = 0; c < k; c++) { const x = g.colX(15 - j, c) - half; gaps.push({ x0: x - (g.px - g.mw) - (c ? 0 : BIT_GAP * g.px), x1: x, wide: !c }); }
  for (let c = 0; c < g.edge; c++) gaps.push({ x0: (c ? g.edgeX(c - 1) : g.colX(0, k - 1)) + half, x1: g.edgeX(c) - half, wide: !c });
  const spine = gaps.length; gaps.push({ x0: g.spine0, x1: g.spine1, wide: true });
  for (let c = 1; c < g.ks; c++) gaps.push({ x0: g.stripX(c - 1) + half, x1: g.stripX(c) - half });
  gaps.push({ x0: g.stripX(g.ks - 1) + half, x1: Math.min(g.W, g.stripX(g.ks - 1) + half + 0.7 * g.px) });
  for (const p of gaps) { const m = (p.x1 - p.x0) * 0.1; p.x0 += m; p.x1 -= m; p.mid = (p.x0 + p.x1) / 2; p.use = new Uint16Array(chan.length); p.runs = []; }
  const ffRow = g.lines.map(l => l.ff);

  // Collect the pins of every net.
  const pins = Array.from({ length: cpu.nets }, () => []);           // {x, ch, cell, y, src}
  for (const c of C) { const p = cells[c.id]; pins[c.o].push({ x: p.x, ch: below(p), y: p.y + p.h / 2, cell: c.id, src: true }); }
  for (const p of pads) if (!p.out) pins[p.net].push({ x: p.x, ch: 0, y: p.y, cell: -1, src: true });
  for (const c of C) { const p = cells[c.id], ch = above(p), y = p.y - p.h / 2; for (const net of S.inputs(c)) pins[net].push({ x: p.x, ch, y, cell: c.id, src: false }); }
  for (const p of pads) if (p.out) pins[p.net].push({ x: p.x, ch: p.strip ? nl + 1 + ns : nl, y: p.y, cell: -1, src: false });

  // A wire has a rail in the channel it starts in, and up to two legs: a trunk close by for readers in the same column,
  // and one for everything else (the spine, if control logic is involved). Each leg has a rail in every channel it feeds.
  const nets = new Array(cpu.nets), rails = chan.map(() => []);
  const rail = (n, ch, x) => { const r = { net: n, ch, lo: x, hi: x, y: 0, pins: [] }; rails[ch].push(r); return r; };
  const grow = (r, x) => { if (x < r.lo) r.lo = x; if (x > r.hi) r.hi = x; };
  const midOf = c => (chan[c].y0 + chan[c].y1) / 2;
  // Short wires choose first, so the long ones go round them.
  const order = []; for (let n = 2; n < cpu.nets; n++) if (pins[n].length > 1 && pins[n][0].src) { let a = 1e9, b = -1; for (const p of pins[n]) { a = Math.min(a, p.ch); b = Math.max(b, p.ch); } order.push([n, b - a]); }
  order.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  for (const [n] of order) {
    const [src, ...to] = pins[n], home = rail(n, src.ch, src.x), net = nets[n] = { src, home, legs: [] };
    const near = [], far = [], out = src.ch > nl;
    for (const p of to) {
      if (p.ch === src.ch) { home.pins.push(p); grow(home, p.x); p.rail = home; continue; }
      (p.ch > nl === out && (out || Math.abs(p.x - src.x) < g.slotW * 0.6) ? near : far).push(p);
    }
    if (far.length && near.length && !far.some(p => p.ch > nl !== out)) near.push(...far.splice(0));      // all in the datapath: one trunk will do
    for (const list of [near, far]) if (list.length) {
      const crossing = list.some(p => p.ch > nl !== out), legRails = new Map();
      for (const p of list) { let r = legRails.get(p.ch); if (!r) legRails.set(p.ch, r = rail(n, p.ch, p.x)); grow(r, p.x); r.pins.push(p); p.rail = r; }
      let from = 0, last = spine - 1;
      if (crossing) from = last = spine; else if (out) { from = spine; last = gaps.length - 1; }
      else { const lo = Math.min(src.x, ...list.map(p => p.x)) - g.slotW * 0.6, hi = Math.max(src.x, ...list.map(p => p.x)) + g.slotW * 0.6; while (from < last && gaps[from].x1 < lo) from++; while (last > from && gaps[last].x0 > hi) last--; }
      const chs = [src.ch, ...legRails.keys()], a = Math.min(...chs), b = Math.max(...chs);
      let bg = from, bc = Infinity;
      for (let q = from; q <= last && from < last; q++) {
        const p = gaps[q]; let c = Math.max(0, home.lo - p.mid, p.mid - home.hi);
        for (const r of legRails.values()) c += Math.max(r.hi, p.mid) - Math.min(r.lo, p.mid);
        for (let h = a; h < b; h++) { c += p.use[h] * g.px * (p.wide ? 0.035 : 0.1); if (!p.wide && h < nl && ffRow[h]) c += 40 * g.px; }
        if (c < bc) { bc = c; bg = q; }
      }
      const p = gaps[bg], leg = { rails: [...legRails.values()], x: 0, a: Math.min(...chs.map(midOf)), b: Math.max(...chs.map(midOf)) };
      if (bg !== spine) for (let h = a; h < b; h++) p.use[h]++;
      p.runs.push(leg); net.legs.push(leg); grow(home, p.mid); for (const r of leg.rails) { r.leg = leg; grow(r, p.mid); }
    }
  }
  const tracks = (list, a, b, gap) => {                              // first free track, left to right
    list.sort((p, q) => p[a] - q[a] || p[b] - q[b]); const ends = [];
    for (const r of list) { let t = 0; while (t < ends.length && ends[t] > r[a] - gap) t++; ends[t] = r[b]; r.track = t; }
    return Math.max(1, ends.length);
  };
  for (const p of gaps) { const m = tracks(p.runs, 'a', 'b', g.py * 0.2); for (const r of p.runs) r.x = p.x0 + (r.track + 0.5) / m * (p.x1 - p.x0); }
  chan.forEach((c, i) => {
    const m = tracks(rails[i], 'lo', 'hi', g.px * 0.2), h = c.y1 - c.y0, a = c.y0 + h * 0.16, z = c.y1 - h * 0.2;  // room for the pins below
    for (const r of rails[i]) r.y = m === 1 ? (a + z) / 2 : a + (r.track + 0.5) / m * (z - a);
  });

  // Which input pin goes left: the one whose wire arrives from further left.
  const pinX = new Float32Array(C.length * 2), railOf = new Array(C.length * 2);
  for (const [n] of order) for (const p of pins[n]) if (p.cell >= 0 && !p.src) railOf[p.cell * 2 + (C[p.cell].a === n ? 0 : 1)] = p.rail;
  const arrive = i => railOf[i].leg ? railOf[i].leg.x : nets[railOf[i].net].src.x;
  for (const c of C) {
    const p = cells[c.id], from = arrive(c.id * 2); let a = p.x, b = p.x;
    if (c.b >= 0) { const d = p.w * 0.25, s = (c.a === c.b ? from <= p.x : from <= arrive(c.id * 2 + 1)) ? 1 : -1; a -= s * d; b += s * d; }
    else if (Math.abs(nets[c.a].src.x - p.x) > 1e-6) a += p.w * (from < p.x ? -0.2 : 0.2);      // keep clear of the gate above, unless it is the one
    pinX[c.id * 2] = a; pinX[c.id * 2 + 1] = b;
  }

  // Straight pieces, each running away from the driver, with its distance along the wire at both ends.
  let seg = new Float32Array(20000 * 8), used = 0; const length = new Float32Array(cpu.nets), reach = new Float32Array(C.length * 2), dots = [];
  const piece = (n, x0, y0, x1, y1, d, kind) => { const e = d + Math.abs(x1 - x0) + Math.abs(y1 - y0); if (e > d) {
      if (used + 8 > seg.length) { const more = new Float32Array(seg.length * 2); more.set(seg); seg = more; }
      seg[used++] = x0; seg[used++] = y0; seg[used++] = x1; seg[used++] = y1; seg[used++] = n; seg[used++] = d; seg[used++] = e; seg[used++] = kind;
    }
    if (e > length[n]) length[n] = e; return e; };
  const leg = i => i < 0 || C[i].type === 'ff' ? 0 : cells[i].h * 0.12;             // the gate's body starts a little below its box
  const along = (n, r, x, d, stops) => {                             // one rail, both ways from where the signal comes in
    let lo = x, hi = x; const ps = r.pins.map(p => [p.cell < 0 ? p.x : pinX[p.cell * 2 + (C[p.cell].a === n ? 0 : 1)], p]);
    for (const [px] of [...ps, ...stops]) { lo = Math.min(lo, px); hi = Math.max(hi, px); }
    if (lo < x) piece(n, x, r.y, lo, r.y, d, 1); if (hi > x) piece(n, x, r.y, hi, r.y, d, 1);
    for (const [px, p] of ps) { const at = d + Math.abs(px - x), e = piece(n, px, r.y, px, p.y + leg(p.cell), at, 0); if (p.cell >= 0 && C[p.cell].a === C[p.cell].b) { const o = pinX[p.cell * 2 + 1]; piece(n, px, p.y, o, p.y, e, 1); piece(n, o, p.y, o, p.y + leg(p.cell), e, 0); } if (p.cell >= 0) reach[p.cell * 2 + (C[p.cell].a === n ? 0 : 1)] = e; if (px > lo && px < hi) dots.push(px, r.y, n, at); }
    for (const [px] of stops) if (px > lo && px < hi) dots.push(px, r.y, n, d + Math.abs(px - x));
    if (r.leg ? lo < x && hi > x : (lo < x) !== (hi > x) ? 0 : stops.length + ps.length > 1) dots.push(x, r.y, n, d);
  };
  for (const [n] of order) {
    const { src: s, home, legs } = nets[n], d0 = piece(n, s.x, s.y, s.x, home.y, 0, 0);
    along(n, home, s.x, d0, legs.map(l => [l.x]));
    for (const l of legs) {
      const d1 = d0 + Math.abs(l.x - s.x); let lo = home.y, hi = home.y;
      for (const r of l.rails) { lo = Math.min(lo, r.y); hi = Math.max(hi, r.y); }
      if (lo < home.y) piece(n, l.x, home.y, l.x, lo, d1, 2); if (hi > home.y) piece(n, l.x, home.y, l.x, hi, d1, 2);
      for (const r of l.rails) { const d = d1 + Math.abs(r.y - home.y); along(n, r, l.x, d, []); if (r.y > lo && r.y < hi) dots.push(l.x, r.y, n, d); }
    }
  }
  // Corners of the wire from the gate driving a net to one gate that reads it.
  const path = (n, cell) => {
    if (!nets[n]) return [];
    const { src: s, home } = nets[n], i = cell * 2 + (C[cell].a === n ? 0 : 1), p = cells[cell], r = railOf[i], x = pinX[i], y = p.y - p.h / 2;
    return r === home ? [s.x, s.y, s.x, home.y, x, home.y, x, y] : [s.x, s.y, s.x, home.y, r.leg.x, home.y, r.leg.x, r.y, x, r.y, x, y];
  };
  return { seg: seg.slice(0, used), count: used / 8, dots: new Float32Array(dots), length, reach, pinX, path };
}
