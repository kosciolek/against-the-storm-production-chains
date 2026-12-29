// One tooltip for every element with data-tip="kind:id[:id]".

import { CATEGORY, KIND, chances, clock, esc, ingredients, makersLabel, percent, range, src, stars, versus } from './html.js';

export function createTooltip({ model, el, viewport, preview }) {
  let target = null;
  let quiet = null; // where the mouse was when the tree moved below it: no popup until it moves away
  const line = (kind, id, text, after = '') => `<li><img src="${src(kind, id)}" alt=""><span>${text}</span>${after}</li>`;
  const goodName = (id) => esc(model.goods.get(id).name);

  const content = {
    node: (...key) => preview(key.join(':')), // keys contain colons
    good(id) {
      const good = model.goods.get(id);
      const recipe = model.recipe(id);
      const raw = model.isRaw(id);
      const how = [raw && 'Gathered'];
      if (recipe) how.push(`${raw ? 'Or made' : 'Made'} in ${makersLabel(model, id)}`);
      const found = raw ? [] : model.foundIn(id);
      if (found.length) how.push(`Or found: ${found.map((d) => `${esc(d.name)} (${chances(d)})`).join(', ')}`);
      const uses = model.uses(id).length;
      return `<h3 class="caps">${esc(good.name)}</h3><div class="label">${CATEGORY[good.category]}</div><p>${esc(good.text)}</p><ul>${how.filter(Boolean).map((x) => `<li>${x}</li>`).join('')}${uses ? `<li>Used in ${uses} ${uses === 1 ? 'recipe' : 'recipes'}</li>` : ''}</ul>`;
    },
    building(id) {
      const b = model.buildings.get(id);
      const items = b.recipes.map((r) => line('good', r.good, r.need ? `${esc(model.needs.get(r.need).name)}` : `${goodName(r.good)}${r.note ? ` (${esc(r.note)})` : ''}`, stars(r.stars)));
      return `<h3 class="caps">${esc(b.name)}</h3><div class="label">${KIND[b.kind]}</div><ul>${items.join('')}</ul>`;
    },
    species(id) {
      const s = model.species.get(id);
      return `<h3 class="caps">${esc(s.name)}</h3><div class="label">Wants</div><ul>${s.needs.map((n) => model.needs.get(n)).map((n) => line('good', n.good, n.service ? `${esc(n.name)} (${goodName(n.good)})` : esc(n.name))).join('')}</ul>`;
    },
    place(good, id) {
      const place = model.foundIn(good).find((x) => x.id === id);
      const versions = place.versions.map(({ size, by, drops }) => `<div class="label version">${size ? `${size}: ` : ''}${by.map((b) => esc(model.buildings.get(b).name)).join(' or ')}</div>
        <ul>${drops.map((x) => line('good', x.good, `${x.amount > 1 ? `${x.amount} ` : ''}${goodName(x.good)}`, `<b>${percent(x.chance)}</b>`)).join('')}</ul>`);
      const amounts = place.versions.map((v) => v.amount);
      const most = Math.max(...amounts);
      return `<h3 class="caps">${esc(place.name)}</h3><p>Each harvest gives ${most > 1 ? `${range(Math.min(...amounts), most)} ` : ''}${goodName(place.good)}${place.versions.some((v) => v.drops.length) ? ', plus' : ''}:</p>${versions.join('')}`;
    },
    maker(good, id) {
      const { makers, slots } = model.recipe(good);
      const m = makers.find((x) => x.building.id === id);
      return `<h3 class="caps">${esc(m.building.name)}</h3><div class="label">${m.amount} ${goodName(good)} in ${clock(m.time)}${versus(makers, m, (x) => x.amount, true)}</div>${stars(m.stars)}${ingredients(model, slots, (i, x) => m.amounts[i][x], (i, x) => versus(makers, m, (other) => other.amounts[i][x]))}`;
    },
    slot(all) {
      return `<h3 class="caps">Any one of</h3><ul>${all.split(',').map((x) => x.split('.')).map(([n, id]) => line('good', id, `${n} ${goodName(id)}`)).join('')}</ul>`;
    },
  };

  const place = (rect) => {
    el.style.left = el.style.top = '0'; // near the right edge it would be measured too narrow
    const { offsetWidth: w, offsetHeight: h } = el;
    const room = { right: innerWidth - rect.right, left: rect.left };
    const x = room.right > w + 24 ? rect.right + 16 : room.left > w + 24 ? rect.left - w - 16 : Math.max(10, (innerWidth - w) / 2);
    const beside = room.right > w + 24 || room.left > w + 24;
    const y = beside ? rect.top + rect.height / 2 - h / 2 : rect.top - h - 14 > 8 ? rect.top - h - 14 : rect.bottom + 14;
    el.style.left = `${x}px`;
    el.style.top = `${Math.min(innerHeight - h - 12, Math.max(12, y))}px`;
  };
  const hide = () => { target = null; el.hidden = true; };
  const show = (next) => {
    if (next === target) return;
    if (!next || viewport.dragging) return hide();
    const [kind, ...args] = next.dataset.tip.split(':');
    const html = content[kind](...args);
    if (!html) return hide();
    target = next;
    el.innerHTML = html;
    el.classList.toggle('preview', kind === 'node');
    el.hidden = false;
    place(next.getBoundingClientRect());
  };
  document.addEventListener('pointermove', (e) => {
    if (viewport.dragging && target) hide(); // the tree moves away with what the popup is about
    if (!quiet || e.pointerType !== 'mouse' || Math.hypot(e.clientX - quiet.x, e.clientY - quiet.y) < 8) return;
    quiet = null;
    show(e.target.closest?.('[data-tip]'));
  });
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && !quiet) show(e.target.closest?.('[data-tip]')); });
  document.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) show(e.target.closest('[data-tip]')); });
  document.addEventListener('focusout', (e) => { if (target?.contains(e.target) && !target.matches(':hover')) hide(); });
  // The places in the panel and the buildings in the tree lead nowhere, so a tap opens their popup.
  document.addEventListener('click', (e) => { const el = e.target.closest?.('button:is([data-tip^="place:"], [data-tip^="maker:"])'); if (el) show(el); });
  // Buttons act in place, so their popup stays; links lead elsewhere and the stage starts to move.
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('button[data-tip]')) hide(); }, { capture: true, passive: true });
  for (const type of ['wheel', 'scroll']) document.addEventListener(type, hide, { capture: true, passive: true });
  return {
    hide,
    /** Hides the popup after a click that moves the tree. */
    hush(e) { hide(); quiet = { x: e.clientX, y: e.clientY }; },
  };
}
