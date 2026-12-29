// Draws the tree around a focus into #nodes and #edges.

import { COLORS } from './colors.js';
import { carries } from './layout.js';
import { chances, clock, esc, icon, link, range, src, stars } from './html.js';

const color = (good) => (good ? ` style="--good:${COLORS[good]}"` : '');

export function createGraph({ model, nodes, edges, world }) {
  const elements = new Map(); // key -> element, so boxes glide to their new place instead of jumping

  let lines = []; // [{ line, back }]

  const clear = () => { nodes.replaceChildren(); edges.replaceChildren(); elements.clear(); lines = []; };

  function put(key, className, html, { x, y, w, h }, seen) {
    let el = elements.get(key);
    if (!el) {
      el = document.createElement('div');
      elements.set(key, el);
      nodes.append(el);
      el.className = `node enter ${className}`;
    } else el.className = `node ${className}`;
    if (el.source !== html) { el.innerHTML = html; el.source = html; }
    el.style.cssText = `width:${w}px;height:${h}px;transform:translate(${x}px,${y}px)`;
    seen.add(key);
    return el;
  }

  function showTree(layout, fresh) {
    if (fresh) clear();
    world.classList.toggle('moves', !fresh);
    const seen = new Set();
    for (const g of layout.groups) put(g.key, g.either ? 'group either' : `group${g.stacks[0].type === 'line' ? ' thin' : ''}`, '', g, seen);
    for (const f of layout.folds) if (!f.line) put(`${f.key}|fold`, 'fold', foldHtml(f), f, seen);
    const { focus, rows: [root] } = layout.center;
    if (focus.kind === 'good') { // an outline around the recipe the page is about, its icon above, and the arrow for the uses
      put('center', 'main', '', layout.center, seen);
      put('center|icon', 'frame window badge', `<div class="frame wood">${icon('good', root.good)}</div>`, layout.badge, seen);
      const { x, y, w, h } = layout.center;
      if (root.downExpandable) put('center|uses', 'main-arrow', toggle('down', root.downKey, root.down, root.good), { x: x + w - 16, y: y + h / 2 - 16, w: 32, h: 32 }, seen);
    }
    for (const b of layout.boxes) {
      if (b.part === 'list') put('center', 'frame window center-list', listHtml(b), b, seen);
      else if (b.part === 'line') put(`${b.stack.key}|one`, 'one-line', lineHtml(b.stack), b, seen);
      else if (b.part === 'head') put(`${b.stack.key}|head`, `head${b.stack.main ? ' big' : ''}`, headHtml(b.stack), b, seen).dataset.fold = b.stack.main || !layout.folds.length ? '' : b.stack.key.split('|')[0];
      else if (b.part === 'makers') {
        const key = `${b.stack.key}|makers`;
        put(key, 'makers', makersHtml(b.stack), b, seen);
        [...elements.get(key).children].forEach((el, i) => el.setAttribute('aria-pressed', b.stack.makers[i] === b.stack.maker));
      }
      else put(`${b.stack.key}|${b.stack.boxes.indexOf(b.box)}`, `frame box${b.stack.main ? ' own' : ''}`, boxHtml(b.box, b.side), b, seen);
    }
    const center = elements.get('center');
    center.tabIndex = -1; // takes the focus when a page opens with the keyboard
    center.setAttribute('role', 'group');
    center.setAttribute('aria-label', center.querySelector('h2')?.textContent ?? model.goods.get(root.good).name);
    if (focus.kind === 'good') { center.dataset.root = root.good; center.style.setProperty('--good', COLORS[root.good]); }
    for (const [key, el] of elements) if (!seen.has(key)) { el.remove(); elements.delete(key); }
    // The outlines go below all lines, as one shape, so that lines meet without seams.
    const paths = layout.edges.map(elbow);
    edges.innerHTML = `<g class="backs">${paths.map((d) => `<path d="${d}"/>`).join('')}</g>${layout.edges.map((e, i) => `<path class="edge" data-key="${esc(e.key)}"${color(carries(e.key, e.key))} d="${paths[i]}"/>`).join('')}`;
    const backs = edges.querySelectorAll('.backs path');
    lines = [...edges.querySelectorAll('.edge')].map((line, i) => ({ line, back: backs[i] }));
  }

  const toggle = (side, key, open, good) => {
    const outward = side === 'up' ? 'left' : 'right';
    const label = `${open ? 'Hide' : 'Show'} ${side === 'up' ? 'how to get' : 'uses of'} ${esc(model.goods.get(good).name)}`;
    return `<button type="button" class="arrow toggle ${side} ${open ? (outward === 'left' ? 'right' : 'left') : outward}" data-toggle="${esc(key)}" data-open="${open ? 1 : ''}" aria-expanded="${Boolean(open)}" aria-label="${label}" title="${label}"></button>`;
  };
  const rootToggles = (row) => (row.upExpandable ? toggle('up', row.upKey, row.up, row.good) : '') + (row.downExpandable ? toggle('down', row.downKey, row.down, row.good) : '');

  function listHtml({ rows, focus: { kind, id } }) {
    const subject = kind === 'building' ? model.buildings.get(id) : model.species.get(id);
    const items = rows.map((row) => {
      const { amount, most, time, plant, harvest } = row.recipe ?? {};
      const work = time ?? plant + harvest; // a farm field takes work twice
      const sub = row.need?.service ? `${row.need.name} service` : row.recipe ? `${work ? `<span class="yields">${range(amount, most)} in ${clock(work)}</span>` : ''}${stars(row.recipe.stars)}` : '';
      return `<div class="row" data-good="${row.good}" data-root="${row.good}"${color(row.good)}>${rootToggles(row)}<a href="${link('good', row.good)}" data-tip="good:${row.good}">${icon('good', row.good, amount && range(amount, most))}<span><span class="name">${esc(model.goods.get(row.good).name)}</span>${sub && `<span class="label">${sub}</span>`}${row.recipe?.note ? `<span class="label note">${esc(row.recipe.note)}</span>` : ''}</span></a></div>`;
    });
    return `<header style="--s:42px">${icon(kind, id)}<h2 class="caps">${esc(subject.name)}</h2></header>${items.join('')}`;
  }

  /** Collapses a node into one line. */
  function foldHtml({ key, good, side }) {
    const label = `Collapse ${side === 'up' ? 'how to get' : 'uses of'} ${esc(model.goods.get(good).name)} into one line`;
    return `<button type="button" data-fold="${esc(key)}" aria-label="${label}" title="${label}"></button>`;
  }

  /** A collapsed node: the good, and depending on the variant how much is hidden behind it or its ingredients as small icons. */
  function lineHtml({ key, good, side, variant, hidden, stacks, rows }) {
    const name = esc(model.goods.get(good).name);
    const uses = rows.filter((row) => row.good).length;
    const count = (n, one, more) => `${n} ${n === 1 ? one : more}`;
    let more = '';
    if (side === 'down' && rows.length) more = `<span class="more">${uses ? count(uses, 'use', 'uses') : `for ${rows.length} species`}</span>`;
    else if (variant === 'a' && hidden) more = `<span class="more">+${hidden}</span>`;
    else if (variant === 'c') {
      const made = stacks.find((s) => s.type === 'ingredients');
      const slots = made?.boxes.map((b) => `<span class="slot-icons">${b.rows.map((row) => `<img src="${src('good', row.good)}" alt="${esc(model.goods.get(row.good).name)}" draggable="false">`).join('')}</span>`).join('<i>+</i>');
      more = `<span class="minis">${slots ?? '<span class="more">Gather</span>'}</span>`;
    }
    if (!stacks.length) return `<div class="row one" data-key="${esc(key)}/~" data-good="${good}"${color(good)}><a href="#/good/${good}" data-tip="good:${good}">${icon('good', good)}<span class="name">${name}</span></a></div>`; // nothing more to show
    return `<div class="row one" data-key="${esc(key)}/~" data-good="${good}"${color(good)}><button type="button" data-unfold="${esc(key)}" data-tip="good:${good}" aria-expanded="false" aria-label="Show ${side === 'up' ? 'how to get' : 'uses of'} ${name}">${icon('good', good)}<span class="name">${name}</span>${more}</button></div>`;
  }

  /** How a good is obtained. Only the main recipe says the name, smaller if it is long. Elsewhere the line leads to it. */
  function headHtml({ verb, good, main }) {
    const name = esc(model.goods.get(good).name);
    return `<span>${verb}</span><img src="${src('good', good)}" alt="${main ? '' : name}" draggable="false">${main ? `<h2 style="font-size:${Math.min(19, 360 / name.length).toFixed(1)}px">${name}</h2>` : ''}<span>in</span>`;
  }

  function makersHtml(stack) {
    return stack.makers.map((m) => `<button type="button" class="maker" data-maker="${stack.good}:${m.building.id}" data-tip="maker:${stack.good}:${m.building.id}" aria-label="Show amounts for ${esc(m.building.name)}: ${m.amount} in ${clock(m.time)}"><img src="${src('building', m.building.id)}" alt="" draggable="false"><span>${esc(m.building.name)}</span><span class="yields">${m.amount} in ${clock(m.time)}</span>${stars(m.stars)}</button>`).join('');
  }

  function boxHtml(box, side) {
    return `${box.join ? `<div class="join ${box.join === 'OR' ? 'or' : ''}">${box.join}</div>` : ''}${box.title ? `<h3 class="caps">${box.title}</h3>` : ''}${box.rows.map((row) => (row.place ? placeHtml(row) : row.building ? harvesterHtml(row) : rowHtml(row, side))).join('')}`;
  }

  /** A place to gather a good, with the icon of what you harvest there and the chance if it is not sure. */
  function placeHtml({ key, place, split }) {
    const good = key.slice(0, key.lastIndexOf('/?')).split(/[:/]/).pop();
    const amounts = place.versions.map((v) => v.amount);
    const badge = place.main && Math.max(...amounts) > 1 ? range(Math.min(...amounts), Math.max(...amounts)) : null;
    return `<div class="row slim${split ? ' split' : ''}" data-key="${esc(key)}"><a href="${link('good', place.good)}" data-tip="place:${good}:${place.id}">${icon('good', place.good, badge)}<span class="name">${esc(place.name)}</span>${place.main ? '' : `<span class="yields">${chances(place)}</span>`}</a></div>`;
  }

  /** A building that gathers a good: below its places, or on its own if it needs none. */
  function harvesterHtml({ key, building: id, amount, time, stars: grade, note, slim, split }) {
    const name = `<span class="name">${esc(model.buildings.get(id).name)}</span>`;
    const work = `<span class="yields">${amount ? `${range(...amount)} in ` : ''}${clock(time)}</span>${stars(grade)}`;
    const text = slim ? name + work : `<span>${name}<span class="label">${work}${note ? `<span class="note">${esc(note)}</span>` : ''}</span></span>`;
    return `<div class="row${slim ? ' slim by' : ''}${split ? ' split' : ''}" data-key="${esc(key)}"><a href="${link('building', id)}" data-tip="building:${id}">${icon('building', id)}${text}</a></div>`;
  }

  function rowHtml(row, side) {
    const [kind, id] = row.good ? ['good', row.good] : ['species', row.species];
    const subject = { good: model.goods, species: model.species }[kind].get(id);
    let sub = '';
    if (side === 'down' && row.good) sub = row.options === 1 ? '<span class="required">Always needed</span>' : `1 of ${row.options} options`;
    return `<div class="row" data-key="${esc(row.key)}"${row.good ? ` data-good="${id}"${color(id)}` : ''}>${row.expandable ? toggle(side, row.key, row[side], id) : ''}<a href="${link(kind, id)}" data-tip="${kind}:${id}">${icon(kind, id, row.amount)}<span><span class="name">${esc(subject.name)}</span>${sub && `<span class="label">${sub}</span>`}</span></a></div>`;
  }

  /** Lights the route from a hovered row back to the centre, each line in the color of the good that travels to that row. */
  function traceRow(el) {
    const { key, root, good } = el?.dataset ?? {};
    const passes = (k) => Boolean(key) && (key === k || key.startsWith(`${k}/`));
    for (const { line, back } of lines) {
      const k = line.dataset.key;
      const lit = root ? k === `up:${root}` || k === `down:${root}` : passes(k);
      line.classList.toggle('lit', lit);
      back.classList.toggle('lit', lit);
      line.style.setProperty('--good', COLORS[carries(k, lit && !root ? key : k)]);
    }
    const isLit = ({ line }) => line.classList.contains('lit');
    edges.append(...[...lines.filter((x) => !isLit(x)), ...lines.filter(isLit)].map((x) => x.line)); // the route on top
    for (const row of nodes.querySelectorAll('.row')) {
      const { key: k, root: r, good: g } = row.dataset;
      row.classList.toggle('lit', Boolean(el) && (row === el || (r ? passes(`up:${r}`) || passes(`down:${r}`) : passes(k))));
      row.classList.toggle('same', Boolean(good) && row !== el && g === good);
    }
  }

  return {
    showTree,
    trace: (target) => traceRow(target?.closest('.row')),
  };
}

// ---- line shapes ---------------------------------------------------------------------------------------

/** The edge of the backdrop around a node or around a whole OR, and from there to the row it belongs to. */
function elbow({ side, x1, y1, y2, end, mid, top, bottom }) {
  const out = side === 'up' ? 1 : -1;
  const x = x1 - out * 1.5; // the line is 3 wide and stays on the backdrop
  const [a, b] = [top + 1.5, bottom - 1.5];
  const [r1, bend] = [8.5, 2.5]; // follows the rounded corners half way
  const sweep = side === 'up' ? 1 : 0;
  const border = `M${x - out * bend} ${a + bend}A${r1} ${r1} 0 0 ${sweep} ${x} ${a + r1}V${b - r1}A${r1} ${r1} 0 0 ${sweep} ${x - out * bend} ${b - bend}`;
  if (Math.abs(y1 - y2) < 1) return `${border}M${x} ${y1}H${end}`;
  const r = Math.min(9, Math.abs(y2 - y1) / 2);
  const s = Math.sign(y2 - y1);
  return `${border}M${x} ${y1}H${mid - out * r}Q${mid} ${y1} ${mid} ${y1 + s * r}V${y2 - s * r}Q${mid} ${y2} ${mid + out * r} ${y2}H${end}`;
}
