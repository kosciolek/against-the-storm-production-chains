// Draws the tree around a focus into #nodes and #edges.

import { COLORS } from './colors.js';
import { carries, nodeOf, ports, SIZE } from './layout.js';
import { animate, during, mix, pace } from './motion.js';
import { chances, clock, esc, icon, link, range, src, stars } from './html.js';

const color = (good) => (good ? ` style="--good:${COLORS[good]}"` : '');

const SLIDE = 28; // how far new nodes slide out from the node they belong to
const SVG = 'http://www.w3.org/2000/svg';

export function createGraph({ model, nodes, edges, viewport }) {
  edges.innerHTML = '<g class="backs"></g><g></g>'; // the outlines go below all lines, as one shape, so that lines meet without seams
  const [backs, fronts] = edges.children;
  // What is drawn: key -> { node, at, alpha }, with the way it is going as { from, to, start, end }, and `gone` if it is on its way out.
  const cards = new Map(); // also has `el`, and `cut` while the node it is in grows or shrinks around it
  const wires = new Map(); // also has `line` and `back`
  let places = new Map(); // node -> where its backdrop is right now
  let shown = new Map(); // node -> its stacks
  let motion;

  /**
   * Draws a tree. Everything moves from where it is to its new place, unless it is a `fresh` page.
   * If a node collapses or expands, its backdrop changes its height and shows as much of the content as fits.
   * What belongs to other new nodes comes out of the nearest node that was there before, and goes back the same way.
   * Returns how far the node `hold` moves, so that the view can move against it, and how long the change takes.
   */
  function showTree(layout, { fresh = false, hold } = {}) {
    motion?.stop();
    shown = new Map(layout.groups.map(({ key, stacks }) => [key.split('|')[0], stacks]));
    if (fresh) {
      for (const all of [cards, wires]) { for (const item of all.values()) remove(item); all.clear(); }
      places = new Map();
    }
    const before = places;
    const after = layout.places;
    const shift = (node, from, to) => { // the way of the nearest node that is there both before and after
      let at = node;
      while (at !== 'center' && !(before.has(at) && after.has(at))) at = nodeOf(at);
      const [a, b] = [from.get(at), to.get(at)];
      return a && b ? { x: b.x - a.x, y: b.y - a.y } : { x: 0, y: 0 };
    };
    const slide = (node) => (fresh || (before.has(node) && after.has(node)) ? 0 : node.startsWith('up') ? SLIDE : -SLIDE);
    const moved = (at, { x, y }, dx) => ({ ...at, x: at.x + x + dx, y: at.y + y });

    const seen = new Set();
    const put = (key, node, className, html, { x, y, w, h }, free = false) => { // `free`: not inside its node, but beside it
      const to = { x, y, w, h };
      let card = cards.get(key);
      if (!card) {
        const el = document.createElement('div');
        nodes.append(el);
        card = { el, at: moved(to, shift(node, after, before), slide(node)), alpha: 0, free, cut: !free && !fresh && before.has(node) };
        cards.set(key, card);
      }
      const { el } = card;
      el.className = `node ${className}`;
      if (card.html !== html) { el.innerHTML = html; card.html = html; }
      Object.assign(card, { node, to, end: 1, gone: false });
      el.inert = false;
      seen.add(key);
      return el;
    };
    drawCards(layout, put);
    for (const [key, card] of cards) {
      if (seen.has(key)) continue;
      const stays = !card.free && after.has(card.node);
      Object.assign(card, { to: moved(card.at, shift(card.node, before, after), slide(card.node)), end: 0, gone: true, cut: stays });
      card.el.inert = true;
    }

    const lines = new Set();
    for (const { side, key, ...to } of layout.edges) {
      lines.add(key);
      let wire = wires.get(key);
      if (!wire) {
        const [back, line] = [backs, fronts].map((parent) => parent.appendChild(document.createElementNS(SVG, 'path')));
        line.setAttribute('class', 'edge');
        line.dataset.key = key;
        line.style.setProperty('--good', COLORS[carries(key, key)]);
        wire = { key, side, line, back, alpha: 0, at: bent(to, shift(key, after, before), slide(key), slide(nodeOf(key))) };
        wires.set(key, wire);
      }
      Object.assign(wire, { to, end: 1, gone: false });
    }
    for (const [key, wire] of wires) if (!lines.has(key)) Object.assign(wire, { to: bent(wire.at, shift(key, before, after), slide(key), slide(nodeOf(key))), end: 0, gone: true });

    for (const item of [...cards.values(), ...wires.values()]) Object.assign(item, { from: item.at, start: item.alpha });
    const from = new Map([...after].map(([node, at]) => [node, before.get(node) ?? at]));
    const held = hold && before.has(hold) && after.has(hold) ? { x: after.get(hold).x - before.get(hold).x, y: after.get(hold).y - before.get(hold).y } : null;
    const only = (some, others) => { // how high all that is only in `some` is together
      const parts = [...some].map(([node, { y, h }]) => [y + Math.min(h, others.get(node)?.h ?? 0), y + h]).filter(([top, bottom]) => bottom > top);
      return parts.length ? Math.max(...parts.map(([, bottom]) => bottom)) - Math.min(...parts.map(([top]) => top)) : 0;
    };
    const ms = fresh ? undefined : pace(Math.max(only(after, before), only(before, after)));
    motion = animate((e, t) => {
      places = new Map([...after].map(([node, at]) => [node, mix(from.get(node), at, e)]));
      const fade = ({ start, end, gone, cut }) => start + (end - start) * (fresh ? t : gone ? (cut ? during(t, 0.5, 1) : during(t, 0, 0.45)) : cut ? during(t, 0, 0.3) : during(t, 0.2, 0.85));
      const { x, y, w, h } = viewport.window;
      const near = (at) => at.x < x + w + 60 && at.x + at.w > x - 60 && at.y < y + h + 60 && at.y + at.h > y - 60;
      const last = t === 1;
      for (const [key, card] of cards) {
        if (last && card.gone) { remove(card); cards.delete(key); continue; }
        card.at = mix(card.from, card.to, e);
        card.alpha = fade(card);
        if (last || !card.drawn || near(card.at) || near(card.drawn)) drawCard(card, last);
      }
      for (const [key, wire] of wires) {
        if (last && wire.gone) { remove(wire); wires.delete(key); continue; }
        wire.at = mix(wire.from, wire.to, e);
        wire.alpha = fade(wire);
        const box = reach(wire.at);
        if (last || !wire.drawn || near(box) || near(wire.drawn)) { drawWire(wire); wire.drawn = box; }
      }
    }, ms);
    return { held, ms };
  }

  /** A line whose outer end moves with the node it leads to, and whose inner end with the row it starts at. */
  const bent = (at, { x, y }, outer, inner) => ({ x1: at.x1 + x + outer, y1: at.y1 + y, x2: at.x2 + x + inner, y2: at.y2 + y, mid: at.mid + x + (outer + inner) / 2 });
  const reach = ({ x1, y1, x2, y2 }) => ({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x1 - x2), h: Math.abs(y1 - y2) });
  const remove = ({ el, line, back }) => { el?.remove(); line?.remove(); back?.remove(); };

  function drawCard(card, last) {
    const { el, at, alpha, node } = card;
    el.style.transform = `translate(${at.x}px,${at.y}px)`;
    if (card.drawn?.w !== at.w) el.style.width = `${at.w}px`;
    if (card.drawn?.h !== at.h) el.style.height = `${at.h}px`;
    el.style.opacity = alpha === 1 ? '' : alpha;
    const place = !last && card.cut && places.get(node);
    const below = place ? at.y + at.h - place.y - place.h : 0;
    el.style.clipPath = below > 0 ? `inset(-120px -80px ${below}px)` : '';
    if (last) card.cut = false;
    card.drawn = at;
  }

  function drawWire({ side, at, alpha, line, back }) {
    const d = elbow({ side, ...at });
    for (const path of [line, back]) {
      path.setAttribute('d', d);
      path.style.opacity = alpha === 1 ? '' : alpha;
    }
  }

  function drawCards(layout, put) {
    for (const p of layout.pluses) put(p.key, p.first, 'plus', '+', p, true);
    for (const { key, stacks: [{ main }], ...at } of layout.groups) {
      const node = key.split('|')[0];
      put(key, node, 'group', '', at);
      if (main) continue;
      const lit = wires.get(node)?.line.classList.contains('lit'); // then it has the color of the good that is pointed at, like the line
      const el = put(`${node}|rim`, node, `rim ${node.split(':')[0]}`, '', at);
      if (!lit) el.style.setProperty('--good', COLORS[carries(node, node)]);
    }
    const { focus, rows: [root] } = layout.center;
    if (focus.kind === 'good') put('center', 'center', 'main', '', layout.center); // an outline around the recipe the page is about
    for (const b of layout.boxes) {
      if (b.part === 'list') { put('center', 'center', 'frame window center-list', listHtml(b), b); continue; }
      const { stack } = b;
      const node = stack.key.split('|')[0];
      if (b.part === 'header' && stack.main) put(`${node}|header`, node, 'header title', titleHtml(stack), b);
      else if (b.part === 'header') { // the same element before and after a click
        const { behind, card } = stack.header;
        const el = put(`${node}|header`, node, `header ${b.side}`, headerHtml(node, b), b);
        el.querySelector('.arrow')?.setAttribute('aria-expanded', behind);
        el.querySelector('.fold')?.setAttribute('aria-expanded', card ?? behind);
      }
      else if (b.part === 'head') put(`${stack.key}|head`, node, 'head', `<h3>${stack.verb}</h3>`, b);
      else if (b.part === 'makers') {
        const el = put(`${stack.key}|makers`, node, 'makers', makersHtml(stack), b);
        el.dataset.node = node;
        [...el.children].forEach((x, i) => x.setAttribute('aria-pressed', stack.makers[i] === stack.maker));
      }
      else put(`${stack.key}|box`, node, 'frame box', boxHtml(b.box), b);
    }
    const center = cards.get('center').el;
    center.tabIndex = -1; // takes the focus when a page opens with the keyboard
    center.setAttribute('role', 'group');
    center.setAttribute('aria-label', center.querySelector('h2')?.textContent ?? model.goods.get(root.good).name);
    if (focus.kind === 'good') { center.dataset.root = root.good; center.style.setProperty('--good', COLORS[root.good]); }
  }

  function listHtml({ rows, focus: { kind, id } }) {
    const subject = kind === 'building' ? model.buildings.get(id) : model.species.get(id);
    const items = rows.map((row) => {
      const { amount, most, time, plant, harvest } = row.recipe ?? {};
      const work = time ?? plant + harvest; // a farm field takes work twice
      const sub = row.need?.service ? `${row.need.name} service` : row.recipe ? `${work ? `<span class="yields">${range(amount, most)} in ${clock(work)}</span>` : ''}${stars(row.recipe.stars)}` : '';
      return `<div class="row" data-good="${row.good}" data-root="${row.good}"${color(row.good)}><button type="button" data-tip="good:${row.good}">${icon('good', row.good, amount && range(amount, most))}<span><span class="name">${esc(model.goods.get(row.good).name)}</span>${sub && `<span class="label">${sub}</span>`}${row.recipe?.note ? `<span class="label note">${esc(row.recipe.note)}</span>` : ''}</span></button></div>`;
    });
    return `<header style="--s:42px">${icon(kind, id)}<h2 class="caps">${esc(subject.name)}</h2></header>${items.join('')}`;
  }

  /** The bar at the top of a node, which opens and closes its card: how much of which good is needed, and small icons of what it is made of or used for. The button beside it shows only what is behind the node. */
  function headerHtml(node, { side, stack: { good, header: { slots, amount, behind, card } } }) {
    const name = esc(model.goods.get(good).name);
    const minis = slots.map((rows) => `<span>${rows.map((r) => `<img src="${r.good ? src('good', r.good) : src('species', r.species)}" alt="" draggable="false">`).join('')}</span>`).join(side === 'up' ? '<i>+</i>' : '<i></i>');
    const ways = [behind, card].filter((x) => x !== undefined).length;
    const stubs = [...ports(slots.map((slot) => slot.filter((r) => r.good)).filter((slot) => slot.length), SIZE.header / 2, SIZE.header)].map(([r, y]) => `<i style="top:${y.toFixed(1)}px;--good:${COLORS[r.good]}"></i>`).join('');
    const arrow = behind === undefined ? '' : `<button type="button" class="arrow" data-fold="${esc(node)}" aria-label="${side === 'up' ? 'Ingredients' : 'Uses'} of ${name}">${stubs}<img src="assets/ui/arrow.svg" alt="" draggable="false"></button>`;
    const count = amount ? `<span class="count">${amount}</span>` : '';
    const what = `${count}${icon('good', good)}<span class="name">${name}</span>`;
    const main = ways
      ? `<button type="button" class="fold" data-fold="${esc(node)}${card === undefined ? '' : '|card'}" aria-label="${side === 'up' ? 'How to get' : card === undefined ? 'Uses of' : 'Who wants'} ${name}">${what}<span class="minis">${minis}</span></button>`
      : `<div tabindex="0">${what}</div>`; // nothing more to show
    return `<div class="row" data-key="${esc(node)}/~" data-good="${good}" data-tip="${ways ? `node:${esc(node)}` : `good:${good}`}"${color(good)}>${side === 'up' ? arrow + main : main + arrow}</div>`;
  }

  /** The same bar on the recipe the page is about, which is always open: a large icon with the name below. Long names are smaller. */
  function titleHtml({ good }) {
    const name = esc(model.goods.get(good).name);
    return `${icon('good', good)}<h2 style="font-size:${Math.min(25, 500 / name.length).toFixed(1)}px">${name}</h2>`;
  }

  const moreHtml = ({ count, icons }) => `<span class="pile">${icons.map(([kind, id]) => `<img src="${src(kind, id)}" alt="" draggable="false">`).join('')}</span><span class="count">${count} more</span>`;

  function makersHtml(stack) {
    return stack.makers.map((m) => `<button type="button" class="maker" data-maker="${stack.good}:${m.building.id}" data-tip="maker:${stack.good}:${m.building.id}" aria-label="Show amounts for ${esc(m.building.name)}: ${m.amount} in ${clock(m.time)}">${makerHtml(m)}</button>`).join('');
  }
  const makerHtml = (m) => `<img src="${src('building', m.building.id)}" alt="" draggable="false"><span>${esc(m.building.name)}</span><span class="yields">${m.amount} in ${clock(m.time)}</span>${stars(m.stars)}`;

  /** What the collapsed node `node` would show, for its popup: the same sections, but the goods as a short list. Nothing if it is expanded. */
  function preview(node) {
    const [{ type, inside, header }] = shown.get(node);
    if (type !== 'line' || (header.card === undefined && header.behind)) return null;
    const head = (text, more) => `<div class="head"><h3>${text}</h3>${more ? `<span class="more">${moreHtml(more)}</span>` : ''}</div>`;
    const list = (items) => `<div class="alts">${items.map(([kind, { id, name }, amount]) => `<span class="alt">${amount ? `<b>${amount}</b>` : ''}<img src="${src(kind, id)}" alt="">${esc(name)}</span>`).join('')}</div>`;
    return `<div inert>${inside.map(({ verb, slots, maker, makers, box, brief }) => {
      const goods = slots.map((slot) => list(slot.map((row) => ['good', model.goods.get(row.good), row.amount]))).join('<div class="and">+</div>');
      const by = makers.map((m) => `<div class="maker" aria-pressed="${m === maker}">${makerHtml(m)}</div>`).join('');
      if (verb) return head(verb, brief?.more) + goods + `<div class="makers">${by || brief.rows.map(gatherHtml).join('')}</div>`;
      return (goods && head('Used in') + goods) + (box ? head(box.title) + list(box.rows.map((row) => ['species', model.species.get(row.species)])) : '');
    }).join('')}</div>`;
  }

  function boxHtml(box) {
    return `<div>${box.title ? `<h3 class="caps">${box.title}</h3>` : ''}${box.rows.map((row) => (row.species ? speciesHtml(row) : gatherHtml(row))).join('')}</div>`;
  }

  const gatherHtml = (row) => (row.place ? placeHtml(row) : harvesterHtml(row));

  /** A place to gather a good, with the icon of what you harvest there and the chance if it is not sure. */
  function placeHtml({ key, place, split }) {
    const good = key.slice(0, key.lastIndexOf('/?')).split(/[:/]/).pop();
    const amounts = place.versions.map((v) => v.amount);
    const badge = place.main && Math.max(...amounts) > 1 ? range(Math.min(...amounts), Math.max(...amounts)) : null;
    return `<div class="row slim${split ? ' split' : ''}" data-key="${esc(key)}"><div tabindex="0" data-tip="place:${good}:${place.id}">${icon('good', place.good, badge)}<span class="name">${esc(place.name)}</span>${place.main ? '' : `<span class="yields">${chances(place)}</span>`}</div></div>`;
  }

  /** A building that gathers a good: below its places, or on its own if it needs none. */
  function harvesterHtml({ key, building: id, amount, time, stars: grade, note, slim, split }) {
    const name = `<span class="name">${esc(model.buildings.get(id).name)}</span>`;
    const work = `<span class="yields">${amount ? `${range(...amount)} in ` : ''}${clock(time)}</span>${stars(grade)}`;
    const text = slim ? name + work : `<span>${name}<span class="label">${work}${note ? `<span class="note">${esc(note)}</span>` : ''}</span></span>`;
    return `<div class="row${slim ? ' slim by' : ''}${split ? ' split' : ''}" data-key="${esc(key)}"><a href="${link('building', id)}" data-tip="building:${id}">${icon('building', id)}${text}</a></div>`;
  }

  function speciesHtml({ key, species: id }) {
    return `<div class="row" data-key="${esc(key)}"><a href="${link('species', id)}" data-tip="species:${id}">${icon('species', id)}<span class="name">${esc(model.species.get(id).name)}</span></a></div>`;
  }

  /** Lights the route from a hovered row back to the centre, each line in the color of the good that travels to that row. */
  let pointed = null; // the building that is pointed at
  /** Has the headers of the ingredients say how much the building `el` needs, or the chosen one if none is pointed at. */
  function showAmounts(el = null) {
    if (el === pointed) return;
    for (const at of [pointed, el]) {
      const stack = at && shown.get(at.parentElement?.dataset.node)?.find((s) => s.maker);
      if (!stack) continue;
      const { amounts } = (at === el && stack.makers.find((m) => at.dataset.maker === `${stack.good}:${m.building.id}`)) || stack.maker;
      for (const { key, slot, good } of stack.slots.flat()) cards.get(`${key}|header`)?.el.querySelector('.count').replaceChildren(amounts[slot][good]);
    }
    pointed = el;
  }

  function traceRow(el) {
    const { key, root, good } = el?.dataset ?? {};
    const passes = (k) => Boolean(key) && (key === k || key.startsWith(`${k}/`));
    for (const { line } of wires.values()) {
      const k = line.dataset.key;
      const lit = root ? k === `up:${root}` || k === `down:${root}` : passes(k);
      line.classList.toggle('lit', lit);
      for (const el of [line, cards.get(`${k}|rim`)?.el]) el?.style.setProperty('--good', COLORS[carries(k, lit && !root ? key : k)]);
    }
    fronts.append(...fronts.querySelectorAll('.lit')); // the route on top
    for (const row of nodes.querySelectorAll('.row')) {
      const { key: k, root: r, good: g } = row.dataset;
      row.classList.toggle('lit', Boolean(el) && (row === el || (r ? passes(`up:${r}`) || passes(`down:${r}`) : passes(k))));
      row.classList.toggle('same', Boolean(good) && row !== el && g === good);
    }
  }

  return {
    showTree,
    preview,
    trace: (target) => { traceRow(target?.closest('.row')); showAmounts(target?.closest('.maker')); },
  };
}

// ---- line shapes ---------------------------------------------------------------------------------------

/** From the edge of a node to the one it belongs to. It starts a little inside, below the colored edge, so that no gap shows. */
function elbow({ side, x1, y1, x2, y2, mid }) {
  const out = side === 'up' ? 1 : -1;
  const x = x1 - out * 2;
  if (Math.abs(y1 - y2) < 1) return `M${x} ${y1}H${x2}`;
  const r = Math.min(9, Math.abs(y2 - y1) / 2);
  const s = Math.sign(y2 - y1);
  return `M${x} ${y1}H${mid - out * r}Q${mid} ${y1} ${mid} ${y1 + s * r}V${y2 - s * r}Q${mid} ${y2} ${mid + out * r} ${y2}H${x2}`;
}
