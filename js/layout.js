// Turns a focus into a tree of ingredient and use stacks, and gives everything a position. Pure: no DOM.

export const SIZE = {
  row: 46, boxPad: 9, title: 26, head: 26, headGap: 4, groupPad: 10, boxWidth: { up: 300, down: 224 }, maker: 25, join: 32, stackGap: 32, orGap: 44,
  gap: 64, lane: 9, // room between columns, plus one lane for each line that has to bend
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

/** Where a good comes from: a stack for crafting it, and another for gathering it. */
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
  const sources = focus?.kind === 'good' || (maker && !own) ? model.sources(row.good) : [];
  if (sources.length) {
    const rows = sources.map(({ building, recipe: r }) => ({ key: `${key}/${building.id}`, building: building.id, stars: r.stars }));
    stacks.push({ type: 'sources', key: `${key}|sources`, good: row.good, verb: 'Gather', makers: [], boxes: [{ join: maker ? 'OR' : null, rows }] });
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

/** Whether `row` lies behind `edge`. Crafting and gathering share a key, so the type of the line decides between them. */
export function feeds(edge, row) {
  if (row === edge.key) return true;
  if (!row.startsWith(`${edge.key}/`)) return false;
  const crafted = row.slice(edge.key.length + 1).split('/')[0].includes(':');
  return edge.type === 'uses' || crafted === (edge.type === 'ingredients');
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
    const h = top + box.rows.length * SIZE.row + SIZE.boxPad;
    box.rows.forEach((row, n) => rowY.set(row, y + top + (n + 0.5) * SIZE.row));
    parts.push({ part: 'box', box, y, h });
    y += h;
  });
  const half = y / 2;
  const lead = stack.verb ? SIZE.head + SIZE.headGap : 0;
  if (lead) parts.unshift({ part: 'head', y: -lead, h: SIZE.head });
  const rows = stack.boxes.flatMap((b) => b.rows);
  const kids = spread(rows.flatMap((row) => behind(row, side, rowY.get(row) - half)));
  return { stack, parts, half, lead, rowY, kids, ...extent(kids, half + lead + SIZE.groupPad, half + SIZE.groupPad) };
}

/** The stacks behind a row. Together they want to be centred on the row's line, at the height `at`. */
function behind(row, side, at) {
  const nodes = (row[side] ?? []).map((stack) => measure(stack, side));
  const above = (i) => (i ? SIZE.orGap + 2 * SIZE.groupPad + nodes[i].lead : 0);
  let top = at - nodes.reduce((sum, n, i) => sum + above(i) + 2 * n.half, 0) / 2;
  return nodes.map((node, i) => {
    const want = top + above(i) + node.half;
    top = want + node.half;
    const paired = nodes.length > 1; // the backdrop around both sides of an OR
    const [first, last] = [paired && i === 0, paired && i === nodes.length - 1].map((edge) => (edge ? SIZE.groupPad : 0));
    return { row, at, want, node, top: node.top + first, bottom: node.bottom + last };
  });
}

/** Moves siblings apart until none overlap, keeping the group centred on where they want to be. */
function spread(kids) {
  let floor = -Infinity;
  for (const [i, kid] of kids.entries()) {
    const gap = kids[i - 1]?.row === kid.row ? SIZE.orGap : SIZE.stackGap;
    kid.y = Math.max(kid.want, floor + gap + kid.top);
    floor = kid.y + kid.bottom;
  }
  const drift = kids.reduce((sum, k) => sum + k.want - k.y, 0) / (kids.length || 1);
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
  top: Math.max(top, ...kids.map((k) => k.top - k.y)),
  bottom: Math.max(bottom, ...kids.map((k) => k.bottom + k.y)),
});

export function layoutTree({ center }) {
  const boxes = [];
  const groups = []; // backdrops: one behind each node on the left, and one around the two that an OR joins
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
    if (side === 'up') groups.push({ key: `${node.stack.key}|group`, stacks: [node.stack], ...around(left, w, top - node.lead, y + node.half, SIZE.groupPad) });
    connect(node.kids, side === 'up' ? left : left + w, y, side, (kid) => kid.row.key);
  };
  const connect = (kids, near, y, side, keyOf) => {
    const out = side === 'up' ? -1 : 1;
    const lanes = assignLanes(kids);
    const far = near + out * (SIZE.gap + SIZE.lane * Math.max(0, ...lanes.values()));
    for (const [i, kid] of kids.entries()) {
      const next = kids[i + 1];
      if (side === 'up' && next?.row === kid.row) {
        const [a, b] = [kid.node, next.node];
        groups.push({ key: `${a.stack.key}|either`, either: true, stacks: [a.stack, b.stack], ...around(far - SIZE.boxWidth.up, SIZE.boxWidth.up, y + kid.y - a.half - a.lead, y + next.y + b.half, 2 * SIZE.groupPad) });
      }
      const [rowY, stackY] = [y + kid.at, y + kid.y];
      edges.push({
        side, type: kid.node.stack.type, key: keyOf(kid), x1: far, y1: stackY, x2: near, y2: rowY, mid: near + out * (36 + SIZE.lane * lanes.get(kid)),
        top: stackY - kid.node.half, bottom: stackY + kid.node.half,
      });
      place(kid.node, far, stackY, side);
    }
  };
  for (const side of ['up', 'down']) {
    const kids = spread(center.rows.flatMap((row, i) => behind(row, side, rowAt(i))));
    connect(kids, side === 'up' ? main.x : main.x + w, 0, side, (kid) => kid.row[`${side}Key`]);
  }
  return { center: main, boxes, groups, edges, bounds: bounds([...boxes, ...groups]) };
}

const around = (x, w, top, bottom, pad) => ({ x: x - pad, y: top - pad, w: w + 2 * pad, h: bottom - top + 2 * pad });

function bounds(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
