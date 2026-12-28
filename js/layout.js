// Turns a focus into a tree of ingredient and use stacks, and gives everything a position. Pure: no DOM.

export const SIZE = {
  row: 46, slim: 30, boxPad: 9, title: 26, head: 26, headGap: 4, groupPad: 10, boxWidth: { up: 300, down: 224 }, maker: 25, join: 32, stackGap: 32, orGap: 44,
  arrow: { row: 22, center: 16 }, gap: 104, lane: 20, corner: 14, // how far arrows stick out, and room between columns, plus one lane for each line that has to bend
  card: { w: 250, h: 236 }, centerRow: 66, centerWidth: 290, centerPad: { top: 64, bottom: 30 },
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
        const stacks = side === 'up' ? originsOf(model, row, key, root && focus, makers) : usesOf(model, row, key, root && focus);
        row[root ? `${side}Expandable` : 'expandable'] = stacks.length > 0;
        const auto = root || (!model.isRaw(row.good) && !opened.has(row.good));
        const open = stacks.length > 0 && (toggled.get(key) ?? auto);
        row[side] = open ? stacks : null;
        if (!open) continue;
        if (auto) opened.add(row.good);
        for (const stack of stacks) for (const box of stack.boxes) for (const child of box.rows) if (child.good) next.push({ row: child, key: child.key });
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

/** Where a good comes from: a stack for crafting it, one for gathering it and one for finding it by chance. */
function originsOf(model, row, key, focus, makers) {
  const recipe = model.recipe(row.good);
  let maker = recipe?.makers.find((m) => m.building.id === makers.get(row.good)) ?? recipe?.makers[0];
  if (focus?.kind === 'building' && !row.need) { // only what this building does, not how others do it
    maker = recipe?.makers.find((m) => m.building.id === focus.id);
    if (!maker) return [];
  }
  const own = focus?.kind === 'building' && !row.need;
  const stacks = [];
  if (maker) {
    const boxes = recipe.slots.map((slot, i) => ({
      join: i ? '+' : null,
      rows: slot.map((good) => ({ key: `${key}/${i}:${good}`, good, amount: maker.amounts[i][good], options: slot.length })),
    }));
    stacks.push({ type: 'ingredients', key, good: row.good, verb: own ? undefined : 'Craft', maker, makers: own ? [] : recipe.makers, boxes });
  }
  const sources = own ? [] : model.sources(row.good);
  if (sources.length) {
    const rows = sources.map(({ building, recipe: r }) => ({ key: `${key}/${building.id}`, building: building.id, stars: r.stars, only: r.only }));
    stacks.push({ type: 'sources', key: `${key}|sources`, good: row.good, verb: 'Gather', makers: [], boxes: [{ join: maker ? 'OR' : null, rows }] });
  }
  const places = own ? [] : model.foundIn(row.good).filter((d) => !d.main);
  if (places.length) {
    const rows = places.map((place) => ({ key: `${key}/?${place.id}`, place }));
    stacks.push({ type: 'chance', key: `${key}|chance`, good: row.good, verb: 'Random', makers: [], boxes: [{ join: stacks.length ? 'OR' : null, slim: true, rows }] });
  }
  return stacks;
}

function usesOf(model, row, key, focus) {
  if (focus?.kind === 'species') return [];
  const rank = (use) => CATEGORIES.indexOf(model.goods.get(use.good).category);
  const uses = model.uses(row.good).toSorted((a, b) => rank(a) - rank(b));
  const boxes = uses.length ? [{ rows: uses.map((u) => ({ key: `${key}/${u.good}`, good: u.good, options: u.options })) }] : [];
  if (focus) {
    const wanted = model.wantedBy(row.good).flatMap((w) => w.species.map((s) => ({ key: `${key}/${s.id}`, species: s.id })));
    if (wanted.length) boxes.push({ title: 'Wanted by', rows: wanted });
  }
  return boxes.length ? [{ type: 'uses', key, good: row.good, makers: [], boxes }] : [];
}

/** The good that travels along the line `edge` on its way between the centre and `row`. Both are row keys. */
export function carries(edge, row) {
  const next = row.slice(edge.length + 1).split('/')[0]; // '0:flour', or a building, or nothing
  return edge.startsWith('up') && next.includes(':') ? next.split(':')[1] : edge.split(/[:/]/).pop();
}

/** Whether `row` lies behind `edge`. Crafting, gathering and finding share a key, so the type of the line decides between them. */
export function feeds(edge, row) {
  if (row === edge.key) return true;
  if (!row.startsWith(`${edge.key}/`)) return false;
  const next = row.slice(edge.key.length + 1).split('/')[0];
  return edge.type === 'uses' || edge.type === (next.includes(':') ? 'ingredients' : next.startsWith('?') ? 'chance' : 'sources');
}

// ---- tree positions -------------------------------------------------------------------------

/** Sizes a stack and everything behind it. Offsets are relative to the vertical centre of its cards; `lead` is the label above them. */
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
    const top = SIZE.boxPad + (box.title ? SIZE.title : 0);
    const line = box.slim ? SIZE.slim : SIZE.row;
    const h = top + box.rows.length * line + SIZE.boxPad;
    box.rows.forEach((row, n) => rowY.set(row, y + top + (n + 0.5) * line));
    parts.push({ part: 'box', box, y, h });
    y += h;
  });
  const half = y / 2;
  const lead = stack.verb ? SIZE.head + SIZE.headGap : 0;
  if (lead) parts.unshift({ part: 'head', y: -lead, h: SIZE.head });
  const rows = stack.boxes.flatMap((b) => b.rows);
  const back = settle(rows.flatMap((row) => behind(row, side, rowY.get(row) - half)));
  const own = { from: -SIZE.groupPad, to: SIZE.boxWidth[side] + SIZE.arrow.row, top: -half - lead - SIZE.groupPad, bottom: half + SIZE.groupPad };
  return { stack, parts, half, lead, back, shape: [own, ...shapeOf(back, SIZE.boxWidth[side])] };
}

/**
 * What a node takes up, as rectangles: itself first, then the lines and nodes behind it. `from` and `to` count outwards from
 * the side of the node that faces the centre, `top` and `bottom` from its middle.
 */
function shapeOf({ kids, trunks, reach }, width) {
  if (!kids.length) return [];
  const all = [...trunks.values()];
  const lines = { from: width + SIZE.gap / 2 - SIZE.lane, to: width + reach - SIZE.gap / 2 + SIZE.lane, top: Math.min(...all.map((t) => t.top)), bottom: Math.max(...all.map((t) => t.bottom)), lines: true };
  const nodes = kids.flatMap((kid) => kid.shape.map((s) => ({ ...s, from: s.from + width + reach, to: s.to + width + reach, top: s.top + kid.y, bottom: s.bottom + kid.y })));
  return [lines, ...nodes];
}

/** The stacks behind a row. Together, with their labels, they want to be centred on the row's line, at the height `at`. */
function behind(row, side, at) {
  const nodes = (row[side] ?? []).map((stack) => measure(stack, side));
  const above = (i) => (i ? SIZE.orGap + 2 * SIZE.groupPad + nodes[i].lead : 0);
  let top = at + ((nodes[0]?.lead ?? 0) - nodes.reduce((sum, n, i) => sum + above(i) + 2 * n.half, 0)) / 2;
  return nodes.map((node, i) => {
    const want = top + above(i) + node.half;
    top = want + node.half;
    const paired = nodes.length > 1; // the backdrop around everything an OR joins
    const [side, first, last] = [paired, paired && i === 0, paired && i === nodes.length - 1].map((more) => (more ? SIZE.groupPad : 0));
    const [own, ...rest] = node.shape;
    return { row, at, want, node, shape: [{ from: own.from - side, to: own.to, top: own.top - first, bottom: own.bottom + last }, ...rest] };
  });
}

/** Puts siblings where they want to be, moved apart where they or anything behind them would overlap, and routes their lines. */
function settle(kids) {
  kids.forEach((kid, i) => {
    kid.y = kid.want;
    for (const above of kids.slice(0, i)) {
      above.shape.forEach((a, m) => kid.shape.forEach((b, n) => {
        if (a.from >= b.to || b.from >= a.to) return; // side by side
        const joined = m === 0 && n === 0 && above.row === kid.row;
        const gap = joined ? SIZE.orGap : a.lines || b.lines ? SIZE.stackGap / 2 : SIZE.stackGap;
        kid.y = Math.max(kid.y, above.y + a.bottom + gap - b.top);
      }));
    }
  });
  const drift = kids.reduce((sum, k) => sum + k.want - k.y, 0) / (kids.length || 1);
  for (const kid of kids) kid.y += drift;
  const trunks = route(kids);
  return { kids, trunks, reach: SIZE.gap + SIZE.lane * Math.max(0, ...[...trunks.values()].map((t) => t.lane)) };
}

/**
 * Where lines leave their nodes and bend. A node that is level with its row gets a straight line. Lines to the same row
 * share a trunk, and where two trunks would overlap, one moves a lane further from the rows so that nothing crosses.
 */
function route(kids) {
  const trunks = new Map(); // row -> the vertical stretch its lines need
  for (const kid of kids) {
    const { half, lead } = kid.node;
    const [top, bottom] = [kid.y - half - lead - SIZE.groupPad, kid.y + half + SIZE.groupPad]; // of its backdrop
    const level = kid.at > top + SIZE.corner && kid.at < bottom - SIZE.corner;
    kid.from = level ? kid.at : (top + bottom) / 2;
    const trunk = trunks.get(kid.row) ?? { at: kid.at, top: kid.at, bottom: kid.at, lane: 0 };
    trunk.top = Math.min(trunk.top, kid.from);
    trunk.bottom = Math.max(trunk.bottom, kid.from);
    trunks.set(kid.row, trunk);
  }
  const list = [...trunks.values()]; // from top to bottom
  for (let pass = 0; pass < list.length; pass++) {
    list.forEach((upper, i) => list.slice(i + 1).forEach((lower) => {
      if (upper.bottom + SIZE.corner <= lower.top) return;
      const [near, far] = upper.bottom === upper.at ? [upper, lower] : [lower, upper];
      far.lane = Math.max(far.lane, near.lane + 1);
    }));
  }
  return trunks;
}

export function layoutTree({ center }) {
  const boxes = [];
  const groups = []; // backdrops: one behind each node, and one around those that an OR joins
  const edges = [];
  const card = center.focus.kind === 'good';
  const w = card ? SIZE.card.w : SIZE.centerWidth;
  const h = card ? SIZE.card.h : SIZE.centerPad.top + center.rows.length * SIZE.centerRow + SIZE.centerPad.bottom;
  const main = { x: -w / 2, y: -h / 2, w, h, side: 'center', part: card ? 'card' : 'list', focus: center.focus, rows: center.rows };
  boxes.push(main);
  const rowAt = (i) => (card ? 0 : -h / 2 + SIZE.centerPad.top + (i + 0.5) * SIZE.centerRow);

  const place = (node, x, y, side) => {
    const w = SIZE.boxWidth[side];
    const left = side === 'up' ? x - w : x;
    const top = y - node.half;
    for (const p of node.parts) boxes.push({ ...p, x: left, y: top + p.y, w, side, stack: node.stack });
    groups.push({ key: `${node.stack.key}|group`, stacks: [node.stack], ...around(left, w, top - node.lead, y + node.half, SIZE.groupPad) });
    connect(node.back, side === 'up' ? left : left + w, y, side, (kid) => kid.row.key);
  };
  const connect = ({ kids, trunks, reach }, near, y, side, keyOf, arrow = SIZE.arrow.row) => {
    const out = side === 'up' ? -1 : 1;
    const far = near + out * reach;
    for (const kid of kids) {
      const joined = kids.filter((k) => k.row === kid.row);
      if (side === 'up' && joined.length > 1 && joined[0] === kid) {
        const last = joined.at(-1);
        groups.push({
          key: `${kid.node.stack.key}|either`, either: true, stacks: joined.map((k) => k.node.stack),
          ...around(far - SIZE.boxWidth.up, SIZE.boxWidth.up, y + kid.y - kid.node.half - kid.node.lead, y + last.y + last.node.half, 2 * SIZE.groupPad),
        });
      }
      const [rowY, stackY] = [y + kid.at, y + kid.y];
      edges.push({
        side, type: kid.node.stack.type, key: keyOf(kid), x1: far - out * SIZE.groupPad, y1: y + kid.from, x2: near, y2: rowY, end: near + out * (arrow + 2), mid: near + out * (SIZE.gap / 2 + SIZE.lane * trunks.get(kid.row).lane),
        top: stackY - kid.node.half - kid.node.lead - SIZE.groupPad, bottom: stackY + kid.node.half + SIZE.groupPad,
      });
      place(kid.node, far, stackY, side);
    }
  };
  for (const side of ['up', 'down']) {
    const back = settle(center.rows.flatMap((row, i) => behind(row, side, rowAt(i))));
    connect(back, side === 'up' ? main.x : main.x + w, 0, side, (kid) => kid.row[`${side}Key`], SIZE.arrow.center);
  }
  return { center: main, boxes, groups, edges, bounds: bounds([...boxes, ...groups]) };
}

const around = (x, w, top, bottom, pad) => ({ x: x - pad, y: top - pad, w: w + 2 * pad, h: bottom - top + 2 * pad });

function bounds(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
