// Talks to one engine worker.
export class Engine {
  constructor() {
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.waiting = new Map(); this.next = 1;
    this.worker.onmessage = ({ data }) => {
      const w = this.waiting.get(data.id); if (!w) return; this.waiting.delete(data.id);
      data.error ? w.reject(new Error(data.error)) : w.resolve(Object.assign(data.result, { ms: data.ms }));
    };
    this.worker.onerror = e => { const err = new Error(e.message || 'The machine could not start.'); for (const w of this.waiting.values()) w.reject(err); this.waiting.clear(); this.broken = err; };
  }
  ask(job, args) {
    if (this.broken) return Promise.reject(this.broken);
    return new Promise((resolve, reject) => { const id = this.next++; this.waiting.set(id, { resolve, reject }); this.worker.postMessage({ id, job, args }); });
  }
}
