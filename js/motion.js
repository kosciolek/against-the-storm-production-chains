// One clock for everything that moves. What starts together stays together, so a card, its lines and the view never drift apart.

const MS = 220;
const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

const ease = (t) => 0.5 - Math.cos(Math.PI * t) / 2;
export const mix = (from, to, e) => { // this runs thousands of times for every frame
  const at = {};
  for (const key in to) at[key] = from[key] + (to[key] - from[key]) * e;
  return at;
};
/** How far `t` is through the part of the way from `start` to `end`. */
export const during = (t, start, end) => Math.min(1, Math.max(0, (t - start) / (end - start)));

/** Calls `frame(eased, time)` for every frame from (0, 0) to (1, 1), the first time at once. */
export function animate(frame) {
  if (still?.matches) { frame(1, 1); return { stop() {} }; }
  let start;
  let id = requestAnimationFrame(function tick(now) {
    start ??= now;
    const t = Math.min(1, (now - start) / MS);
    if (t < 1) id = requestAnimationFrame(tick);
    frame(ease(t), t);
  });
  frame(0, 0);
  return { stop: () => cancelAnimationFrame(id) };
}
