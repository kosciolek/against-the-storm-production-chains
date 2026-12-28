// Turns a focus into a tree of ingredient and use stacks, and gives everything a position. Pure: no DOM.

export const SIZE = {
  row: 46, boxPad: 9, title: 26, boxWidth: 224, maker: 25, join: 24, stackGap: 26,
  gap: 64, lane: 9, // room between columns, plus one lane for each line that has to bend
  card: { w: 250, h: 236 }, centerRow: 66, centerWidth: 290, centerPad: { top: 64, bottom: 30 },
  tile: { w: 106, h: 96 }, tileRows: 10, tierGap: 74,
};
const CATEGORIES = ['food', 'consumable', 'building', 'crafting', 'fuel', 'trade'];

/**
 * Everything opens by itself, except raw goods and goods already opened nearer the centre.
 * focus:   { kind: 'good' | 'building' | 'species', id }
 * options: toggled   Map of row key -> true (opened by hand) or false (closed by hand)
 *          makers    Map of good -> building id whose amounts to show
 */
export function buildTree(model, focus, { toggled = new Map(), makers = new Map() } = {}) {
  const center = { focus, rows: centerRows(model, focus) };
  const seeds = center.rows.map((r) => r.good);

  for (const side of ['up', 'down']) {
    const opened = new Set(seeds);
    let level = center.rows.map((row) => ({ row, key: (row[`${side}Key`] = `${side}:${row.good}`), root: true }));
    while (level.length) {
      const next = [];
      for (const { row, key, root } of level) {
        const stack = side === 'up' ? ingredients(model, row, key, root && focus, makers) : usesOf(model, row, key, root && focus);
        row[root ? `${side}Expandable` : 'expandable'] = Boolean(stack);
        const auto = root || (!model.isRaw(row.good) && !opened.has(row.good));
        const open = Boolean(stack) && (toggled.get(key) ?? auto);
        row[side] = open ? stack : null;
        if (!open) continue;
        if (auto) opened.add(row.good);
        for (const box of stack.boxes) for (const child of box.rows) if (child.good) next.push({ row: child, key: child.key });
      }
      level = next;
    }
  }
  return { center };
}

function centerRows(model, focus) {
  if (focus.kind === 'good') return [{ good: focus.id }];
  if (focus.kind === 'species') return model.species.get(focus.id).needs.map((n) => model.needs.get(n)).map((need) => ({ good: need.good, need }));
  const building = model.buildings.get(focus.id);
  return building.recipes.map((r) => ({ good: r.good, recipe: r, need: model.needs.get(r.need) }));
}

function ingredients(model, row, key, focus, makers) {
  const recipe = model.recipe(row.good);
  let maker = recipe?.makers.find((m) => m.building.id === makers.get(row.good)) ?? recipe?.makers[0];
  if (focus?.kind === 'building' && !row.need) { // only what this building does, not how others do it
    maker = recipe?.makers.find((m) => m.building.id === focus.id);
    if (!maker) return null;
  }
  const boxes = maker ? recipe.slots.map((slot, i) => ({
    join: i ? '+' : null,
    rows: slot.map((good) => ({ key: `${key}/${i}:${good}`, good, amount: maker.amounts[i][good], options: slot.length })),
  })) : [];
  const sources = focus?.kind === 'good' ? model.sources(row.good) : [];
  if (sources.length) {
    boxes.push({ join: maker ? 'or' : null, title: 'Comes from', rows: sources.map(({ building, recipe: r }) => ({ key: `${key}/${building.id}`, building: building.id, stars: r.stars })) });
  }
  return boxes.length ? { type: 'ingredients', key, good: row.good, maker, makers: maker && !(focus?.kind === 'building' && !row.need) ? recipe.makers : [], boxes } : null;
}

function usesOf(model, row, key, focus) {
  if (focus?.kind === 'species') return null;
  const uses = model.uses(row.good);
  const boxes = CATEGORIES.map((category) => ({
    category,
    rows: uses.filter((u) => model.goods.get(u.good).category === category).map((u) => ({ key: `${key}/${u.good}`, good: u.good, options: u.options })),
  })).filter((b) => b.rows.length);
  if (focus) {
    const wanted = model.wantedBy(row.good).flatMap((w) => w.species.map((s) => ({ key: `${key}/${s.id}`, species: s.id, need: w.need })));
    if (wanted.length) boxes.push({ title: 'Wanted by', rows: wanted });
  }
  return boxes.length ? { type: 'uses', key, good: row.good, makers: [], boxes } : null;
}

/** The good that travels along the line `edge` on its way between the centre and `row`. Both are row keys. */
export function carries(edge, row) {
  const next = row.slice(edge.length + 1).split('/')[0]; // '0:flour', or a building, or nothing
  return edge.startsWith('up') && next.includes(':') ? next.split(':')[1] : edge.split(/[:/]/).pop();
}

// ---- tree positions -------------------------------------------------------------------------

/** Sizes a stack and everything behind it. Offsets are relative to the stack's vertical centre. */
function measure(stack, side) {
  const parts = [];
  const rowY = new Map();
  let y = 0;
  if (stack.makers.length) {
    const h = stack.makers.length * SIZE.maker + 8;
    parts.push({ part: 'makers', y, h });
    y += h + 5;
  }
  stack.boxes.forEach((box, i) => {
    if (i) y += box.join ? SIZE.join : 10;
    const top = SIZE.boxPad + (box.title || box.category ? SIZE.title : 0);
    const h = top + box.rows.length * SIZE.row + SIZE.boxPad;
    box.rows.forEach((row, n) => rowY.set(row, y + top + (n + 0.5) * SIZE.row));
    parts.push({ part: 'box', box, y, h });
    y += h;
  });
  const half = y / 2;
  const rows = stack.boxes.flatMap((b) => b.rows);
  const kids = spread(rows.filter((r) => r[side]).map((row) => ({ row, at: rowY.get(row) - half, node: measure(row[side], side) })));
  return { stack, parts, half, rowY, kids, ...extent(kids, half, half) };
}

/** Moves siblings apart until none overlap, keeping the group centred on where they want to be. */
function spread(kids) {
  let floor = -Infinity;
  for (const kid of kids) {
    kid.y = Math.max(kid.at, floor + SIZE.stackGap + kid.node.top);
    floor = kid.y + kid.node.bottom;
  }
  const drift = kids.reduce((sum, k) => sum + k.at - k.y, 0) / (kids.length || 1);
  for (const kid of kids) kid.y += drift;
  return kids;
}

/** The outermost line bends closest to the row it serves, so lines that bend the same way never cross. */
function assignLanes(kids) {
  const lanes = new Map(kids.map((k) => [k, 0]));
  kids.filter((k) => k.y < k.at).forEach((k, i) => lanes.set(k, i));
  kids.filter((k) => k.y > k.at).reverse().forEach((k, i) => lanes.set(k, i));
  return lanes;
}

const extent = (kids, top, bottom) => ({
  top: Math.max(top, ...kids.map((k) => k.node.top - k.y)),
  bottom: Math.max(bottom, ...kids.map((k) => k.node.bottom + k.y)),
});

export function layoutTree({ center }) {
  const boxes = [];
  const edges = [];
  const card = center.focus.kind === 'good';
  const w = card ? SIZE.card.w : SIZE.centerWidth;
  const h = card ? SIZE.card.h : SIZE.centerPad.top + center.rows.length * SIZE.centerRow + SIZE.centerPad.bottom;
  const main = { x: -w / 2, y: -h / 2, w, h, side: 'center', part: card ? 'card' : 'list', focus: center.focus, rows: center.rows };
  boxes.push(main);
  const rowAt = (i) => (card ? 0 : -h / 2 + SIZE.centerPad.top + (i + 0.5) * SIZE.centerRow);

  const place = (node, x, y, side) => {
    const left = side === 'up' ? x - SIZE.boxWidth : x;
    const top = y - node.half;
    for (const p of node.parts) boxes.push({ ...p, x: left, y: top + p.y, w: SIZE.boxWidth, side, stack: node.stack });
    connect(node.kids, side === 'up' ? left : left + SIZE.boxWidth, y, side, (kid) => kid.row.key);
  };
  const connect = (kids, near, y, side, keyOf) => {
    const out = side === 'up' ? -1 : 1;
    const lanes = assignLanes(kids);
    const far = near + out * (SIZE.gap + SIZE.lane * Math.max(0, ...lanes.values()));
    for (const kid of kids) {
      const [rowY, stackY] = [y + kid.at, y + kid.y];
      edges.push({
        side, key: keyOf(kid), x1: far, y1: stackY, x2: near, y2: rowY, mid: near + out * (36 + SIZE.lane * lanes.get(kid)),
        top: stackY - kid.node.half, bottom: stackY + kid.node.half,
      });
      place(kid.node, far, stackY, side);
    }
  };
  for (const side of ['up', 'down']) {
    const kids = spread(center.rows.flatMap((row, i) => (row[side] ? [{ row, at: rowAt(i), node: measure(row[side], side) }] : [])));
    connect(kids, side === 'up' ? main.x : main.x + w, 0, side, (kid) => kid.row[`${side}Key`]);
  }
  return { center: main, boxes, edges, bounds: bounds(boxes) };
}

export function bounds(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

// ---- the map of all goods ---------------------------------------------------------------------

/** Goods grouped by their shortest route. Inside a group, a good stands right of the ingredients it shares the group with. */
function mapColumns(model) {
  const depths = new Map();
  const depth = (id) => {
    const inGroup = (x) => model.steps(x).least === model.steps(id).least;
    if (!depths.has(id)) depths.set(id, model.isRaw(id) ? 0 : 1 + Math.max(-1, ...model.recipe(id).slots.flat().filter(inGroup).map(depth)));
    return depths.get(id);
  };
  const groups = [];
  for (const id of model.goods.keys()) ((groups[model.steps(id).least] ??= [])[depth(id)] ??= []).push(id);
  return groups.flat();
}

export function layoutMap(model) {
  const edges = [...model.goods.keys()].flatMap((to) => (model.recipe(to)?.slots.flat() ?? []).map((from) => ({ from, to })));
  const columns = mapColumns(model);
  const columnOf = new Map(columns.flatMap((column) => column.map((id) => [id, column])));

  // Order each column by where its neighbours sit, sweeping back and forth to shorten the lines.
  const rank = new Map();
  const reindex = (column) => column.forEach((id, i) => rank.set(id, (i + 0.5) / column.length));
  columns.forEach(reindex);
  const neighbours = (id, forward) => edges.flatMap((e) => (forward ? (e.to === id ? [e.from] : []) : e.from === id ? [e.to] : []));
  const pull = (id, forward) => {
    const list = neighbours(id, forward).filter((x) => columnOf.get(x) !== columnOf.get(id));
    return list.length ? list.reduce((s, x) => s + rank.get(x), 0) / list.length : rank.get(id);
  };
  for (let sweep = 0; sweep < 6; sweep += 1) {
    const forward = sweep % 2 === 0;
    for (const column of forward ? columns : [...columns].reverse()) {
      const weight = new Map(column.map((id) => [id, pull(id, forward)]));
      column.sort((a, b) => weight.get(a) - weight.get(b));
      reindex(column);
    }
  }

  const nodes = [];
  const { w, h } = SIZE.tile;
  let x = 0;
  columns.forEach((column, c) => {
    const across = Math.ceil(column.length / SIZE.tileRows);
    const rows = Math.ceil(column.length / across);
    column.forEach((id, i) => nodes.push({ id, x: x + (i % across) * w, y: (Math.floor(i / across) - rows / 2) * h, w, h }));
    const next = columns[c + 1];
    x += across * w + (next && model.steps(next[0]).least > model.steps(column[0]).least ? SIZE.tierGap : 0);
  });
  return { nodes, edges, at: new Map(nodes.map((n) => [n.id, n])), bounds: bounds(nodes) };
}
