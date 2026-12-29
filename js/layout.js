// Turns a focus into a tree of ingredient and use stacks, and gives everything a position. Pure: no DOM.

export const SIZE = {
  row: 46, slim: 28, split: 11, boxPad: 9, title: 26, head: 26, headGap: 4, groupPad: 10, boxWidth: { up: 300, down: 224 }, maker: 25, join: 32, stackGap: 32, orGap: 44, lineGap: 12,
  arrow: { row: 22, center: 16 }, gap: 104, lane: 20, corner: 14, step: 18, // how far arrows stick out, and room between columns, plus one lane for each line that has to bend
  line: { h: 24, w: 210, wide: 312 }, fold: 22, // a node collapsed into one line, and the button for that
  mainHead: 36, badge: { w: 212, h: 200, gap: 36, frame: 4 }, centerRow: 66, centerWidth: 290, centerPad: { top: 64, bottom: 30 },
};
const CATEGORIES = ['food', 'consumable', 'building', 'crafting', 'fuel', 'trade'];

/**
 * The page of a good is centred on its own recipe, the page of a building or species on a list of goods.
 * Everything opens by itself, except raw goods and goods already opened nearer the centre.
 * focus:   { kind: 'good' | 'building' | 'species', id }
 * options: toggled   Map of row key -> true (opened by hand) or false (closed by hand)
 *          makers    Map of good -> building id whose amounts to show
 *          lines     whether nodes are collapsed into one line, unless changed by hand
 *          variant   what is behind a collapsed node: 'a' nothing, 'b' everything, 'c' the same as behind an open one
 */
export function buildTree(model, focus, { toggled = new Map(), makers = new Map(), lines = false, variant = null } = {}) {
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
        const all = variant === 'b' && (lines || under); // a line has no arrows, so everything behind it is shown, as lines
        const open = stacks.length > 0 ? main || (variant === 'b' && under) || (toggled.get(key) ?? (auto || all)) : variant === 'b' && under;
        const line = variant && !main && (toggled.get(`${key}|line`) ?? (lines || (all && !auto))); // collapsed into one line
        if (variant) row.step = SIZE.step;
        row[side] = !open ? null : line || !stacks.length ? [lineOf(stacks, row, key, side, variant)] : stacks;
        if (auto) opened.add(row.good);
        if (!open && !auto) continue; // what was closed by hand counts as open, so that it does not open somewhere else instead
        for (const stack of stacks) for (const box of stack.boxes) for (const child of box.rows) if (child.good) next.push({ row: child, key: child.key, extra: !auto, under: open && line });
      }
      level = next;
    }
  }
  return { center };
}

/** All ways to get or use a good, as one line. In variant a, what lies behind is hidden; otherwise it hangs on the line. */
function lineOf(stacks, { good }, key, side, variant) {
  return { type: 'line', key, good, side, variant, makers: [], boxes: [], stacks, rows: stacks.flatMap((s) => s.boxes).flatMap((b) => b.rows) };
}
const nodesBehind = (rows, side) => rows.reduce((sum, row) => sum + (row[side] ? 1 + nodesBehind(rowsOf(row[side]), side) : 0), 0);
const rowsOf = (stacks) => stacks.flatMap((s) => s.rows ?? s.boxes.flatMap((b) => b.rows));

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
      rows: slot.map((good) => ({ key: `${key}/${i}:${good}`, good, amount: maker.amounts[i][good] })),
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

// ---- tree positions -------------------------------------------------------------------------

const widthOf = (stack, side) => (stack.type !== 'line' ? SIZE.boxWidth[side] : stack.variant === 'c' && side === 'up' ? SIZE.line.wide : SIZE.line.w);
/** How wide each column is, from the centre outwards: as wide as its widest node. */
function columnsOf(rows, side) {
  const stacks = rows.flatMap((row) => row[side] ?? []);
  if (!stacks.length) return [];
  return [Math.max(...stacks.map((s) => widthOf(s, side))), ...columnsOf(rowsOf(stacks.filter((s) => s.variant !== 'a')), side)];
}

/** Sizes a stack, `w` wide, and everything behind it. `columns` are the widths of its own column and of those behind. Offsets are relative to the vertical centre of its cards; `lead` is the label above them. */
function measure(stack, side, w, columns) {
  if (stack.type === 'line') {
    const half = SIZE.line.h / 2;
    const rows = stack.variant === 'a' ? [] : stack.rows.filter((row) => row[side]);
    stack.hidden = stack.variant === 'a' ? nodesBehind(stack.rows, side) : 0;
    const apart = Math.min(10, 28 / Math.max(1, rows.length - 1)); // their lines end side by side
    const back = settle(rows.flatMap((row, i) => behind(row, side, (i - (rows.length - 1) / 2) * apart, columns.slice(1))));
    const own = { from: -SIZE.groupPad, to: w + SIZE.groupPad, top: -half - SIZE.groupPad, bottom: half + SIZE.groupPad, thin: true };
    return { stack, w, column: columns[0], parts: [{ part: 'line', y: 0, h: SIZE.line.h }], rowY: new Map(), half, lead: 0, back, shape: [own, ...shapeOf(back, columns[0])] };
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
  const head = stack.main ? SIZE.mainHead : SIZE.head;
  const lead = stack.verb ? head + SIZE.headGap : 0;
  if (lead) parts.unshift({ part: 'head', y: -lead, h: head });
  const rows = stack.boxes.flatMap((b) => b.rows);
  const back = settle(rows.flatMap((row) => behind(row, side, rowY.get(row) - half, columns.slice(1))));
  const own = { from: -SIZE.groupPad, to: w + SIZE.arrow.row, top: -half - lead - SIZE.groupPad, bottom: half + SIZE.groupPad };
  return { stack, w, column: columns[0], parts, rowY, half, lead, back, shape: [own, ...shapeOf(back, columns[0])] };
}

/**
 * What a node takes up, as rectangles: itself first, then the lines and nodes behind it. `from` and `to` count outwards from
 * the side of the node that faces the centre, `top` and `bottom` from its middle.
 */
function shapeOf({ kids, sections, reach }, width) {
  if (!kids.length) return [];
  const lines = { from: width + SIZE.gap / 2 - SIZE.lane, to: width + reach - SIZE.gap / 2 + SIZE.lane, top: Math.min(...sections.map((s) => Math.min(s.at, s.from))), bottom: Math.max(...sections.map((s) => Math.max(s.at, s.from))), lines: true };
  const nodes = kids.flatMap((kid) => kid.shape.map((s) => ({ ...s, from: s.from + width + reach, to: s.to + width + reach, top: s.top + kid.y, bottom: s.bottom + kid.y })));
  return [lines, ...nodes];
}

/** The stacks behind a row. Together, with their labels, they want to be centred on the row's line, at the height `at`. */
function behind(row, side, at, columns) {
  const nodes = (row[side] ?? []).map((stack) => measure(stack, side, widthOf(stack, side), columns));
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
        const gap = joined ? SIZE.orGap : a.thin && b.thin ? SIZE.lineGap : a.lines || b.lines ? SIZE.stackGap / 2 : SIZE.stackGap;
        kid.y = Math.max(kid.y, above.y + a.bottom + gap - b.top);
      }));
    }
  });
  const drift = kids.reduce((sum, k) => sum + k.want - k.y, 0) / (kids.length || 1);
  for (const kid of kids) kid.y += drift;
  const sections = route(kids);
  return { kids, sections, reach: SIZE.gap + SIZE.lane * Math.max(0, ...sections.map((s) => s.lane)) };
}

/**
 * Groups nodes into sections, one for each row: a single node, or all that an OR joins. A section has one line to its row,
 * straight if it is level with the row. Where two lines would run beside each other, one bends a lane further from the rows
 * so that nothing crosses.
 */
function route(kids) {
  const sections = [...new Set(kids.map((kid) => kid.row))].map((row) => {
    const nodes = kids.filter((kid) => kid.row === row);
    const [first, last] = [nodes[0], nodes.at(-1)];
    const pad = nodes.length > 1 ? 2 * SIZE.groupPad : SIZE.groupPad; // an OR has a backdrop around those of its nodes
    const { at } = first;
    const [top, bottom] = [first.y - first.node.half - first.node.lead - pad, last.y + last.node.half + pad];
    const level = at > top + SIZE.corner && at < bottom - SIZE.corner;
    const middle = (top + bottom) / 2;
    const step = row.step ?? 0; // far enough for a full curve
    const from = level ? at : Math.abs(middle - at) >= step ? middle : at + (middle < at ? -step : step);
    return { row, nodes, pad, at, top, bottom, from, lane: 0 };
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
  const groups = []; // backdrops: one behind each node, and one around those that an OR joins
  const edges = [];
  const folds = []; // the buttons that collapse a node into one line
  const spots = new Map(); // row key -> where the row is

  const place = (node, x, y, side) => {
    const { w } = node;
    const left = side === 'up' ? x - w : x;
    const top = y - node.half;
    for (const p of node.parts) boxes.push({ ...p, x: left, y: top + p.y, w, side, stack: node.stack });
    groups.push({ key: `${node.stack.key}|group`, stacks: [node.stack], ...around(left, w, top - node.lead, y + node.half, SIZE.groupPad) });
    for (const [row, at] of node.rowY) {
      const line = row.slim ? SIZE.slim : SIZE.row;
      spots.set(row.key, { x: left, y: top + at - line / 2, w, h: line });
    }
    const edge = side === 'up' ? left : left + w;
    connect(node.back, side === 'up' ? x - node.column : x + node.column, edge, y, side, (row) => row.key, node.stack.type === 'line' ? SIZE.groupPad - 2 : SIZE.arrow.row);
  };
  /** Draws the nodes of a section, with their sides towards the centre at `x`. */
  const draw = ({ nodes, pad, top, bottom }, x, y, side) => {
    const { w, stack } = nodes[0].node;
    const around = { x: (side === 'up' ? x - w : x) - pad, y: y + top, w: w + 2 * pad, h: bottom - top };
    const key = stack.key.split('|')[0];
    spots.set(`${key}|line`, around);
    if (!stack.main) folds.push({ key, good: stack.good, side, line: stack.type === 'line', x: (side === 'up' ? around.x : around.x + around.w) - SIZE.fold / 2, y: around.y - SIZE.fold / 2, w: SIZE.fold, h: SIZE.fold });
    if (nodes.length > 1) groups.push({ key: `${nodes[0].node.stack.key}|either`, either: true, stacks: nodes.map((n) => n.node.stack), ...around });
    for (const { node, y: offset } of nodes) place(node, x, y + offset, side);
  };
  const connect = ({ sections, reach }, near, edge, y, side, keyOf, arrow = SIZE.arrow.row) => {
    const out = side === 'up' ? -1 : 1;
    const far = near + out * reach;
    for (const section of sections) {
      const { row, pad, at, from, lane, top, bottom } = section;
      edges.push({
        side, key: keyOf(row), x1: far - out * pad, y1: y + from, x2: edge, y2: y + at, end: edge + out * (arrow + 2), mid: near + out * (SIZE.gap / 2 + SIZE.lane * lane),
        outer: far + out * (section.nodes[0].node.w + pad), top: y + top, bottom: y + bottom,
      });
      draw(section, far, y, side);
    }
  };
  const behindAll = (side, rowAt) => settle(center.rows.flatMap((row, i) => behind(row, side, rowAt(i), columnsOf(center.rows, side))));
  let main;
  let badge; // the icon above the main recipe
  if (center.focus.kind === 'good') {
    const [own] = behindAll('up', () => 0).sections;
    const w = SIZE.boxWidth.up;
    main = { x: -w / 2 - own.pad, y: own.top, w: w + 2 * own.pad, h: own.bottom - own.top };
    badge = { x: -SIZE.badge.w / 2, y: main.y - SIZE.badge.gap - SIZE.badge.h, w: SIZE.badge.w, h: SIZE.badge.h };
    draw(own, w / 2, 0, 'up');
    spots.set(center.rows[0].downKey, main);
    connect(behindAll('down', () => 0), main.x + main.w, main.x + main.w, 0, 'down', (row) => row.downKey, SIZE.arrow.center);
  } else {
    const [w, h] = [SIZE.centerWidth, SIZE.centerPad.top + center.rows.length * SIZE.centerRow + SIZE.centerPad.bottom];
    const rowAt = (i) => -h / 2 + SIZE.centerPad.top + (i + 0.5) * SIZE.centerRow;
    main = { x: -w / 2, y: -h / 2, w, h };
    boxes.push({ ...main, side: 'center', part: 'list', focus: center.focus, rows: center.rows });
    for (const side of ['up', 'down']) {
      center.rows.forEach((row, i) => spots.set(row[`${side}Key`], { x: main.x, y: rowAt(i) - SIZE.centerRow / 2, w, h: SIZE.centerRow }));
      const edge = side === 'up' ? main.x : main.x + w;
      connect(behindAll(side, rowAt), edge, edge, 0, side, (row) => row[`${side}Key`], SIZE.arrow.center);
    }
  }
  return { center: { ...main, focus: center.focus, rows: center.rows }, badge, boxes, groups, edges, folds, spots, bounds: bounds([...boxes, ...groups, ...(badge ? [around(badge.x, badge.w, badge.y, badge.y + badge.h, SIZE.badge.frame)] : [])]) };
}

const around = (x, w, top, bottom, pad) => ({ x: x - pad, y: top - pad, w: w + 2 * pad, h: bottom - top + 2 * pad });

function bounds(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
