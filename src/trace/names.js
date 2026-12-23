// Plain names for the parts of the chip.
const PARTS = { read: 'the register reader', operand: 'the input selector', adder: 'the adder', logic: 'the logic unit', shift: 'the shifter', result: 'the result selector', regs: 'the registers', pc: 'the instruction counter', ir: 'the instruction holder', decode: 'the control unit', branch: 'the branch decider', address: 'the address wires' };
export function cellName(cpu, id) { return `${cpu.cells[id].type === 'ff' ? 'memory bit' : 'gate'} ${id}`; }
export function cellPlace(cpu, id) { const c = cpu.cells[id]; return `in ${PARTS[c.block]}${c.bit >= 0 ? `, bit ${c.bit}` : ''}`; }
