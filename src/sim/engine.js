// Loads programs into simulated machines, runs them, and hands back what happened.
import { generate, ROM_WORDS, RAM_WORDS, REC_WORDS } from './codegen.js';

export const FONT = 0x1000, TEXT = 0x2000, PAGE = 0x4000, LINE = 16;

export function buildROM({ program, font, codes, widthWords }) {
  const rom = new Uint16Array(ROM_WORDS);
  rom.set(program.words, 0);
  rom[program.labels.wide] = widthWords * 16;
  rom[program.labels.words] = widthWords;
  rom.set(font, FONT);
  rom.set(codes, TEXT);
  return rom;
}

export class Sim {
  // faults: [{cell, value}] applied to every machine in faultLanes (or per lane through setFault)
  constructor(cpu, opt) {
    this.cpu = cpu; this.opt = opt;
    const g = generate(cpu, opt);
    Object.assign(this, { L: g.L, lanes: g.lanes, simd: g.simd, faultCells: g.faultCells });
    this.inst = new WebAssembly.Instance(new WebAssembly.Module(g.bytes));
    this.refresh();
    this.words = this.simd ? 4 : 1;
  }
  refresh() { const b = this.inst.exports.memory.buffer; this.u32 = new Uint32Array(b); this.u16 = new Uint16Array(b); }
  // Fill every machine's memory and clear its flip-flops.
  reset(rom) {
    const { L, u32, u16 } = this;
    u32.fill(0, 4, 16); u32.fill(0, 256, L.MASK >> 2);
    for (let i = 0; i < this.words; i++) u32[(L.NET + this.S0(1)) / 4 + i] = 0xffffffff;
    u16.set(rom, L.ROM >> 1); u16.fill(0, L.RAM >> 1, L.LOG >> 1);
  }
  S0(n) { return n * this.L.S; }
  clearFaults() { for (let j = 0; j < this.faultCells.length; j++) for (let w = 0; w < this.words; w++) { this.u32[this.m(j, 0) + w] = 0xffffffff; this.u32[this.m(j, 1) + w] = 0; } }
  m(j, k) { return (this.L.MASK + (j * 2 + k) * this.L.S) >> 2; }
  setFault(j, lane, value) { // value 0 or 1 = stuck, null = working
    const w = lane >> 5, b = 1 << (lane & 31), a0 = this.m(j, 0) + w, a1 = this.m(j, 1) + w, u = this.u32;
    u[a0] = value === 0 ? u[a0] & ~b : u[a0] | b;
    u[a1] = value === 1 ? u[a1] | b : u[a1] & ~b;
  }
  ignoreLanes(from) { // do not wait for these machines to stop
    for (let w = 0; w < this.words; w++) { let v = 0; for (let b = 0; b < 32; b++) if (w * 32 + b >= from) v |= 1 << b; this.u32[12 + w] = v; }
  }
  get tick() { return this.u32[4]; }
  stopped(lane) { return this.u32[8 + (lane >> 5)] >>> (lane & 31) & 1; }
  run(ticks) { return this.inst.exports.run(ticks) >>> 0; }
  page(lane, words) { const o = (this.L.RAM >> 1) + lane * RAM_WORDS; return this.u16.subarray(o, o + words); }
  log(lane) { const n = this.u32[5 + lane], o = (this.L.LOG + lane * this.opt.logCap * 8) >> 2; return this.u32.slice(o, o + n * 2); }
  record() { const o = this.L.REC >> 2; return this.u32.slice(o, o + this.tick * this.opt.record * REC_WORDS); }
}
