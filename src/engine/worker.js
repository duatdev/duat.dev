// Runs the machine away from the page, so typing and scrolling stay smooth. Two of these are started:
// one answers the visitor, the other tries breaks in the background.
import { buildCPU } from '../hdl/cpu.js';
import { assemble } from '../asm/assembler.js';
import { FONT, TEXT, PAGE } from '../sim/engine.js';
import { Lab } from '../trace/lab.js';
import { Teller } from '../trace/say.js';
import { buildFont } from '../font/glyphs.js';

const cpu = buildCPU();
const ready = fetch(new URL('../../firmware/typeset.asm', import.meta.url)).then(r => { if (!r.ok) throw new Error('The typesetting program did not load.'); return r.text(); }).then(source => {
  const program = assemble(source, { FONT, TEXT, PAGE });
  return { lab: new Lab({ cpu, program, font: buildFont() }), teller: new Teller({ cpu, program }) };
});

const jobs = {
  run({ lab }, { codes, widthWords, faults }) {
    const r = lab.run({ codes, widthWords, faults });
    return { data: r.data, logs: r.logs, lanes: r.logs.length, ticks: r.ticks, healthyTicks: r.healthyTicks, finished: r.finished, faults, widthWords, codes };
  },
  why({ lab, teller }, { x, y }) {
    const run = lab.last, e = lab.why(x, y), told = teller.tell(e, run);
    const lights = e.kind === 'ink' ? told.steps.map(s => s.at?.light) : [e.strike?.light, ...(e.short || []).map(s => s.light)];
    return {
      x, y, kind: e.kind, title: told.title, tests: told.tests || [],
      cells: e.strike?.cells || [], strikeTick: e.strike?.tick ?? -1,
      steps: told.steps.map((s, i) => ({ say: s.say, bits: s.bits, gates: s.path ? s.path.length : 0, tick: e.kind === 'ink' || i === 0 ? s.at?.tick ?? -1 : -1, light: lights[i] || null })),
    };
  },
  sweep({ lab }, m) { return lab.sweep(m); },
};

onmessage = async ({ data: { id, job, args } }) => {
  try {
    const t = performance.now(), result = jobs[job](await ready, args);
    postMessage({ id, result, ms: performance.now() - t });
  } catch (e) { postMessage({ id, error: e.message || String(e) }); }
};
