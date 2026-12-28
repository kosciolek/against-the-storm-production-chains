// Draws the two graph views into #nodes and #edges: the map of all goods, and the tree around a focus.

import { COLORS } from './colors.js';
import { carries } from './layout.js';
import { CATEGORY, esc, icon, link, originLabel, src, stars } from './html.js';

const color = (good) => (good ? ` style="--good:${COLORS[good]}"` : '');

export function createGraph({ model, nodes, edges, world }) {
  const elements = new Map(); // key -> element, so boxes glide to their new place instead of jumping
  let mode = null;
  let map = null;

  const reset = () => { nodes.replaceChildren(); edges.replaceChildren(); elements.clear(); world.classList.remove('tracing'); };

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
  }

  // ---- focus view ----------------------------------------------------------------------------

  function showTree(layout, fresh) {
    if (fresh || mode !== 'tree') reset();
    mode = 'tree';
    world.classList.toggle('moves', !fresh);
    const seen = new Set();
    for (const b of layout.boxes) {
      if (b.part === 'card') { put('center', 'frame window card', cardHtml(b.rows[0]), b, seen); elements.get('center').dataset.root = b.rows[0].good; }
      else if (b.part === 'list') put('center', 'frame window center-list', listHtml(b), b, seen);
      else if (b.part === 'makers') {
        const key = `${b.stack.key}|makers`;
        put(key, 'makers', makersHtml(b.stack), b, seen);
        [...elements.get(key).children].forEach((el, i) => el.setAttribute('aria-pressed', b.stack.makers[i] === b.stack.maker));
      }
      else put(`${b.stack.key}|${b.stack.boxes.indexOf(b.box)}`, 'frame box', boxHtml(b.box, b.side), b, seen);
    }
    for (const [key, el] of elements) if (!seen.has(key)) { el.remove(); elements.delete(key); }
    edges.innerHTML = layout.edges.map((e) => {
      const d = elbow(e);
      return `<path class="edge-back" d="${d}"/><path class="edge" data-key="${esc(e.key)}" d="${d}"/>`;
    }).join('');
  }

  const toggle = (side, key, open) => {
    const outward = side === 'up' ? 'left' : 'right';
    const label = `${open ? 'Hide' : 'Show'} ${side === 'up' ? 'ingredients' : 'uses'}`;
    return `<button type="button" class="arrow toggle ${side} ${open ? (outward === 'left' ? 'right' : 'left') : outward}" data-toggle="${esc(key)}" data-open="${open ? 1 : ''}" aria-expanded="${Boolean(open)}" aria-label="${label}" title="${label}"></button>`;
  };
  const rootToggles = (row) => (row.upExpandable ? toggle('up', row.upKey, row.up) : '') + (row.downExpandable ? toggle('down', row.downKey, row.down) : '');

  function cardHtml(row) {
    const good = model.goods.get(row.good);
    return `${rootToggles(row)}<div class="frame wood" style="--s:88px">${icon('good', good.id)}</div><h2 class="caps">${esc(good.name)}</h2><div class="label">${CATEGORY[good.category]}</div>`;
  }

  function listHtml({ rows, focus: { kind, id } }) {
    const subject = kind === 'building' ? model.buildings.get(id) : model.species.get(id);
    const items = rows.map((row) => {
      const note = row.need ? (row.need.service ? `${row.need.name} service` : null) : null;
      const sub = note ?? (row.recipe?.stars != null ? stars(row.recipe.stars) : originLabel(model, row.good));
      return `<div class="row" data-good="${row.good}" data-root="${row.good}"${color(row.good)}>${rootToggles(row)}<a href="${link('good', row.good)}" data-tip="good:${row.good}">${icon('good', row.good, row.recipe?.amount)}<span><span class="name">${esc(model.goods.get(row.good).name)}</span><span class="label">${sub}</span></span></a></div>`;
    });
    return `<header style="--s:42px">${icon(kind, id)}<h2 class="caps">${esc(subject.name)}</h2></header>${items.join('')}`;
  }

  function makersHtml(stack) {
    return stack.makers.map((m) => `<button type="button" class="maker" data-maker="${stack.good}:${m.building.id}" data-tip="maker:${stack.good}:${m.building.id}" aria-label="Show amounts for ${esc(m.building.name)}"><img src="${src('building', m.building.id)}" alt="" draggable="false"><span>${esc(m.building.name)}</span>${stars(m.stars)}</button>`).join('');
  }

  function boxHtml(box, side) {
    const title = box.title ?? (box.category && CATEGORY[box.category]);
    return `${box.join ? `<div class="join ${box.join === 'or' ? 'or' : ''}">${box.join}</div>` : ''}${title ? `<h3 class="caps">${title}</h3>` : ''}${box.rows.map((row) => rowHtml(row, side)).join('')}`;
  }

  function rowHtml(row, side) {
    const [kind, id] = row.good ? ['good', row.good] : row.building ? ['building', row.building] : ['species', row.species];
    const subject = { good: model.goods, building: model.buildings, species: model.species }[kind].get(id);
    let sub;
    if (row.building) sub = stars(row.stars);
    else if (row.species) sub = row.need.service ? `${row.need.name} service` : model.goods.get(row.need.good).category === 'food' ? 'Eats it' : 'Wears it';
    else if (side === 'down') sub = row.options === 1 ? '<span class="required">Always needed</span>' : `1 of ${row.options} options`;
    else sub = originLabel(model, id);
    return `<div class="row" data-key="${esc(row.key)}"${row.good ? ` data-good="${id}"${color(id)}` : ''}>${row.expandable ? toggle(side, row.key, row[side]) : ''}<a href="${link(kind, id)}" data-tip="${kind}:${id}">${icon(kind, id, row.amount)}<span><span class="name">${esc(subject.name)}</span><span class="label">${sub}</span></span></a></div>`;
  }

  /** Lights the route from a hovered row back to the centre, each line in the color of the good it carries. */
  function traceRow(el) {
    const { key, root, good } = el?.dataset ?? {};
    const passes = (k) => Boolean(key) && (key === k || key.startsWith(`${k}/`));
    for (const path of edges.querySelectorAll('.edge')) {
      const k = path.dataset.key;
      const lit = root ? k === `up:${root}` || k === `down:${root}` : passes(k);
      path.classList.toggle('lit', lit);
      if (lit) path.style.setProperty('--good', COLORS[root ?? carries(k, key)]);
    }
    for (const row of nodes.querySelectorAll('.row')) {
      const { key: k, root: r, good: g } = row.dataset;
      row.classList.toggle('lit', Boolean(el) && (row === el || (r ? passes(`up:${r}`) || passes(`down:${r}`) : passes(k))));
      row.classList.toggle('same', Boolean(good) && row !== el && g === good);
    }
  }

  // ---- the map -------------------------------------------------------------------------------------

  function showMap(layout) {
    if (mode !== 'map') {
      reset();
      mode = 'map';
      map = layout;
      world.classList.remove('moves');
      const seen = new Set();
      for (const t of layout.titles) {
        const text = t.tier === 0 ? 'Raw goods' : t.tier === 1 ? '1 step' : `${t.tier} steps`;
        put(`tier${t.tier}`, 'tier caps', `<span>${text}</span>`, { x: t.x - 60, y: layout.bounds.y - 58, w: t.w + 120, h: 36 }, seen);
      }
      for (const n of layout.nodes) {
        const good = model.goods.get(n.id);
        put(n.id, 'tile-holder', `<a class="tile" href="${link('good', n.id)}" data-good="${n.id}" data-tip="good:${n.id}"${color(n.id)}>${icon('good', n.id)}<span class="name">${esc(good.name)}</span></a>`, n, seen);
      }
      edges.innerHTML = layout.edges.map((e) => `<path class="link" data-from="${e.from}" data-to="${e.to}"${color(e.from)} d="${curve(layout.at.get(e.from), layout.at.get(e.to))}"/>`).join('');
    }
  }

  function traceGood(id) {
    world.classList.toggle('tracing', Boolean(id));
    const up = id ? model.upstream(id) : new Set();
    const down = id ? model.downstream(id) : new Set();
    for (const tile of nodes.querySelectorAll('.tile')) {
      const g = tile.dataset.good;
      tile.classList.toggle('self', g === id);
      tile.classList.toggle('lit', up.has(g) || down.has(g));
    }
    for (const path of edges.children) {
      const { from, to } = path.dataset;
      const before = up.has(from) && (to === id || (up.has(to) && !model.isRaw(to)));
      const after = down.has(to) && (from === id || (down.has(from) && !model.isRaw(from)));
      path.classList.toggle('lit', before || after);
      path.classList.toggle('direct', from === id || to === id);
    }
    edges.append(...edges.querySelectorAll('.lit:not(.direct)'), ...edges.querySelectorAll('.direct')); // on top
  }

  return {
    showTree,
    showMap,
    trace(target) {
      if (mode === 'map') traceGood(target?.closest('.tile')?.dataset.good);
      else traceRow(target?.closest('.row, .card'));
    },
  };
}

// ---- line shapes ---------------------------------------------------------------------------------------

/** From the edge of a stack, along a bracket that spans it, to the row it belongs to. */
function elbow({ side, x1, y1, x2, y2, mid, top, bottom }) {
  const out = side === 'up' ? 1 : -1;
  const spine = x1 + out * 12;
  const end = x2 - out * 25;
  const bracket = `M${x1 + out * 5} ${top + 4}H${spine}V${bottom - 4}H${x1 + out * 5}`;
  if (Math.abs(y1 - y2) < 1) return `${bracket}M${spine} ${y1}H${end}`;
  const r = Math.min(9, Math.abs(y2 - y1) / 2);
  const s = Math.sign(y2 - y1);
  return `${bracket}M${spine} ${y1}H${mid - out * r}Q${mid} ${y1} ${mid} ${y1 + s * r}V${y2 - s * r}Q${mid} ${y2} ${mid + out * r} ${y2}H${end}`;
}

function curve(a, b) {
  const [ax, ay, bx, by] = [a.x + a.w / 2, a.y + 33, b.x + b.w / 2, b.y + 33];
  if (bx > ax) { const c = (bx - ax) * 0.5; return `M${ax + 25} ${ay}C${ax + 25 + c} ${ay} ${bx - 25 - c} ${by} ${bx - 25} ${by}`; }
  const bulge = 46 + Math.abs(by - ay) * 0.12; // between two raw goods: loop round the left
  return `M${ax - 25} ${ay}C${ax - 25 - bulge} ${ay} ${bx - 25 - bulge} ${by} ${bx - 25} ${by}`;
}

