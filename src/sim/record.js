// Reads the tick-by-tick recording that the scalar simulator makes of a machine.
import { REC_WORDS } from './codegen.js';

export class Recording {
  constructor(data, record, lane) { this.d = data; this.stride = record * REC_WORDS; this.o = lane * REC_WORDS; this.ticks = data.length / this.stride | 0; }
  at(t, w) { return this.d[t * this.stride + this.o + w]; }
  pc(t) { return this.at(t, 0) & 0xffff; }
  ir(t) { return this.at(t, 0) >>> 16; }
  reg(t, k) { if (!k) return 0; const v = this.at(t, 1 + (k - 1 >> 1)); return k & 1 ? v & 0xffff : v >>> 16; }
  md(t) { return this.at(t, 4) >>> 16; }
  phase(t) { return this.at(t, 5) & 1; }
  writing(t) { return this.at(t, 5) >>> 2 & 1; }
  strike(t) { return this.at(t, 5) >>> 3 & 1; }
  stopped(t) { return this.at(t, 5) >>> 4 & 1; }
  adr(t) { return this.at(t, 5) >>> 16; }
}
