// A line from a gate on the chip to a dot on the page, turning only at right angles, like the chip's own wires.
const NS = 'http://www.w3.org/2000/svg';
export class Thread {
  constructor(svg) {
    this.svg = svg; this.path = svg.appendChild(document.createElementNS(NS, 'path')); this.ends = null;
    this.path.setAttribute('pathLength', '1');
  }
  // from and to are functions, because both ends move when the page scrolls or the chip zooms
  show(from, to, { ms = 420, colour = 'hot' } = {}) {
    this.ends = [from, to]; this.svg.dataset.colour = colour; this.place();
    this.anim?.cancel();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.anim = this.path.animate([{ strokeDasharray: '0 1', strokeDashoffset: -1 }, { strokeDasharray: '1 0', strokeDashoffset: 0 }], { duration: ms, easing: 'cubic-bezier(.3,.7,.3,1)' });
    this.svg.classList.add('on');
  }
  hide() { this.ends = null; this.svg.classList.remove('on'); }
  place() {
    if (!this.ends) return;
    const a = this.ends[0](), b = this.ends[1]();
    if (!a || !b) { this.path.setAttribute('d', ''); return; }
    // out of the letter, along the empty row under its line, then across to the gate
    const down = `M${b.x} ${b.y}V${b.gap}H`, d = a.gutter.vertical
      ? `${down}${a.gutter.at}V${a.y}H${a.x}`
      : `${down}${b.edge}V${a.gutter.at}H${a.x}V${a.y}`;
    this.path.setAttribute('d', d);
  }
}
