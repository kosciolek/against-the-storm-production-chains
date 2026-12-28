// Right panel: everything about the focused good, building or species, in the game's recipe rows.

import { CATEGORY, KIND, chances, clock, esc, icon, link, perMinute, percent, range, src, stars } from './html.js';

const GIVES = { camp: 'Gathers', farm: 'Grows', mine: 'Mines', water: 'Collects' };

export function createDetails({ model, body }) {
  const picks = new Map(); // "good/slot" -> which alternative its swap slot currently shows
  const name = (id) => esc(model.goods.get(id).name);
  const goodLink = (id) => `<a class="inline" href="${link('good', id)}" data-tip="good:${id}"><img src="${src('good', id)}" alt="">${name(id)}</a>`;
  const chip = (kind, item, label = item.name) => `<a class="chip" href="${link(kind, item.id)}" data-tip="${kind}:${item.id}">${icon(kind, item.id)}<span>${esc(label)}</span></a>`;
  const section = (title, html, note) => (html ? `<section class="frame section"><h3 class="caps">${title}</h3>${note ? `<p>${note}</p>` : ''}${html}</section>` : '');
  const about = (kind, item, label, text) => `<div class="about"><div class="frame wood" style="--s:86px">${icon(kind, item.id)}</div><div><h2 class="caps">${esc(item.name)}</h2><div class="label">${esc(label)}</div>${text ? `<p>${esc(text)}</p>` : ''}</div></div>`;
  const facts = (list) => (list.some(Boolean) ? `<dl class="facts">${list.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : '');

  function slot(good, index, amounts) {
    const options = Object.keys(amounts);
    if (options.length === 1) return `<a class="slot" href="${link('good', options[0])}" data-tip="good:${options[0]}" aria-label="${amounts[options[0]]} ${name(options[0])}">${icon('good', options[0], amounts[options[0]])}</a>`;
    const shown = picks.get(`${good}/${index}`) ?? options[0];
    const all = options.map((x) => `${amounts[x]}.${x}`).join(',');
    return `<button type="button" class="slot swap" data-swap="${good}/${index}/${options.join(',')}" data-tip="slot:${all}" aria-label="Any one of ${options.map((x) => `${amounts[x]} ${name(x)}`).join(', ')}. Show the next one.">${icon('good', shown, amounts[shown])}</button>`;
  }

  function recipeRow(good, maker, title) {
    const slots = maker.amounts.map((a, i) => slot(good, i, a));
    const empty = '<span class="slot none"></span><i></i>'.repeat(3 - slots.length);
    return `<article class="frame recipe"><header>${title}<span class="time">${clock(maker.time)}</span>${stars(maker.stars)}</header>
      <div class="slots">${empty}${slots.join('<i>+</i>')}<i>=</i></div>
      <a class="product" href="${link('good', good)}" data-tip="good:${good}" aria-label="${maker.amount} ${name(good)}">${icon('good', good, maker.amount)}</a>
      <div class="rate"><b>${perMinute(maker.amount, maker.time)}</b><span class="label">per minute</span></div></article>`;
  }

  /** Camps, farms, mines and rain collectors: no ingredients. */
  function yieldCard(recipe, title, showGood) {
    const bits = recipe.plant != null
      ? [`per field`, `${recipe.plant} s to plant`, `${recipe.harvest} s to harvest`]
      : [`every ${recipe.time} s`, recipe.most && `${recipe.most} from ${esc(recipe.mostFrom)}`, recipe.note && esc(recipe.note), ...(recipe.extra ?? []).map((x) => `${percent(x.chance)} chance of ${name(x.good)}`)];
    return `<article class="frame leather"><header>${title}${stars(recipe.stars)}</header><div class="yield">${showGood ? `<a href="${link('good', recipe.good)}" data-tip="good:${recipe.good}" aria-label="${range(recipe.amount, recipe.most)} ${name(recipe.good)}">${icon('good', recipe.good, range(recipe.amount, recipe.most))}</a>` : icon('good', recipe.good, range(recipe.amount, recipe.most))}<span>${bits.filter(Boolean).join('<br>')}</span></div></article>`;
  }
  const buildingTitle = (b) => `<a href="${link('building', b.id)}" data-tip="building:${b.id}">${esc(b.name)}</a>`;
  const RATE_NOTE = 'Rates are for one worker, before carrying time and bonuses.';

  function good(id) {
    const item = model.goods.get(id);
    const recipe = model.recipe(id);
    const made = recipe?.makers.map((m) => recipeRow(id, m, `<a href="${link('building', m.building.id)}" data-tip="building:${m.building.id}"><img src="${src('building', m.building.id)}" alt="">${esc(m.building.name)}</a>`)).join('');
    const wanted = model.wantedBy(id);
    const found = model.foundIn(id);
    return about('good', item, CATEGORY[item.category], item.text)
      + facts([item.burn && ['Fuel', `Burns for ${item.burn} s in a Hearth`]])
      + section('Made in', made, RATE_NOTE)
      + section('Gathered in', model.sources(id).length && `<div class="grid">${model.sources(id).map((s) => yieldCard(s.recipe, buildingTitle(s.building))).join('')}</div>`)
      + section('Found in', found.length && `<ul class="found">${found.map((d) => `<li><button type="button" data-tip="place:${id}:${d.id}">${esc(d.name)}<span>${chances(d)}</span></button></li>`).join('')}</ul>`)
      + wanted.map((w) => section(w.need.service ? `Wanted for ${esc(w.need.name)}` : 'Wanted by',
        `<div class="chips">${w.species.map((s) => chip('species', s)).join('')}</div>${w.buildings.length ? `<p style="margin:14px 0 10px;text-align:center" class="label">Served in</p><div class="chips">${w.buildings.map((b) => chip('building', b)).join('')}</div>` : ''}`)).join('');
  }

  function building(id) {
    const b = model.buildings.get(id);
    const crafted = b.recipes.filter((r) => r.slots).map((r) => {
      const maker = model.recipe(r.good).makers.find((m) => m.building.id === id);
      return recipeRow(r.good, maker, `<a href="${link('good', r.good)}" data-tip="good:${r.good}">${name(r.good)}</a>`);
    }).join('');
    const raw = b.recipes.filter((r) => !r.slots && !r.need).map((r) => yieldCard(r, `<a href="${link('good', r.good)}">${name(r.good)}</a>`, true)).join('');
    const services = b.recipes.filter((r) => r.need).map((r) => {
      const need = model.needs.get(r.need);
      return `<article class="frame leather"><header><a href="${link('good', r.good)}">${esc(need.name)}</a>${stars(r.stars)}</header><div class="yield"><a href="${link('good', r.good)}" data-tip="good:${r.good}" aria-label="${name(r.good)}">${icon('good', r.good)}</a><span class="eq">=</span>${icon('need', need.id)}</div></article>`;
    }).join('');
    /** Species with a specialization for this building: some of them work better here, others only like it here. */
    const experts = (comfort, note) => {
      const list = model.data.species.filter((s) => s.specializations.some((t) => b.tags?.includes(t) && model.data.comfort.includes(t) === comfort));
      return list.length && [comfort ? 'Comfortable' : 'Proficient', `${list.map((s) => `<a class="inline" href="${link('species', s.id)}" data-tip="species:${s.id}"><img src="${src('species', s.id)}" alt="">${esc(s.name)}</a>`).join('')}<span class="note">${note}</span>`];
    };
    return about('building', b, KIND[b.kind], b.dlc && `Needs the ${b.dlc} expansion.`)
      + facts([
        ['Cost', b.cost.map((c) => `<a class="inline" href="${link('good', c.good)}" data-tip="good:${c.good}">${c.amount} <img src="${src('good', c.good)}" alt="">${name(c.good)}</a>`).join('') || 'Free'],
        ['Workers', b.workers],
        b.engineWater && ['Rain engine', goodLink(b.engineWater)],
        experts(false, '10% chance of double yield'),
        experts(true, '+5 Resolve'),
      ])
      + section('Recipes', crafted, RATE_NOTE)
      + section(GIVES[b.kind], raw && `<div class="grid">${raw}</div>`)
      + section('Services', services && `<div class="grid">${services}</div>`);
  }

  function species(id) {
    const s = model.species.get(id);
    const needs = s.needs.map((n) => model.needs.get(n));
    const goods = (list) => `<div class="chips">${list.map((n) => chip('good', model.goods.get(n.good))).join('')}</div>`;
    const services = needs.filter((n) => n.service).map((n) => `<article class="frame leather"><header><a href="${link('good', n.good)}">${esc(n.name)}</a></header><div class="yield"><a href="${link('good', n.good)}" data-tip="good:${n.good}" aria-label="${name(n.good)}">${icon('good', n.good)}</a><span class="places">${model.wantedBy(n.good).flatMap((w) => w.buildings).map((b) => `<a href="${link('building', b.id)}" data-tip="building:${b.id}">${esc(b.name)}</a>`).join(', ')}</span></div></article>`).join('');
    return about('species', s, 'Species', [s.note, s.dlc && `Needs the ${s.dlc} expansion.`].filter(Boolean).join(' '))
      + facts([['Specializations', esc(s.specializations.map((t) => `${t} (${model.data.comfort.includes(t) ? 'comfortable' : 'proficient'})`).join(', '))]])
      + section('Food', goods(needs.filter((n) => !n.service && model.goods.get(n.good).category === 'food')))
      + section('Clothing', goods(needs.filter((n) => !n.service && model.goods.get(n.good).category !== 'food')))
      + section('Services', services && `<div class="grid">${services}</div>`)
      + s.specializations.map((t) => {
        const list = model.data.buildings.filter((b) => b.tags?.includes(t)).map((b) => chip('building', b)).join('');
        return section(`${esc(t)} buildings`, list && `<div class="chips">${list}</div>`);
      }).join('');
  }

  let shown = null;
  const render = () => { body.innerHTML = { good, building, species }[shown.kind](shown.id); };
  body.addEventListener('click', (e) => {
    const swap = e.target.closest('[data-swap]')?.dataset.swap;
    if (!swap) return;
    const [good_, index, options] = swap.split('/');
    const list = options.split(',');
    const key = `${good_}/${index}`;
    picks.set(key, list[(list.indexOf(picks.get(key) ?? list[0]) + 1) % list.length]);
    // Change the slots in place: rebuilding the panel would drop the popup under the mouse.
    for (const el of body.querySelectorAll(`[data-swap="${CSS.escape(swap)}"]`)) {
      const amounts = el.dataset.tip.slice('slot:'.length).split(',').map((x) => x.split('.'));
      el.querySelector('img').src = src('good', picks.get(key));
      el.querySelector('b').textContent = amounts.find(([, id]) => id === picks.get(key))[0];
    }
  });
  return { show(focus) { shown = focus; render(); body.scrollTop = 0; } };
}
