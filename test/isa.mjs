// An instruction-level model of the computer, written from the instruction table in cpu.js and
// sharing no code with the gates. If the two ever disagree, one of them is wrong.
export class ISA {
  constructor(rom) { this.rom = rom; this.ram = new Uint16Array(0x4000); this.r = new Uint16Array(8); this.pc = 0; this.halted = false; this.writes = []; }
  load(a) { a &= 0x7fff; return a & 0x4000 ? this.ram[a & 0x3fff] : this.rom[a]; }
  store(a, v) { a &= 0x7fff; if (a & 0x4000) { this.ram[a & 0x3fff] = v; this.writes.push([a, v & 0xffff]); } }
  step() {
    const w = this.load(this.pc), r = this.r, d = w >> 9 & 7, s = w >> 6 & 7, t = w >> 3 & 7, fn = w & 7;
    const s6 = (w & 63) - (w & 32 ? 64 : 0), s9 = (w & 511) - (w & 256 ? 512 : 0), pc1 = this.pc + 1 & 0xffff;
    const alu = (a, b) => [a + b, a - b, a & b, a | b, a ^ b, a << (b & 15), a >>> (b & 15), a < b ? 1 : 0][fn] & 0xffff;
    const put = v => { if (d) r[d] = v; };
    this.pc = pc1;
    switch (w >> 12) {
      case 0: put(alu(r[s], r[t])); break;
      case 1: put(r[s] + s6); break;
      case 2: put(s9); break;
      case 3: put((w & 511) << 7); break;
      case 4: put(this.load(r[s] + s6)); break;
      case 5: this.store(r[s] + s6, r[d]); break;
      case 6: if (r[d] === 0) this.pc = pc1 + s9 & 0xffff; break;
      case 7: if (r[d] !== 0) this.pc = pc1 + s9 & 0xffff; break;
      case 8: put(pc1); this.pc = pc1 + s9 & 0xffff; break;
      case 9: this.pc = r[s]; break;
      case 10: put(alu(r[s], t)); break;
      case 11: this.halted = true; this.pc = pc1; break;
      case 12: put(r[s] & (w & 63)); break;
      // 13-15 are unused codes and do nothing
    }
    return w;
  }
}
