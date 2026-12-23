// The answer to "why is this dot like this?", as a list you can walk through.
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// Sixteen dots of ink as they were in the machine. Red marks what differs from what it should have been.
function strip(v, other) {
  const s = el('span', 'strip'); s.setAttribute('aria-hidden', 'true');
  for (let b = 15; b >= 0; b--) { const on = v >> b & 1, d = el('i', on ? 'on' : ''); if (other !== undefined && on !== (other >> b & 1)) d.classList.add('off-true'); s.append(d); }
  return s;
}

export class Why {
  constructor(root, { onStep, onClose }) { this.root = root; this.onStep = onStep; this.onClose = onClose; }
  busy() { this.root.replaceChildren(el('p', 'asking', 'Working it out…')); this.root.hidden = false; }
  close() { this.root.hidden = true; this.root.replaceChildren(); this.answer = null; }
  show(a) {
    this.answer = a; this.root.hidden = false; this.root.replaceChildren();
    const head = el('div', 'why-head'), h = el('h2', '', a.title), x = el('button', 'quiet', 'Close'); x.type = 'button'; x.onclick = () => this.onClose();
    head.append(h, x); this.root.append(head);
    const list = el('ol', 'steps');
    a.steps.forEach((s, i) => {
      const li = el('li'), b = el('button', 'step'); b.type = 'button';
      b.append(el('span', 'say', s.say));
      if (Array.isArray(s.bits) && (s.bits[0] !== null || s.bits[1] !== null)) {
        const t = el('span', 'strips');
        if (s.bits[0] !== null) t.append(el('span', 'tag', 'should be'), strip(s.bits[0]));
        if (s.bits[1] !== null) t.append(el('span', 'tag', 'was'), strip(s.bits[1], s.bits[0] ?? undefined));
        b.append(t);
      } else if (typeof s.bits === 'number') { const t = el('span', 'strips one'); t.append(strip(s.bits)); b.append(t); }
      b.onclick = () => this.select(i); li.append(b); list.append(li);
    });
    if (a.steps.length) this.root.append(list);
    if (a.tests.length) { const t = el('div', 'tests'); a.tests.forEach(s => t.append(el('p', '', s))); this.root.append(t); }
    if (a.steps.length) this.select(0, true);
  }
  select(i, first = false) {
    this.root.querySelectorAll('.step').forEach((b, k) => b.setAttribute('aria-pressed', k === i));
    this.at = i; this.onStep(this.answer.steps[i], i, first);
  }
}
