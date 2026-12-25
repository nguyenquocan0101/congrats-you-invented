// Timing helpers: turn a time in seconds into a progress value and shape it.

/** Keep `x` between `lo` and `hi`. */
export const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

/** Progress of second `t` through the interval `from`…`to` (seconds): 0 before it, 1 after it. */
export const span = (t, from, to) => clamp((t - from) / (to - from));

/** The value between `a` and `b` at `k` (0 gives `a`, 1 gives `b`; `k` is not clamped). */
export const lerp = (a, b, k) => a + (b - a) * k;

/** Slow start, slow end. `x` is a progress 0…1, usually from `span`. */
export const smooth = (x) => {
  x = clamp(x);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/** Fast start, slow end: things that arrive. */
export const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);

/** Slow start, fast end: things that leave or fall. */
export const easeIn = (x) => {
  x = clamp(x);
  return x * x;
};

/** Goes about 10 % past 1, then settles on 1: things that pop into the picture. */
export const pop = (x) => {
  x = clamp(x);
  return 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2);
};

/**
 * 0…1…0, for something that is there only for a while: rises within `fade` seconds after `start` and falls within
 * `fade` seconds after `end`.
 */
export const during = (t, start, end, fade = 0.3) =>
  smooth(span(t, start, start + fade)) * (1 - smooth(span(t, end, end + fade)));

/**
 * A repeatable random generator. Use it instead of Math.random(), which would give every frame, and every
 * process that renders a part of the film, another picture.
 * @param {number} seed any whole number
 * @returns {() => number} each call gives the next number, 0…1
 */
export const random = (seed) => {
  let state = (seed * 48271 + 11) % 2147483647;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
};

/**
 * A smooth curve through all keys `[t, ...values]`: cubic Hermite with limited slopes (monotone), so it never
 * goes past a key and comes back. Before the first and after the last key it stands still.
 * @returns {(t: number) => Float64Array} the values at second t; the array is reused by the next call
 */
export function smoothPath(keys) {
  if (keys.length === 1) return () => Float64Array.from(keys[0].slice(1));
  const size = keys[0].length - 1;
  const last = keys.length - 1;
  const slopes = keys.map(() => new Float64Array(size));
  for (let i = 1; i < last; i++) {
    const [before, here, after] = [keys[i - 1], keys[i], keys[i + 1]];
    for (let j = 0; j < size; j++) {
      const a = (here[j + 1] - before[j + 1]) / (here[0] - before[0]);
      const b = (after[j + 1] - here[j + 1]) / (after[0] - here[0]);
      slopes[i][j] = a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    }
  }

  const result = new Float64Array(size);
  return (t) => {
    let i = 0;
    while (i < last - 1 && t >= keys[i + 1][0]) i++;
    const a = keys[i];
    const b = keys[i + 1];
    const length = b[0] - a[0];
    const u = clamp((t - a[0]) / length);
    const u2 = u * u;
    const u3 = u2 * u;
    for (let j = 0; j < size; j++) {
      result[j] =
        (2 * u3 - 3 * u2 + 1) * a[j + 1] +
        (u3 - 2 * u2 + u) * length * slopes[i][j] +
        (-2 * u3 + 3 * u2) * b[j + 1] +
        (u3 - u2) * length * slopes[i + 1][j];
    }
    return result;
  };
}
