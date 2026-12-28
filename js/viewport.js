// Pan and zoom for the stage: drag, wheel, pinch, buttons.

const LIMITS = { min: 0.12, max: 1.8 };

export function createViewport(stage, world, insets) {
  let view = { x: 0, y: 0, k: 1 };
  const pointers = new Map();
  let moved = 0;

  const apply = (glide) => {
    world.classList.toggle('glide', Boolean(glide));
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  };
  const zoomAt = (px, py, factor, glide) => {
    const k = Math.min(LIMITS.max, Math.max(LIMITS.min, view.k * factor));
    view = { k, x: px - ((px - view.x) * k) / view.k, y: py - ((py - view.y) * k) / view.k };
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
      zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, ratio);
    }
    moved += Math.hypot(now.x - last.x, now.y - last.y);
    view.x += (now.x - last.x) / pointers.size;
    view.y += (now.y - last.y) / pointers.size;
    pointers.set(e.pointerId, now);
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
    get dragging() { return pointers.size > 0 && moved > 5; },
    /** The zoom at which `box` just fits. */
    scaleFor(box) { const a = area(); return Math.min(a.w / box.w, a.h / box.h); },
    /** Shows `box` if it fits at a zoom of at least `least`. If not, zooms to `floor` and centres on `anchor`. */
    fit(box, { floor = LIMITS.min, least = floor, ceiling = 1, anchor = { x: box.x + box.w / 2, y: box.y + box.h / 2 }, glide = true } = {}) {
      const a = area();
      const whole = Math.min(a.w / box.w, a.h / box.h);
      const k = Math.min(ceiling, whole >= least ? whole : floor);
      const axis = (start, size, boxStart, boxSize, at) => {
        if (boxSize * k <= size) return start + (size - boxSize * k) / 2 - boxStart * k;
        const wanted = start + size / 2 - at * k;
        return Math.min(start - boxStart * k, Math.max(start + size - (boxStart + boxSize) * k, wanted));
      };
      view = { k, x: axis(a.x, a.w, box.x, box.w, anchor.x), y: axis(a.y, a.h, box.y, box.h, anchor.y) };
      apply(glide);
    },
    /** Moves as little as possible to bring `box` into view. */
    reveal(box) {
      const a = area();
      const nudge = (start, size, from, length) => {
        if (from < start) return start - from;
        if (from + length > start + size) return Math.max(start - from, start + size - from - length);
        return 0;
      };
      view.x += nudge(a.x, a.w, view.x + box.x * view.k, box.w * view.k);
      view.y += nudge(a.y, a.h, view.y + box.y * view.k, box.h * view.k);
      apply(true);
    },
    zoom(factor) { const a = area(); zoomAt(a.x + a.w / 2, a.y + a.h / 2, factor, true); },
  };
}
