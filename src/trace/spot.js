import { PAGE } from '../sim/engine.js';
// Which bit of memory holds a dot of the page. A run may say so itself (see loop.js).
export const spotOf = (run, x, y) => run.spot ? run.spot(x, y) : { addr: PAGE + y * run.widthWords + (x >> 4), bit: 15 - (x & 15) };
// What that bit held in the end, from the list of writes.
export function bitOf(log, run, x, y) { const { addr, bit } = spotOf(run, x, y); for (let i = log.length - 2; i >= 0; i -= 2) if (log[i + 1] >>> 16 === addr) return log[i + 1] >> bit & 1; return 0; }
