// Works out where every gate of the machine stands. It takes a tenth of a second, so it runs in a worker of its own.
import { place } from '../die/place.js';

// -> per cell: x, y, width, height as parts of the page, how many gates its signal has passed since a memory, 1 for a flip-flop
export function standing(chip, aspect) {
  const p = place(chip, aspect, { gutter: .012, side: .05 }), depth = new Uint16Array(chip.nets), n = chip.cells.length, out = new Float32Array(n * 6);
  for (let i = 0; i < chip.G; i++) { const c = chip.cells[i]; depth[c.o] = 1 + Math.max(depth[c.a], depth[c.b]); }
  chip.cells.forEach((c, i) => { const q = p.cells[i], ff = c.type === 'ff'; out.set([q.x / p.w, q.y / p.h, q.w / p.w, q.h / p.h, ff ? 0 : depth[c.o], ff ? 1 : 0], i * 6); });
  return out;
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) onmessage = ({ data }) => { const out = standing(data.chip, data.aspect); postMessage(out, [out.buffer]); };

export function layout(chip, aspect) {
  return new Promise((done, fail) => {
    let w;
    const here = () => { w?.terminate(); try { done(standing(chip, aspect)); } catch (e) { fail(e); } };
    try { w = new Worker(new URL('./layout.js', import.meta.url), { type: 'module' }); } catch { return here(); }
    w.onmessage = ({ data }) => { w.terminate(); done(data); };
    w.onerror = here;
    const { nets, G, F, cells, inputs, out, late, driver } = chip;
    w.postMessage({ chip: { nets, G, F, cells, inputs, out, late, driver }, aspect });
  });
}
