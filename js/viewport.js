// Pan and zoom for the stage: drag, wheel, pinch, buttons.

const LIMITS = { min: 0.12, max: 1.8 };

export function createViewport(stage, world, insets) {
  let view = { x: 0, y: 0, k: 1 };
  const pointers = new Map();
  let moved = 0;
  let touched = false; // whether the view was changed since the last fit

  const apply = (glide) => {
    world.classList.toggle('glide', Boolean(glide));
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  };
  const zoomAt = (px, py, factor, glide) => {
    const k = Math.min(LIMITS.max, Math.max(Math.min(LIMITS.min, view.k), view.k * factor)); // a very big tree may start below the limit
    view = { k, x: px - ((px - view.x) * k) / view.k, y: py - ((py - view.y) * k) / view.k };
    touched = true;
    apply(glide);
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
    apply();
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
    get now() { return { ...view, touched }; },
    /** Goes back to what `now` was. */
    restore({ touched: before, ...then }) { view = then; touched = before; apply(true); },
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
      view = { k, x: a.x + a.w / 2 - (box.x + box.w / 2) * k, y: a.y + a.h / 2 - (box.y + box.h / 2) * k };
      touched = false;
      apply(glide);
    },
    /** Keeps a part of the tree that moved from `from` to `to` where it was on the screen. Then moves as little as possible to show `box`, but never so far that `to` leaves the view. */
    follow(from, to, box) {
      const a = area();
      const nudge = (start, size, first, length) => { // the smallest move that shows all of it, or fills the view with it
        const [one, two] = [start - first, start + size - first - length];
        return Math.min(Math.max(one, two), Math.max(Math.min(one, two), 0));
      };
      view.x += (from.x - to.x) * view.k;
      view.y += (from.y - to.y) * view.k;
      for (const b of [box, to]) {
        view.x += nudge(a.x, a.w, view.x + b.x * view.k, b.w * view.k);
        view.y += nudge(a.y, a.h, view.y + b.y * view.k, b.h * view.k);
      }
      touched = true;
      apply(true);
    },
    zoom(factor) { const a = area(); zoomAt(a.x + a.w / 2, a.y + a.h / 2, factor, true); },
  };
}
