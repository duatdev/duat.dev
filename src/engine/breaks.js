// Tries breaks on the visitor's own words, in the background, to find ones worth showing and to learn which
// gates matter. Every result is a real run of a broken machine; nothing here is worked out in advance.
import { Engine } from './client.js';

export class Breaks {
  constructor(cells) { this.engine = new Engine(); this.cells = cells; this.results = new Map(); this.job = 0; this.onProgress = null; }
  // damage: 0 = the page is untouched, 1 = everything is wrong or missing
  static damage(r) { return Math.min(1, (r.missing + r.extra) / Math.max(1, r.ink)); }
  static kept(r) { return 1 - r.missing / Math.max(1, r.ink); }
  static good(r) { const d = Breaks.damage(r); return d >= .14 && d <= .95 && Breaks.kept(r) >= .3; }

  async start(page) {
    // Same words, same answers: keep what is already known and only try the rest.
    const key = `${page.widthWords} ${page.rows} ${page.codes}`, same = key === this.key;
    if (same && this.busy) return;
    const mine = ++this.job; this.key = key; this.busy = true; if (!same) this.results.clear();
    const total = this.cells * 2, all = []; for (let k = 0; k < total; k++) if (!this.results.has(k)) all.push(k);
    for (let i = all.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [all[i], all[j]] = [all[j], all[i]]; }
    const size = 96;
    for (let i = 0; i < all.length; i += size) {
      let out; try { out = await this.engine.ask('sweep', { ...page, breaks: all.slice(i, i + size).map(k => ({ cell: k >> 1, value: k & 1 })) }); } catch { if (mine === this.job) this.busy = false; return; }
      if (mine !== this.job) return;
      for (const r of out) this.results.set(r.cell * 2 + r.value, r);
      this.onProgress?.(this.results.size / total);
      // leave the processor some room between batches
      await new Promise(r => setTimeout(r, Math.min(400, out.ms * .5)));
      while (this.paused && mine === this.job) await new Promise(r => setTimeout(r, 120));
      if (mine !== this.job) return;
    }
    this.busy = false;
  }
  stop() { this.job++; this.busy = false; }
  get(cell, value) { return this.results.get(cell * 2 + value); }

  // A break that hurts without killing the page, and unlike the last few.
  pick(avoid = new Set()) {
    const good = [...this.results.values()].filter(r => Breaks.good(r) && !avoid.has(r.cell));
    if (!good.length) return null;
    // favour breaks that spoil a good part of the page but leave it readable
    const weight = r => { const d = Breaks.damage(r); return Math.exp(-(((d - .5) / .25) ** 2)) * (r.finished ? 1 : .35) + .03; };
    let sum = 0; for (const r of good) sum += weight(r);
    let k = Math.random() * sum; for (const r of good) if ((k -= weight(r)) <= 0) return r;
    return good.at(-1);
  }
  // How badly the page suffers when each cell breaks: the worse of the two ways it can stick.
  harm() {
    const h = new Float32Array(this.cells).fill(NaN);
    for (const r of this.results.values()) { const d = Breaks.damage(r); if (!(h[r.cell] >= d)) h[r.cell] = d; }
    return h;
  }
}
