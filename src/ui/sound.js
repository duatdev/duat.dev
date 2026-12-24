// Sound, off until somebody asks for it. The hum is the machine itself: the number of the instruction it is at, taken as the height of a
// wave, so a machine that has lost its way sounds different and one caught in a small circle sings one note. The knocks and the
// cracking of the stone are made here, from noise.
export const RATE = 11025;
export function createSound() {
  let c = null, out, hum = null, noise;
  const fade = h => { if (!h) return; h.g.gain.setTargetAtTime(0, c.currentTime, .06); h.s.stop(c.currentTime + .5); };
  const burst = (freq, q, loud, len) => { const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(.0001, t + len); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * .5, len + .05); };
  return {
    get on() { return !!c && c.state !== 'closed'; },
    start() { c = new AudioContext(); out = c.createDynamicsCompressor(); out.connect(c.destination); noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; },
    stop() { c?.close(); c = null; hum = null; },
    hum(wave, loop) { // one round of the machine, or null for silence: when time stands still there is nothing to hear
      if (!c) return; fade(hum); hum = null; if (!wave) return; const b = c.createBuffer(1, wave.length, RATE), s = c.createBufferSource(), low = c.createBiquadFilter(), g = c.createGain(); b.copyToChannel(wave, 0);
      s.buffer = b; s.loop = loop; low.type = 'lowpass'; low.frequency.value = 900; g.gain.value = 0; g.gain.setTargetAtTime(.11, c.currentTime, .05); s.connect(low).connect(g).connect(out); s.start(); hum = { s, g };
    },
    knock() { if (c) { burst(110, 3, 1.6, .22); burst(420, 1.5, .3, .07); } },
    crack(share) { if (c && share > 0) { const n = Math.min(7, 1 + share * 40 | 0); for (let i = 0; i < n; i++) setTimeout(() => c && burst(700 + Math.random() * 2600, 4, .25 + Math.min(.5, share * 3), .03 + Math.random() * .08), i * 45 + Math.random() * 60); } },
  };
}
