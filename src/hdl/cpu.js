// The computer. 16-bit words, seven registers (r0 is always 0), two ticks per instruction:
// one to fetch it, one to do it. Everything except the memory is NAND gates and flip-flops.
//
//  15..12  11..9  8..6  5..3  2..0
//   op      rd     rs    rt    fn
//
//  0 ALU   rd = rs <fn> rt      fn: 0 add 1 sub 2 and 3 or 4 xor 5 shl 6 shr 7 less-than (unsigned)
//  1 ADDI  rd = rs + imm6       (signed)
//  2 LI    rd = imm9            (signed)
//  3 LUI   rd = imm9 << 7
//  4 LW    rd = mem[rs + imm6]
//  5 SW    mem[rs + imm6] = rd
//  6 BZ    if rd == 0: pc += imm9
//  7 BNZ   if rd != 0: pc += imm9
//  8 JAL   rd = pc, pc += imm9
//  9 JR    pc = rs
// 10 ALUI  rd = rs <fn> imm3    (unsigned, in the rt field)
// 11 HALT
// 12 ANDI  rd = rs and imm6     (unsigned)

import { Netlist, freeze } from './netlist.js';

export const OPS = ['alu', 'addi', 'li', 'lui', 'lw', 'sw', 'bz', 'bnz', 'jal', 'jr', 'alui', 'halt', 'andi'];
export const FNS = ['add', 'sub', 'and', 'or', 'xor', 'shl', 'shr', 'slt'];

export function buildCPU() {
  const N = new Netlist(), W = [...Array(16).keys()];
  const { inv, and, or, xor, mux, andN, orN, nand, pick } = bind(N);
  const each = (block, f) => W.map(i => N.in(block, i, () => f(i)));

  const MD = W.map(i => N.input(`md${i}`));
  const PC = W.map(i => N.in('pc', i, () => N.ff(`pc${i}`)));
  const IR = W.map(i => N.in('ir', i, () => N.ff(`ir${i}`)));
  const PH = N.in('decode', 0, () => N.ff('phase'));
  const R = [W.map(() => 0)];
  for (let k = 1; k < 8; k++) R.push(W.map(i => N.in('regs', i, () => N.ff(`r${k}.${i}`))));

  // Decode
  const dec = (bits, v) => andN(bits.map((b, i) => (v >> i & 1) ? b : inv(b)));
  const D = N.in('decode', -1, () => {
    const o = {}; OPS.forEach((name, v) => { o[name] = dec(IR.slice(12, 16), v); });
    const f = FNS.map((_, v) => dec(IR.slice(0, 3), v));
    const isR = or(o.alu, o.alui);
    return {
      ...o, isR,
      sub: and(isR, or(f[1], f[7])), left: f[5],
      sAnd: or(o.andi, and(isR, f[2])), sOr: and(isR, f[3]), sXor: and(isR, f[4]),
      sShift: and(isR, or(f[5], f[6])), sLess: and(isR, f[7]),
      sSum: and(inv(o.andi), or(inv(isR), or(f[0], f[1]))),
      branch: orN([o.bz, o.bnz, o.jal]), memory: orN([o.addi, o.lw, o.sw]),
      useRd: orN([o.sw, o.bz, o.bnz]),
      other: inv(orN([o.lw, o.jal, o.li, o.lui])),
      write: and(PH, orN([o.alu, o.addi, o.li, o.lui, o.lw, o.jal, o.alui, o.andi])),
    };
  });

  // Register file: two read ports
  const read = (sel, i) => {
    const l0 = [0, 2, 4, 6].map(k => mux(sel[0], R[k][i], R[k + 1][i]));
    return mux(sel[2], mux(sel[1], l0[0], l0[1]), mux(sel[1], l0[2], l0[3]));
  };
  const sel2 = N.in('decode', -1, () => [0, 1, 2].map(i => mux(D.useRd, IR[3 + i], IR[9 + i])));
  const P1 = each('read', i => read(IR.slice(6, 9), i));
  const P2 = each('read', i => read(sel2, i));

  // Operands
  const s6 = i => IR[Math.min(i, 5)], s9 = i => IR[Math.min(i, 8)];
  const A = each('operand', i => mux(D.branch, P1[i], PC[i]));
  const B = each('operand', i => pick([
    [D.alu, P2[i]], [D.memory, s6(i)], [D.branch, s9(i)],
    [D.alui, i < 3 ? IR[3 + i] : 0], [D.andi, i < 6 ? IR[i] : 0]]));

  // Adder (and subtractor)
  let c = D.sub; const S = [];
  for (const i of W) N.in('adder', i, () => {
    const b = xor(B[i], D.sub), g = nand(A[i], b), p = nand(nand(A[i], g), nand(b, g)), h = nand(p, c);
    S.push(nand(nand(p, h), nand(c, h))); c = nand(g, h);
  });
  const less = N.in('adder', 15, () => inv(c));

  // Logic and shifter
  const AND = each('logic', i => and(A[i], B[i])), OR = each('logic', i => or(A[i], B[i])), XOR = each('logic', i => xor(A[i], B[i]));
  let sh = each('shift', i => mux(D.left, A[i], A[15 - i]));
  for (let k = 0; k < 4; k++) { const n = 1 << k, s = sh; sh = each('shift', i => mux(B[k], s[i], i + n < 16 ? s[i + n] : 0)); }
  { const s = sh; sh = each('shift', i => mux(D.left, s[i], s[15 - i])); }

  const ALU = each('result', i => pick([[D.sSum, S[i]], [D.sAnd, AND[i]], [D.sOr, OR[i]], [D.sXor, XOR[i]], [D.sShift, sh[i]], [D.sLess, i ? 0 : less]]));
  const WB = each('result', i => pick([[D.lw, MD[i]], [D.jal, PC[i]], [D.li, s9(i)], [D.lui, i >= 7 ? IR[i - 7] : 0], [D.other, ALU[i]]]));

  for (let k = 1; k < 8; k++) {
    const w = N.in('decode', -1, () => and(D.write, dec(IR.slice(9, 12), k)));
    for (const i of W) N.in('regs', i, () => N.setD(R[k][i], mux(w, R[k][i], WB[i])));
  }

  // Next instruction
  const nz = N.in('branch', -1, () => orN(P2));
  const taken = N.in('branch', -1, () => orN([D.jal, and(D.bz, inv(nz)), and(D.bnz, nz)]));
  let ci = 1; const INC = [];
  for (const i of W) N.in('pc', i, () => { INC.push(xor(PC[i], ci)); ci = and(PC[i], ci); });
  for (const i of W) N.in('pc', i, () => N.setD(PC[i], mux(PH, INC[i], mux(taken, mux(D.jr, PC[i], P1[i]), S[i]))));
  for (const i of W) N.in('ir', i, () => N.setD(IR[i], mux(PH, MD[i], IR[i])));
  N.in('decode', 0, () => N.setD(PH, or(inv(PH), D.halt)));

  const ADR = W.slice(0, 15).map(i => N.in('address', i, () => mux(PH, PC[i], S[i])));
  const WE = N.in('decode', -1, () => and(PH, D.sw));
  const f = freeze(N, { adr: ADR, we: WE, wd: P2, halt: N.in('decode', -1, () => and(PH, D.halt)),
    sum: S, a: A, b: B, wb: WB, taken, write: D.write });
  // flip-flop order: pc 0-15, ir 16-31, phase 32, r1..r7 33-144
  return f;
}

function bind(N) {
  const o = {};
  for (const k of ['inv', 'and', 'or', 'xor', 'mux', 'andN', 'orN', 'nand', 'pick']) o[k] = N[k].bind(N);
  return o;
}

export const FF = { pc: 0, ir: 16, phase: 32, r: k => 33 + (k - 1) * 16 };
