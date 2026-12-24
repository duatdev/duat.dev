// No dot may change again within a third of a second. Some broken machines wipe the page and write it again many times a second, and a
// large flashing area can cause a seizure. With this, no part of the window flashes more than one and a half times a second, whatever the
// machine does. The first change always shows at once, and the last one always shows in the end.
export const REST = 340;
export function createSteady() {
  let seen = null, since = null, want = null;
  return {
    clear() { seen = null; want = null; },
    // dots and ref (what a working machine would have written) go in; what may be shown now comes out, and how long until the rest may follow.
    take(dots, ref, now) { want = { dots, ref }; if (!seen || seen.length !== dots.length) { seen = new Uint8Array(dots.length); since = new Float64Array(dots.length).fill(-1e9); for (let i = 0; i < dots.length; i++) seen[i] = dots[i] | ref[i] << 1; } return this.next(now); },
    next(now) {
      if (!want) return null; const n = seen.length, dots = new Uint8Array(n), ref = new Uint8Array(n); let wait = Infinity;
      for (let i = 0; i < n; i++) { const w = want.dots[i] | want.ref[i] << 1; if (w !== seen[i]) { const left = since[i] + REST - now; if (left <= 0) { seen[i] = w; since[i] = now; } else if (left < wait) wait = left; } dots[i] = seen[i] & 1; ref[i] = seen[i] >> 1; }
      return { dots, ref, wait };
    },
  };
}
