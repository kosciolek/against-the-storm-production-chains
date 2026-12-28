// Left panel: browse and search goods, buildings and species.

import { CATEGORY, esc, icon, link, src } from './html.js';

const TABS = { good: 'Goods', building: 'Buildings', species: 'Species' };
const GROUPS = ['Resource Gathering', 'Food Production', 'Industry', 'City Buildings'];

export function createCodex({ model, tabs, filters, list, input, onFilter }) {
  let tab = 'good';
  let current = null;
  const active = new Set();

  const entry = (kind, item, label) => `<a class="entry ${kind}" href="${link(kind, item.id)}" data-tip="${kind}:${item.id}" aria-current="${current?.kind === kind && current.id === item.id}">${icon(kind, item.id)}<span>${esc(item.name)}${label ?? ''}</span></a>`;
  const group = (title, kind, items) => (items.length ? `<h3 class="caps">${esc(title)}</h3><div class="pair">${items.map((x) => entry(kind, x)).join('')}</div>` : '');

  function render() {
    tabs.innerHTML = Object.entries(TABS).map(([id, name]) => `<button type="button" class="tab" data-tab="${id}" aria-pressed="${id === tab}"><span class="label">${name}</span></button>`).join('');
    const query = input.value.trim();
    filters.hidden = tab !== 'good' || Boolean(query);
    filters.classList.toggle('any', active.size > 0);
    filters.innerHTML = Object.entries(CATEGORY).map(([id, name]) => `<button type="button" data-filter="${id}" aria-pressed="${active.has(id)}" aria-label="${esc(name)}" title="${esc(name)}"><img src="assets/ui/cat-${id}.webp" alt="" draggable="false"></button>`).join('');
    list.innerHTML = query ? results(query) : { good: goods, building: buildings, species }[tab]();
  }

  function results(query) {
    const found = model.search(query);
    if (!found.length) return `<p class="empty">Nothing is called “${esc(query)}”.</p>`;
    return `<div class="pair" style="margin-top:12px">${found.map((x) => entry(x.kind, x, x.kind === 'good' ? '' : `<span class="label">${x.kind}</span>`)).join('')}</div>`;
  }
  const goods = () => Object.entries(CATEGORY).filter(([id]) => !active.size || active.has(id))
    .map(([id, name]) => group(name, 'good', model.data.goods.filter((g) => g.category === id))).join('');
  const buildings = () => GROUPS.map((g) => group(g, 'building', model.data.buildings.filter((b) => b.group === g))).join('');
  const species = () => model.data.species.map((s) => {
    const wants = s.needs.map((n) => model.needs.get(n)).map((n) => `<img src="${src('good', n.good)}" alt="${esc(n.name)}" title="${esc(n.name)}">`).join('');
    return entry('species', s, `<span class="mini">${wants}</span>`);
  }).join('');

  tabs.addEventListener('click', (e) => {
    const id = e.target.closest('[data-tab]')?.dataset.tab;
    if (!id) return;
    tab = id;
    input.value = '';
    render();
    list.scrollTop = 0;
  });
  filters.addEventListener('click', (e) => {
    const id = e.target.closest('[data-filter]')?.dataset.filter;
    if (!id) return;
    if (!active.delete(id)) active.add(id);
    render();
    onFilter(active);
  });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') list.querySelector('.entry')?.click();
    if (e.key === 'Escape') { input.value = ''; render(); input.blur(); e.stopPropagation(); }
  });

  return {
    filters: active,
    show(focus) {
      if (focus && focus.kind !== current?.kind) tab = focus.kind;
      current = focus;
      render();
      list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    },
  };
}
