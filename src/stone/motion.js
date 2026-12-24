// Everything that moves the view or the light: the lamp and its weight, the knock of a break, the hours of the night, and the way
// through the stone to a gate.
import { T } from './glsl.js';
import { LAMP_Z } from './machine.js';

const mix = (a, b, k) => a + (b - a) * k, ease = k => k * k * k * (k * (k * 6 - 15) + 10), near = (rate, dt) => 1 - Math.exp(-rate * dt), hold = (v, a, b) => Math.max(a, Math.min(b, v));
const INSIDE = 27;                                       // how far in front of a gate the eye stops

export class Motion {
  constructor(W, H, foot, far, still) {
    this.still = still; this.x = W * .62; this.y = foot * .40; this.vx = this.vy = 0; this.asked = null; this.eased = 0; this.day = 1; this.night = 0; this.cold = 0; this.dead = false; this.flare = this.glow = 0; this.struck = -9; this.shake = [0, 0, 0, 0, 0, 0]; this.lx = this.ly = 0; this.wander = 0;
    this.size(W, H, foot, far); this.at = this.home(); this.trip = null; this.moving = true;
  }
  size(W, H, foot, far) { Object.assign(this, { W, H, foot, far }); if (this.at && !this.at.free && !this.trip) this.at = this.home(); }
  home() { return { x: this.W / 2, y: this.H / 2, z: -this.far, free: 0, lamp: LAMP_Z }; }

  light(x, y, t) { this.asked = { x: hold(x, 0, this.W), y: hold(y, 0, this.foot), t }; }
  strike(power, t) {
    if (this.still) return;
    if (t - this.struck > .6) this.flare = Math.min(1, .75 * power);     // never two flares on top of each other
    this.struck = t; const s = this.shake; s[3] += (t * 7919 % 2 - 1) * 16 * power; s[4] += -20 * power; s[5] += 150 * power;
  }
  // Goes to stand in front of p, or home for null. closed: there is no hole there, so the way leads through solid stone.
  go(p, closed, t) {
    const to = p ? { x: p.x, y: p.y, z: Math.max(T + 3, p.z - INSIDE), free: 1, lamp: p.z + 46 } : this.home(); this.trip?.done();
    return new Promise(done => { this.trip = { from: { ...this.at }, to, start: t, long: this.still ? 0 : hold(1.5 + Math.abs(to.z - this.at.z) / 420, 1.6, 2.7), closed, done }; });
  }

  // -> true while something moves that a person would follow with the eye. The lamp's own slow wandering does not count.
  step(t, dt) {
    let busy = false; const { still } = this, idle = !this.asked || t - this.asked.t > 4;
    // The lamp hangs on something: it leans after the finger, overshoots a hair, and settles.
    let gx = this.x, gy = this.y;
    if (!this.dead) {
      if (!idle || (still && this.asked)) { gx = this.asked.x; gy = this.asked.y; this.wander = 0; }
      else if (!still) { this.wander += dt; const a = Math.min(1, this.wander / 6), s = t * .15; gx = mix(this.x, this.W * (.52 + .33 * Math.sin(s * 1.13 + .9)), a); gy = mix(this.y, this.foot * (.46 + .30 * Math.sin(s * .83 + 5.2)), a); }
      const pull = idle ? 2.2 : 34, drag = idle ? 2.6 : 9.5;
      for (let k = Math.ceil(dt / .012); k > 0; k--) { const h = dt / Math.ceil(dt / .012); this.vx += ((gx - this.x) * pull - this.vx * drag) * h; this.vy += ((gy - this.y) * pull - this.vy * drag) * h; this.x += this.vx * h; this.y += this.vy * h; }
      if (still && idle) this.vx = this.vy = 0;
    }
    if (Math.hypot(this.vx, this.vy) > (idle ? 24 : 1.5)) busy = true;

    this.flare *= Math.exp(-dt * 1.9); this.glow += (this.flare - this.glow) * near(9, dt); if (this.glow > .01) busy = true;
    const s = this.shake; for (let k = 0; k < 4; k++) for (let i = 0; i < 3; i++) { const h = dt / 4; s[i + 3] += (-s[i] * 420 - s[i + 3] * 13) * h; s[i] += s[i + 3] * h; } if (Math.abs(s[0]) + Math.abs(s[1]) + Math.abs(s[2]) > .02) busy = true;
    const cold = this.dead ? 1 : 0; if (Math.abs(cold - this.cold) > .004) { this.cold += (cold - this.cold) * (still ? near(6, dt) : near(cold ? .9 : 2.2, dt)); busy = true; } else this.cold = cold;
    if (Math.abs(this.night - this.eased) > .002) { this.eased += (this.night - this.eased) * near(still ? 6 : 1.1, dt); busy = true; }

    let veil = 0;
    if (this.trip) {
      const { from, to, start, long, closed, done } = this.trip, u = long ? hold((t - start) / long, 0, 1) : 1, k = ease(u), side = ease(hold(to.free ? u * 1.35 : (u - .26) / .74, 0, 1));
      this.at = { x: mix(from.x, to.x, side), y: mix(from.y, to.y, side), z: mix(from.z, to.z, k), free: mix(from.free, to.free, side), lamp: mix(from.lamp, to.lamp, k) }; busy = true;
      if (closed && Math.sign(from.z - T) !== Math.sign(to.z - T)) veil = this.at.z < T ? Math.exp(-(((this.at.z - T) / 15) ** 2)) : Math.exp(-(((this.at.z - T) / 7) ** 2));
      if (u >= 1) { this.trip = null; done(); }
    }

    // The eye leans a little with the lamp. The window frame does not, so what is deep slides behind what is near.
    const { x, y, z, free, lamp } = this.at, cx = this.W / 2, cy = this.H / 2; this.lx += ((this.x - cx) * .13 - this.lx) * near(3, dt); this.ly += ((this.y - cy) * .13 - this.ly) * near(3, dt);
    const lean = still ? 0 : 1 - .75 * free, ex = x + this.lx * lean + s[0] * (1 - free), ey = y + this.ly * lean + s[1] * (1 - free), dawn = Math.max(0, -this.eased), night = Math.max(0, this.eased);
    this.eye = [ex, ey, z + s[2] * (1 - free)]; this.win = [mix(s[0], ex - cx, free), mix(s[1], ey - cy, free)];
    this.lamp = [mix(this.x, x + (this.x - cx) * .30, free), mix(this.y, y + (this.y - cy) * .30, free), lamp];
    const gutter = this.cold * (1 - .10 * (1 - this.cold) * Math.sin(t * 7) * (still ? 0 : 1));
    this.power = (1 + .34 * this.glow) * mix(1, .30, gutter) * (1 + .12 * dawn); this.light_ = mix(mix(.56, .35, night), .82, dawn) * mix(1, .84, this.cold); this.veil = veil; this.mist = mix(5.2, .55, free);
    return busy;
  }
}
