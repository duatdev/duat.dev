// Replays a finished run at a speed people can follow. Time is a list of stretches: from this tick to that
// one, in so many milliseconds. Slow motion is just a short stretch given a long time.
export class Player {
  constructor() { this.plan = []; this.pos = 0; this.end = 0; this.playing = false; }
  load(end) { this.end = end; this.pos = 0; this.plan = []; this.playing = false; }
  play(plan, now) { this.plan = plan.filter(s => s.to > s.from && s.ms > 0); this.start = now; this.i = 0; this.playing = this.plan.length > 0; if (this.playing) this.pos = this.plan[0].from; else this.pos = this.end; }
  seek(t) { this.playing = false; this.pos = Math.max(0, Math.min(this.end, Math.round(t))); }
  step(now) {
    while (this.playing) {
      const s = this.plan[this.i], k = (now - this.start) / s.ms;
      if (k < 1) { this.pos = Math.floor(s.from + (s.to - s.from) * Math.max(0, k)); return this.pos; }
      this.pos = s.to; this.start += s.ms; s.then?.(); 
      if (++this.i >= this.plan.length) { this.playing = false; this.onEnd?.(); }
    }
    return this.pos;
  }
}
