// Left panel: browse and search goods, buildings and species.

import { CATEGORY, esc, icon, link, src } from './html.js';

const TABS = { good: 'Goods', building: 'Buildings', species: 'Species' };
const GROUPS = ['Resource Gathering', 'Food Production', 'Industry', 'City Buildings'];

export function createCodex({ model, tabs, list, input }) {
  let tab = 'good';
  let current = null;

  const entry = (kind, item, label) => `<a class="entry ${kind}" href="${link(kind, item.id)}" data-tip="${kind}:${item.id}" aria-current="${current?.kind === kind && current.id === item.id}">${icon(kind, item.id)}<span>${esc(item.name)}${label ?? ''}</span></a>`;
  const group = (title, kind, items) => (items.length ? `<h3 class="caps">${esc(title)}</h3><div class="pair">${items.map((x) => entry(kind, x)).join('')}</div>` : '');

  tabs.innerHTML = Object.entries(TABS).map(([id, name]) => `<button type="button" class="tab" data-tab="${id}"><span class="label">${name}</span></button>`).join('');

  function render() {
    for (const el of tabs.children) el.setAttribute('aria-pressed', el.dataset.tab === tab);
    const query = input.value.trim();
    const focused = list.contains(document.activeElement) && document.activeElement.getAttribute('href');
    list.innerHTML = query ? results(query) : { good: goods, building: buildings, species }[tab]();
    if (focused) list.querySelector(`[href="${focused}"]`)?.focus({ preventScroll: true });
  }

  /** The entry one arrow key away from `from`: left and right follow the order, up and down the columns. */
  function neighbour(from, key) {
    const all = [...list.querySelectorAll('.entry')];
    if (key === 'ArrowLeft' || key === 'ArrowRight') return all[all.indexOf(from) + (key === 'ArrowRight' ? 1 : -1)];
    const a = from.getBoundingClientRect();
    const away = (x) => (key === 'ArrowDown' ? x.top - a.bottom : a.top - x.bottom);
    return all.map((el) => ({ el, box: el.getBoundingClientRect() })).filter(({ box }) => away(box) > -4)
      .sort((x, y) => away(x.box) + Math.abs(x.box.left - a.left) / 20 - away(y.box) - Math.abs(y.box.left - a.left) / 20)[0]?.el;
  }
  function go(entry) {
    entry?.focus({ preventScroll: true });
    entry?.scrollIntoView({ block: 'nearest' });
  }

  function results(query) {
    const found = model.search(query);
    if (!found.length) return `<p class="empty">Nothing is called “${esc(query)}”.</p>`;
    return `<div class="pair" style="margin-top:12px">${found.map((x) => entry(x.kind, x, x.kind === 'good' ? '' : `<span class="label">${x.kind}</span>`)).join('')}</div>`;
  }
  const goods = () => Object.entries(CATEGORY)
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
  input.addEventListener('input', (e) => {
    render();
    if (e.inputType?.startsWith('delete')) return; // still changing the query
    const found = input.value.trim() ? list.querySelectorAll('.entry') : [];
    if (found.length === 1 && found[0].getAttribute('aria-current') !== 'true') found[0].click(); // the only match opens by itself
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) list.querySelector('.entry')?.click();
    if (e.key === 'ArrowDown') { e.preventDefault(); go(list.querySelector('.entry')); }
    if (e.key === 'Escape') { input.value = ''; render(); input.blur(); e.stopPropagation(); }
  });

  list.addEventListener('keydown', (e) => {
    const from = e.target.closest('.entry');
    if (!from || !/^Arrow/.test(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const next = neighbour(from, e.key);
    if (next) go(next);
    else if (e.key === 'ArrowUp') input.focus();
  });

  return {
    show(focus) {
      if (focus.kind !== current?.kind) tab = focus.kind;
      current = focus;
      render();
      list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    },
  };
}
