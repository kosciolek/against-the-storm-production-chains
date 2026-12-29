// Pan and zoom for the stage: drag, wheel, pinch.

const LIMITS = { min: 0.12, max: 1.8 };

import { animate } from './motion.js';

export function createViewport(stage, world, insets) {
  let view = { x: 0, y: 0, k: 1 }; // where the view is, or is on its way to
  let gap = { x: 0, y: 0, k: 0 }; // how far it was from there when it set off
  let left = 0; // and how much of that is left
  let motion;
  let size; // of the stage, which is as large as the window
  const measure = () => { size = { w: stage.clientWidth, h: stage.clientHeight }; };
  measure();
  window.addEventListener('resize', measure);
  const pointers = new Map();
  let moved = 0;
  let touched = false; // whether the view was changed since the last fit

  const shown = () => ({ x: view.x + gap.x * left, y: view.y + gap.y * left, k: view.k + gap.k * left });
  const paint = () => { const { x, y, k } = shown(); world.style.transform = `translate(${x}px, ${y}px) scale(${k})`; };
  const go = (to, glide) => {
    const from = shown();
    motion?.stop();
    view = to;
    gap = { x: from.x - to.x, y: from.y - to.y, k: from.k - to.k };
    left = 0;
    if (glide) motion = animate((e) => { left = 1 - e; paint(); }, glide === true ? undefined : glide);
    else paint();
  };
  const zoomAt = (px, py, factor) => {
    const k = Math.min(LIMITS.max, Math.max(Math.min(LIMITS.min, view.k), view.k * factor)); // a very big tree may start below the limit
    const by = k / view.k;
    const to = { k, x: px - (px - view.x) * by, y: py - (py - view.y) * by };
    touched = true;
    view = to; // a view that still glides goes on doing so
    gap = { x: gap.x * by, y: gap.y * by, k: gap.k * by };
    paint();
  };
  const area = () => {
    const i = insets();
    return { x: i.left, y: i.top, w: stage.clientWidth - i.left - i.right, h: stage.clientHeight - i.top - i.bottom };
  };

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0014)));
  }, { passive: false });
  stage.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    if (!pointers.size) moved = 0;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  window.addEventListener('pointermove', (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const now = { x: e.clientX, y: e.clientY };
    if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
      const ratio = Math.hypot(now.x - other.x, now.y - other.y) / (Math.hypot(last.x - other.x, last.y - other.y) || 1);
      zoomAt((last.x + other.x) / 2, (last.y + other.y) / 2, ratio); // around the old middle, which then moves
    }
    moved += Math.hypot(now.x - last.x, now.y - last.y);
    view.x += (now.x - last.x) / pointers.size;
    view.y += (now.y - last.y) / pointers.size;
    pointers.set(e.pointerId, now);
    touched = true;
    if (moved > 5) stage.classList.add('dragging');
    paint();
  });
  const release = (e) => { pointers.delete(e.pointerId); if (!pointers.size) stage.classList.remove('dragging'); };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  // A drag that ends on a good must not open it.
  stage.addEventListener('click', (e) => { if (moved > 5 && e.detail) { e.preventDefault(); e.stopPropagation(); moved = 0; } }, true);
  stage.addEventListener('dragstart', (e) => e.preventDefault());

  return {
    /** Whether the stage is held. */
    get dragging() { return pointers.size > 0; },
    get touched() { return touched; },
    /** The part of the tree that is on the screen right now. */
    get window() { const { x, y, k } = shown(); return { x: -x / k, y: -y / k, w: size.w / k, h: size.h / k }; },
    /** Where an element is in the tree, even while the view still glides. */
    spot(el) {
      const [r, origin] = [el.getBoundingClientRect(), world.getBoundingClientRect()];
      const { a: k } = new DOMMatrix(getComputedStyle(world).transform);
      return { x: (r.x - origin.x) / k, y: (r.y - origin.y) / k, w: r.width / k, h: r.height / k };
    },
    /** Whether any of `box` is in view. */
    sees(box) { const a = area(); return view.x + (box.x + box.w) * view.k > a.x && view.x + box.x * view.k < a.x + a.w && view.y + (box.y + box.h) * view.k > a.y && view.y + box.y * view.k < a.y + a.h; },
    /** The zoom at which `box` just fits. */
    scaleFor(box) { const a = area(); return Math.min(a.w / box.w, a.h / box.h); },
    /** Shows `box` if it fits at a zoom of at least `least`. If not, zooms to `floor` and centres on it. */
    fit(box, { floor = 0, least = floor, ceiling = 1, glide = true } = {}) {
      const a = area();
      const whole = Math.min(a.w / box.w, a.h / box.h);
      const k = Math.min(ceiling, whole >= least ? whole : floor);
      touched = false;
      go({ k, x: a.x + a.w / 2 - (box.x + box.w / 2) * k, y: a.y + a.h / 2 - (box.y + box.h / 2) * k }, glide);
    },
    /** What is in the middle of the visible part of the stage, and the zoom: the same view for any size of the window. */
    get place() { const a = area(); return { x: (a.x + a.w / 2 - view.x) / view.k, y: (a.y + a.h / 2 - view.y) / view.k, k: view.k }; },
    /** Goes back to a `place`. */
    put({ x, y, k: zoom }) {
      const a = area();
      const k = Math.min(LIMITS.max, zoom);
      touched = true;
      go({ k, x: a.x + a.w / 2 - x * k, y: a.y + a.h / 2 - y * k }, false);
    },
    /** Keeps what moves by `x` and `y` in the tree within `ms` milliseconds at its place on the screen, in every frame. */
    hold({ x, y }, ms) {
      const at = shown(); // not `view`: a click may come while everything still moves
      touched = true;
      go({ k: at.k, x: at.x - x * at.k, y: at.y - y * at.k }, ms);
    },
    /** Moves as little as possible to show `box`. */
    reveal(box) {
      const a = area();
      const nudge = (start, size, first, length) => { // the smallest move that shows all of it, or fills the view with it
        const [one, two] = [start - first, start + size - first - length];
        return Math.min(Math.max(one, two), Math.max(Math.min(one, two), 0));
      };
      touched = true;
      go({ ...view, x: view.x + nudge(a.x, a.w, view.x + box.x * view.k, box.w * view.k), y: view.y + nudge(a.y, a.h, view.y + box.y * view.k, box.h * view.k) }, true);
    },
  };
}
