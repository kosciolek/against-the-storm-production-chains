// Turns a focus into a tree of ingredient and use stacks, and gives everything a position. Pure: no DOM.

export const SIZE = {
  row: 46, slim: 28, split: 11, boxPad: 9, title: 26, head: 22, headGap: 4, groupPad: 10, boxWidth: { up: 300, down: 224 }, maker: 25, join: 32, stackGap: 32, kinGap: 16, wayGap: 20,
  arrow: { row: 22, center: 16 }, gap: 104, lane: 20, corner: 14, step: 18, // how far arrows stick out, and room between columns, plus one lane for each line that has to bend
  slot: { gap: 12, plus: 44 }, // room between collapsed nodes: between alternatives, and for the + where other alternatives begin
  header: 44, headerGap: 6, // the bar with the icon and the name at the top of every node: all that is left of a collapsed one
  badge: { w: 212, h: 200, gap: 36, frame: 4 }, centerRow: 66, centerWidth: 290, centerPad: { top: 64, bottom: 30 },
};
const CATEGORIES = ['food', 'consumable', 'building', 'crafting', 'fuel', 'trade'];

/**
 * The page of a good is centred on its own recipe, the page of a building or species on a list of goods.
 * Everything opens by itself, except raw goods and goods already opened nearer the centre.
 * focus:   { kind: 'good' | 'building' | 'species', id }
 * options: toggled   Map of row key -> true (opened by hand) or false (closed by hand)
 *          makers    Map of good -> building id whose amounts to show
 *          lines     whether nodes are collapsed into one line, unless changed by hand
 * A line has no arrows, so everything behind it is shown, as lines.
 */
export function buildTree(model, focus, { toggled = new Map(), makers = new Map(), lines = false } = {}) {
  const center = { focus, rows: centerRows(model, focus) };
  const seeds = center.rows.map((r) => r.good);

  for (const side of ['up', 'down']) {
    const opened = new Set(seeds);
    let level = center.rows.map((row) => ({ row, key: (row[`${side}Key`] = `${side}:${row.good}`), root: true }));
    while (level.length) {
      const next = [];
      for (const { row, key, root, extra, under } of level) {
        const stacks = side === 'up' ? originsOf(model, row, key, root && focus, makers) : usesOf(model, row, key, root && focus);
        const main = root && side === 'up' && focus.kind === 'good'; // what the page is about
        if (main) for (const stack of stacks) stack.main = true;
        row[root ? `${side}Expandable` : 'expandable'] = stacks.length > 0 && !main;
        const auto = root || (!extra && !model.isRaw(row.good) && !opened.has(row.good));
        const open = under || (stacks.length > 0 && (main || (toggled.get(key) ?? (auto || lines))));
        const line = !main && (!stacks.length || (toggled.get(`${key}|line`) ?? (lines || (under && !auto))));
        row[side] = !open ? null : line ? [lineOf(stacks, row, key, side)] : stacks;
        if (auto) opened.add(row.good);
        if (!open && !auto) continue; // what was closed by hand counts as open, so that it does not open somewhere else instead
        for (const stack of stacks) for (const box of stack.boxes) for (const child of box.rows) if (child.good) {
          if (!lines && !line) delete child.slot; // open recipes side by side: the cards show which goods are alternatives
          next.push({ row: child, key: child.key, extra: !auto, under: open && line });
        }
      }
      level = next;
    }
  }
  return { center };
}

/** All ways to get or use a good, as one line. */
function lineOf(stacks, { good }, key, side) {
  return { type: 'line', key, good, side, makers: [], boxes: [], ways: stacks.length, rows: stacks.flatMap((s) => s.boxes).flatMap((b) => b.rows) };
}

function centerRows(model, focus) {
  if (focus.kind === 'good') return [{ good: focus.id }];
  if (focus.kind === 'species') return model.species.get(focus.id).needs.map((n) => model.needs.get(n)).map((need) => ({ good: need.good, need }));
  const building = model.buildings.get(focus.id);
  return building.recipes.map((r) => ({ good: r.good, recipe: r, need: model.needs.get(r.need) }));
}

/** Where a good comes from: a stack for crafting it and one for gathering it. */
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
      rows: slot.map((good) => ({ key: `${key}/${i}:${good}`, good, slot: i, amount: maker.amounts[i][good] })),
    }));
    stacks.push({ type: 'ingredients', key, good: row.good, verb: own ? undefined : 'Craft', maker, makers: own ? [] : recipe.makers, boxes });
  }
  const ways = own ? [] : model.harvests(row.good);
  if (ways.length) {
    const rows = ways.flatMap(({ places, makers, amount }, i) => {
      const slim = places.length > 0; // places, with the buildings that harvest them below
      const split = i > 0 && (slim || ways[i - 1].places.length > 0);
      return [
        ...places.map((place) => ({ key: `${key}/?${place.id}`, place, slim })),
        ...makers.map(({ building, recipe: r, time }) => ({ key: `${key}/${building.id}${slim ? `@${i}` : ''}`, building: building.id, amount, time, stars: r.stars, note: slim ? undefined : r.note, slim })),
      ].map((x, n) => ({ ...x, split: split && n === 0 }));
    });
    stacks.push({ type: 'sources', key: `${key}|sources`, good: row.good, verb: 'Gather', makers: [], boxes: [{ rows }] });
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

// ---- tree positions -------------------------------------------------------------------------

/** The node that a row is part of, by its key. Nodes have the key of the row they belong to. */
export const nodeOf = (row) => (row.includes('/') ? row.slice(0, row.lastIndexOf('/')) : 'center');

/** Sizes a stack and everything behind it. Offsets are relative to the vertical centre of its cards; `lead` is the label above them, `over` that and the header. */
function measure(stack, side) {
  const w = SIZE.boxWidth[side];
  if (stack.type === 'line') {
    const half = SIZE.header / 2 - SIZE.groupPad;
    const rows = stack.rows.filter((row) => row[side]);
    const apart = Math.min(10, 28 / Math.max(1, rows.length - 1)); // their lines end side by side
    const back = settle(rows.flatMap((row, i) => behind(row, side, (i - (rows.length - 1) / 2) * apart, row.slot)));
    const own = { from: -SIZE.groupPad, to: w + SIZE.groupPad, top: -half - SIZE.groupPad, bottom: half + SIZE.groupPad, thin: true };
    return { stack, parts: [], rowY: new Map(), half, lead: 0, back, shape: [own, ...shapeOf(back, w)] };
  }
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
    let h = top;
    for (const row of box.rows) {
      const line = row.slim ? SIZE.slim : SIZE.row;
      if (row.split) h += SIZE.split;
      rowY.set(row, y + h + line / 2);
      h += line;
    }
    h += SIZE.boxPad;
    parts.push({ part: 'box', box, y, h });
    y += h;
  });
  const half = y / 2;
  const lead = stack.verb ? SIZE.head + SIZE.headGap : 0;
  if (lead) parts.unshift({ part: 'head', y: -lead, h: SIZE.head });
  const rows = stack.boxes.flatMap((b) => b.rows);
  const back = settle(rows.flatMap((row) => behind(row, side, rowY.get(row) - half, row.slot)));
  const own = { from: -SIZE.groupPad, to: w + SIZE.arrow.row, top: -half - lead - SIZE.groupPad, bottom: half + SIZE.groupPad };
  return { stack, parts, rowY, half, lead, back, shape: [own, ...shapeOf(back, w)] };
}

/**
 * What a node takes up, as rectangles: itself first, then the lines and nodes behind it. `from` and `to` count outwards from
 * the side of the node that faces the centre, `top` and `bottom` from its middle.
 */
function shapeOf({ kids, sections, reach }, width) {
  if (!kids.length) return [];
  const lines = { from: width + SIZE.gap / 2 - SIZE.lane, to: width + reach - SIZE.gap / 2 + SIZE.lane, top: Math.min(...sections.map((s) => Math.min(s.at, s.from))), bottom: Math.max(...sections.map((s) => Math.max(s.at, s.from))), lines: true };
  const nodes = kids.flatMap((kid) => kid.shape.map((s) => ({ ...s, from: s.from + width + reach, to: s.to + width + reach, top: s.top + kid.y, bottom: s.bottom + kid.y, depth: (s.depth ?? 0) + 1 })));
  return [lines, ...nodes];
}

/** The stacks behind a row. Together, with their labels, they want to be centred on the row's line, at the height `at`. `slot` says which of them are alternatives, if nothing else shows it. */
function behind(row, side, at, slot) {
  const nodes = (row[side] ?? []).map((stack) => measure(stack, side));
  nodes.forEach((n, i) => { n.over = n.lead + (i || n.stack.type === 'line' ? 0 : SIZE.header + SIZE.headerGap - SIZE.groupPad); });
  const above = (i) => (i ? SIZE.wayGap + nodes[i].lead : 0);
  let top = at + ((nodes[0]?.over ?? 0) - nodes.reduce((sum, n, i) => sum + above(i) + 2 * n.half, 0)) / 2;
  return nodes.map((node, i) => {
    const want = top + above(i) + node.half;
    top = want + node.half;
    const [own, ...rest] = node.shape;
    return { row, at, slot, want, node, shape: [{ ...own, top: own.top - node.over + node.lead }, ...rest] };
  });
}

/** Puts siblings where they want to be, moved apart where they or anything behind them would overlap, and routes their lines. */
function settle(kids) {
  kids.forEach((kid, i) => {
    kid.y = kid.want;
    for (const above of kids.slice(0, i)) {
      above.shape.forEach((a, m) => kid.shape.forEach((b, n) => {
        if (a.from >= b.to || b.from >= a.to) return; // side by side
        const siblings = m === 0 && n === 0;
        let gap = SIZE.slot.plus + SIZE.kinGap * Math.max(a.depth ?? 0, b.depth ?? 0, 1); // the more distantly related, the further apart, and always further than a +
        if (a.lines || b.lines) gap = SIZE.stackGap / 2;
        if (siblings && !kid.row.upKey) gap = a.thin && b.thin ? SIZE.slot.gap : SIZE.stackGap; // the goods on a list have nothing to do with each other
        if (siblings && above.slot !== kid.slot) gap = SIZE.slot.plus;
        if (siblings && above.row === kid.row) gap = SIZE.wayGap - 2 * SIZE.groupPad;
        kid.y = Math.max(kid.y, above.y + a.bottom + gap - b.top);
      }));
    }
  });
  const drift = kids.reduce((sum, k) => sum + k.want - k.y, 0) / (kids.length || 1);
  for (const kid of kids) kid.y += drift;
  const sections = route(kids);
  const slots = [...new Set(kids.map((kid) => kid.slot))].filter((slot) => slot !== undefined).map((slot) => {
    const own = sections.filter((s) => s.nodes[0].slot === slot);
    return { slot, key: own[0].row.key, top: own[0].top, bottom: own.at(-1).bottom };
  });
  return { kids, sections, slots, reach: SIZE.gap + SIZE.lane * Math.max(0, ...sections.map((s) => s.lane)) };
}

/**
 * Groups nodes into sections, one for each row: all ways to get or use its good. A section has one line to its row,
 * straight if it is level with the row. Where two lines would run beside each other, one bends a lane further from the rows
 * so that nothing crosses.
 */
function route(kids) {
  const sections = [...new Set(kids.map((kid) => kid.row))].map((row) => {
    const nodes = kids.filter((kid) => kid.row === row);
    const [first, last] = [nodes[0], nodes.at(-1)];
    const { at } = first;
    const [top, bottom] = [first.y - first.node.half - first.node.over - SIZE.groupPad, last.y + last.node.half + SIZE.groupPad];
    const level = at > top + SIZE.corner && at < bottom - SIZE.corner;
    const middle = (top + bottom) / 2;
    const from = level ? at : Math.abs(middle - at) >= SIZE.step ? middle : at + (middle < at ? -SIZE.step : SIZE.step); // far enough for a full curve
    return { row, nodes, at, top, bottom, from, lane: 0 };
  });
  for (let pass = 0; pass < sections.length; pass++) {
    sections.forEach((upper, i) => sections.slice(i + 1).forEach((lower) => {
      if (Math.max(upper.at, upper.from) + SIZE.corner <= Math.min(lower.at, lower.from)) return;
      const [near, far] = upper.from <= upper.at ? [upper, lower] : [lower, upper];
      far.lane = Math.max(far.lane, near.lane + 1);
    }));
  }
  return sections; // from top to bottom
}

export function layoutTree({ center }) {
  const boxes = [];
  const groups = []; // the backdrop of each node
  const edges = [];
  const pluses = []; // between collapsed nodes, where the alternatives for one ingredient end and those for the next begin
  const places = new Map(); // node key -> where its backdrop is

  const place = (node, x, y, side) => {
    const w = SIZE.boxWidth[side];
    const left = side === 'up' ? x - w : x;
    const top = y - node.half;
    for (const p of node.parts) boxes.push({ ...p, x: left, y: top + p.y, w, side, stack: node.stack });
    connect(node.back, side === 'up' ? left : left + w, y, side, (row) => row.key, node.stack.type === 'line' ? SIZE.groupPad - 2 : SIZE.arrow.row);
  };
  /** Draws the nodes of a section, with their sides towards the centre at `x`. */
  const draw = ({ nodes, top, bottom }, x, y, side) => {
    const w = SIZE.boxWidth[side];
    const { stack } = nodes[0].node;
    const key = stack.key.split('|')[0];
    const at = { x: (side === 'up' ? x - w : x) - SIZE.groupPad, y: y + top, w: w + 2 * SIZE.groupPad, h: bottom - top };
    places.set(key, at);
    groups.push({ key: `${key}|back`, stacks: nodes.map((n) => n.node.stack), ...at });
    boxes.push({ part: 'header', side, stack, rows: stack.rows ?? nodes.flatMap((n) => n.node.stack.boxes).flatMap((b) => b.rows), ...at, h: SIZE.header });
    for (const { node, y: offset } of nodes) place(node, x, y + offset, side);
  };
  const connect = ({ sections, slots, reach }, near, y, side, keyOf, arrow = SIZE.arrow.row) => {
    const out = side === 'up' ? -1 : 1;
    const far = near + out * reach;
    slots.forEach(({ key, slot, top }, i) => {
      if (i) pluses.push({ key: `${nodeOf(key)}|plus${slot}`, first: key, x: far + (side === 'up' ? -SIZE.boxWidth.up : 0), y: y + (slots[i - 1].bottom + top - SIZE.join) / 2, w: SIZE.boxWidth[side], h: SIZE.join });
    });
    for (const section of sections) {
      const { row, at, from, lane, top, bottom } = section;
      edges.push({ side, key: keyOf(row), x1: far - out * SIZE.groupPad, y1: y + from, x2: near, y2: y + at, end: near + out * (arrow + 2), mid: near + out * (SIZE.gap / 2 + SIZE.lane * lane), top: y + top, bottom: y + bottom });
      draw(section, far, y, side);
    }
  };
  const behindAll = (side, rowAt) => settle(center.rows.flatMap((row, i) => behind(row, side, rowAt(i))));
  let main;
  let badge; // the icon above the main recipe
  if (center.focus.kind === 'good') {
    const [own] = behindAll('up', () => 0).sections;
    const w = SIZE.boxWidth.up;
    main = { x: -w / 2 - SIZE.groupPad, y: own.top, w: w + 2 * SIZE.groupPad, h: own.bottom - own.top };
    badge = { x: -SIZE.badge.w / 2, y: main.y - SIZE.badge.gap - SIZE.badge.h, w: SIZE.badge.w, h: SIZE.badge.h };
    draw(own, w / 2, 0, 'up');
    connect(behindAll('down', () => 0), main.x + main.w, 0, 'down', (row) => row.downKey, SIZE.arrow.center);
  } else {
    const [w, h] = [SIZE.centerWidth, SIZE.centerPad.top + center.rows.length * SIZE.centerRow + SIZE.centerPad.bottom];
    const rowAt = (i) => -h / 2 + SIZE.centerPad.top + (i + 0.5) * SIZE.centerRow;
    main = { x: -w / 2, y: -h / 2, w, h };
    boxes.push({ ...main, side: 'center', part: 'list', focus: center.focus, rows: center.rows });
    for (const side of ['up', 'down']) {
      connect(behindAll(side, rowAt), side === 'up' ? main.x : main.x + w, 0, side, (row) => row[`${side}Key`], SIZE.arrow.center);
    }
  }
  places.set('center', main);
  return { center: { ...main, focus: center.focus, rows: center.rows }, badge, boxes, groups, edges, pluses, places, bounds: bounds([...boxes, ...groups, ...pluses, ...(badge ? [around(badge.x, badge.w, badge.y, badge.y + badge.h, SIZE.badge.frame)] : [])]) };
}

const around = (x, w, top, bottom, pad) => ({ x: x - pad, y: top - pad, w: w + 2 * pad, h: bottom - top + 2 * pad });

function bounds(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
