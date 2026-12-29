// Turns a focus into a tree of ingredient and use stacks, and gives everything a position. Pure: no DOM.

export const SIZE = {
  row: 46, slim: 28, split: 11, boxPad: 6, title: 26, head: 22, headGap: 3, groupPad: 7, boxWidth: { up: 318, down: 224 }, maker: 26, plus: 32, lineGap: 16, kinGap: 40, listGap: 60, wayGap: 14,
  gap: 104, lane: 20, corner: 14, step: 18, // room between columns, plus one lane for each line that has to bend
  slot: { gap: 12, plus: 44 }, // room between nodes behind the same one: between alternatives, and for the + where those for the next ingredient begin
  header: 50, headerGap: 3, // the bar with the name at the top of every node: all that is left of a collapsed one
  port: { pad: 8, least: 6, most: 16 }, // lines that end at the same card: room above and below them, and between two of them
  inHeader: { start: 74, letter: 9, icon: 28, plus: 22, before: 16 }, // what it needs: the margins and the large icon, then for each letter, small icon and +, and before the small icons
  arrow: { w: 40, gap: 4, torn: 24 }, // the button beside a header that shows what is behind the node, the room between them, and how far the torn-off lines reach
  mainTitle: 152, // the header of the recipe the page is about: a large icon with the name below
  centerRow: 66, centerWidth: 290, centerPad: { top: 64, bottom: 30 },
};
const CATEGORIES = ['food', 'consumable', 'building', 'crafting', 'fuel', 'trade'];

/**
 * The page of a good is centred on its own recipe, the page of a building or species on a list of goods.
 * A node is a header. It opens in two ways of its own: its card shows how to get its good, or who wants it, and behind it stand
 * nodes for each of its ingredients or uses. The main recipe always has both.
 * focus:   { kind: 'good' | 'building' | 'species', id }
 * options: open    keys of the nodes that show what is behind them, with `|card` after it of those that show their card
 */
export function buildTree(model, focus, { open = new Set() } = {}) {
  const center = { focus, rows: centerRows(model, focus) };
  for (const side of ['up', 'down']) {
    let level = center.rows.map((row) => ({ row, key: (row[`${side}Key`] = `${side}:${row.good}`), root: true }));
    while (level.length) {
      const next = [];
      for (const { row, key, root } of level) {
        const stacks = side === 'up' ? originsOf(model, row, key, root && focus) : usesOf(model, row, key, root && focus);
        if (root && !stacks.length) continue;
        const main = root && side === 'up' && focus.kind === 'good'; // what the page is about
        const now = (k) => main || open.has(k);
        const behind = stacks.some((s) => s.slots.length) ? now(key) : undefined; // nothing to show: undefined
        const card = stacks.some((s) => s.verb || s.box) ? now(`${key}|card`) : undefined;
        const kids = behind ? stacks.flatMap((s) => s.slots) : [];
        const header = { name: model.goods.get(row.good).name, slots: stacks.flatMap((s) => (s.type === 'uses' && s.box ? [...s.slots, s.box.rows] : s.slots)), behind, card };
        row[side] = card
          ? stacks.map((s) => (behind ? s : { ...s, slots: [] }))
          : [{ type: 'line', key, good: row.good, side, makers: [], slots: kids, ways: stacks.length, inside: stacks }];
        for (const stack of row[side]) if (main) stack.main = true; else stack.header = header;
        for (const child of kids.flat()) next.push({ row: child, key: child.key });
      }
      level = next;
    }
  }
  return { center };
}

/** What to open next, in the form of `open`: all that is still closed on the level nearest to the centre where anything is. */
export function nextLevel({ center }) {
  const behindAll = (stacks, side) => stacks.flatMap((s) => s.slots).flat().map((row) => [row[side], side]);
  const own = ({ up, down }) => [...(up?.[0].main ? behindAll(up, 'up') : [[up, 'up']]), [down, 'down']];
  let level = center.rows.flatMap(own).filter(([stacks]) => stacks);
  while (level.length) {
    const closed = level.flatMap(([[{ key, header }]]) => {
      const node = key.split('|')[0];
      return [...(header.behind === false ? [node] : []), ...(header.card === false ? [`${node}|card`] : [])];
    });
    if (closed.length) return closed;
    level = level.flatMap(([stacks, side]) => behindAll(stacks, side));
  }
  return [];
}

function centerRows(model, focus) {
  if (focus.kind === 'good') return [{ good: focus.id }];
  if (focus.kind === 'species') return model.species.get(focus.id).needs.map((n) => model.needs.get(n)).map((need) => ({ good: need.good, need }));
  const building = model.buildings.get(focus.id);
  return building.recipes.map((r) => ({ good: r.good, recipe: r, need: model.needs.get(r.need) }));
}

/** Where a good comes from: a stack for crafting it and one for gathering it. `slots` are the goods with a node behind the stack, `box` is what it lists itself. */
function originsOf(model, row, key, focus) {
  const recipe = model.recipe(row.good);
  const own = focus?.kind === 'building' && !row.need; // only what this building does, not how others do it
  const makers = own ? recipe?.makers.filter((m) => m.building.id === focus.id) : recipe?.makers;
  if (own && !makers?.length) return [];
  const stacks = [];
  if (recipe) {
    const slots = recipe.slots.map((slot, i) => slot.map((good) => ({ key: `${key}/${i}:${good}`, good, slot: i })));
    stacks.push({ type: 'ingredients', key, good: row.good, verb: 'Craft', makers, slots });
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
    stacks.push({ type: 'sources', key: `${key}|sources`, good: row.good, verb: 'Gather', makers: [], slots: [], box: { rows }, brief: shorten(rows) });
  }
  return stacks;
}

/** The rows for a popup, which has little room: the best place to gather a good with the best building for it, or only a building if it needs no place. `more` tells what else there is, unless that is so little that it fits as well. */
function shorten(rows) {
  const best = rows[0].place ? [rows[0], rows.find((r) => r.building)] : [rows[0]];
  const rest = rows.filter((r) => !best.includes(r) && (r.place || !r.slim)); // not the buildings below the places
  if (!rest.length || listHeight(rows) - listHeight(best) < 2 * SIZE.slim) return { rows };
  const icons = new Map(rest.map((r) => (r.place ? ['good', r.place.good] : ['building', r.building])).map((x) => [String(x), x]));
  return { rows: best, more: { count: rest.length, icons: [...icons.values()].slice(0, 5) } };
}
const listHeight = (rows) => rows.reduce((sum, row) => sum + (row.slim ? SIZE.slim : SIZE.row) + (row.split ? SIZE.split : 0), 0);

function usesOf(model, row, key, focus) {
  if (focus?.kind === 'species') return [];
  const rank = (use) => CATEGORIES.indexOf(model.goods.get(use.good).category);
  const uses = model.uses(row.good).toSorted((a, b) => rank(a) - rank(b));
  const wanted = focus ? model.wantedBy(row.good).flatMap((w) => w.species.map((s) => ({ key: `${key}/${s.id}`, species: s.id }))) : [];
  if (!uses.length && !wanted.length) return [];
  return [{ type: 'uses', key, good: row.good, makers: [], slots: uses.length ? [uses.map((u) => ({ key: `${key}/${u.good}`, good: u.good }))] : [], ...(wanted.length && { box: { title: 'Wanted by', rows: wanted } }) }];
}

/** The good that travels along the line `edge` on its way between the centre and `row`. Both are row keys. */
export function carries(edge, row) {
  const next = row.slice(edge.length + 1).split('/')[0]; // '0:flour', or a building, or nothing
  return edge.startsWith('up') && next.includes(':') ? next.split(':')[1] : edge.split(/[:/]/).pop();
}

// ---- tree positions -------------------------------------------------------------------------

/** The node that a row is part of, by its key. Nodes have the key of the row they belong to. */
export const nodeOf = (row) => (row.includes('/') ? row.slice(0, row.lastIndexOf('/')) : 'center');

/** Makes the nodes behind one card all as wide as the longest header among them needs. A node has the same header, and so the same width, however much of it is open. */
function widen(rows, side) {
  const { start, letter, icon, plus, before } = SIZE.inHeader;
  const room = ({ name, slots }) => start + name.length * letter + (slots.length ? before + slots.flat().length * icon + (slots.length - 1) * plus : 0) - 2 * SIZE.groupPad;
  const stacks = rows.flatMap((row) => row[side] ?? []);
  const w = Math.max(SIZE.boxWidth[side], ...stacks.map((s) => (s.header ? room(s.header) : 0)));
  for (const stack of stacks) {
    stack.w = w;
    widen(stack.slots.flat(), side);
  }
}

/** Spreads the lines of the goods in `slots` around the height `middle`, those of different slots twice as far apart. */
export function ports(slots, middle, room) {
  const { pad, most } = SIZE.port;
  const step = Math.min(most, (room - 2 * pad) / (steps(slots) || 1));
  let y = middle - (steps(slots) * step) / 2;
  return new Map(slots.flatMap((slot, i) => slot.map((row, n) => {
    if (n) y += step; else if (i) y += 2 * step;
    return [row, y];
  })));
}
const steps = (slots) => slots.reduce((sum, slot, i) => sum + slot.length - 1 + (i ? 2 : 0), 0);

/** Sizes a stack and everything behind it. Offsets are relative to the vertical centre of its cards; `lead` is the label above them, `over` that and the header. A `bare` stack is no more than its header. */
function measure(stack, side) {
  const { w, box, slots, type } = stack;
  const parts = [];
  let h = 0;
  if (stack.makers.length) {
    h = Math.max(stack.makers.length * SIZE.maker + 6, steps(slots) * SIZE.port.least + 2 * SIZE.port.pad);
    parts.push({ part: 'makers', y: 0, h });
  } else if (box) {
    h = 2 * SIZE.boxPad + (box.title ? SIZE.title : 0) + listHeight(box.rows);
    parts.push({ part: 'box', box, y: 0, h });
  }
  const bare = !parts.length;
  const half = bare ? SIZE.header / 2 - SIZE.groupPad : h / 2;
  const lead = stack.verb ? SIZE.head + SIZE.headGap : 0;
  if (lead) parts.unshift({ part: 'head', y: -lead, h: SIZE.head });
  const at = bare || type === 'uses' ? ports(slots, bare ? 0 : -half - SIZE.headerGap - SIZE.header / 2, SIZE.header) : ports(slots, 0, h); // the lines lead to the header, or to the list of buildings
  const back = settle(slots.flat().flatMap((row) => behind(row, side, at.get(row), row.slot)), stack.main ? 0 : SIZE.arrow.w + SIZE.arrow.gap);
  const own = { from: -SIZE.groupPad, to: w + SIZE.groupPad, top: -half - lead - SIZE.groupPad, bottom: half + SIZE.groupPad };
  return { stack, parts, bare, half, lead, back, shape: [own, ...shapeOf(back, w, [...at.values()])] };
}

/**
 * What a node takes up, as rectangles: itself first, then the lines and nodes behind it. `from` and `to` count outwards from
 * the side of the node that faces the centre, `top` and `bottom` from its middle.
 */
function shapeOf({ kids, sections, room, reach }, width, ends) {
  if (!kids.length) return [];
  const last = { from: width + SIZE.groupPad, to: width + room + SIZE.gap / 2, top: Math.min(...ends), bottom: Math.max(...ends), lines: true }; // from where they bend to the card
  const lines = { from: width + room + SIZE.gap / 2 - SIZE.lane, to: width + reach - SIZE.groupPad, top: Math.min(...sections.map((s) => Math.min(s.at, s.from))), bottom: Math.max(...sections.map((s) => Math.max(s.at, s.from))), lines: true };
  const nodes = kids.flatMap((kid) => kid.shape.map((s) => ({ ...s, from: s.from + width + reach, to: s.to + width + reach, top: s.top + kid.y, bottom: s.bottom + kid.y, depth: (s.depth ?? 0) + 1 })));
  return [lines, last, ...nodes];
}

const headerHeight = (stack) => (stack.main ? SIZE.mainTitle : SIZE.header);

/** The stacks behind a row. Together, with their labels, they want to be centred on the row's line, at the height `at`. `slot` says which of them are alternatives, if nothing else shows it. */
function behind(row, side, at, slot) {
  const nodes = (row[side] ?? []).map((stack) => measure(stack, side));
  nodes.forEach((n, i) => { n.over = n.lead + (i || n.bare ? 0 : headerHeight(n.stack) + SIZE.headerGap - SIZE.groupPad); });
  const above = (i) => (i ? SIZE.wayGap + nodes[i].lead : 0);
  let top = at + ((nodes[0]?.over ?? 0) - nodes.reduce((sum, n, i) => sum + above(i) + 2 * n.half, 0)) / 2;
  return nodes.map((node, i) => {
    const want = top + above(i) + node.half;
    top = want + node.half;
    const [{ top: _, ...own }, ...rest] = node.shape;
    const upper = node.shape[0].top - node.over + node.lead;
    const { arrow } = SIZE;
    const button = !i && node.stack.header?.behind !== undefined ? [{ from: own.to, to: own.to + arrow.gap + arrow.w + arrow.torn, top: upper, bottom: upper + SIZE.header, arrow: true }] : [];
    return { row, at, slot, want, node, shape: [{ ...own, top: upper }, ...button, ...rest] };
  });
}

/** Puts siblings where they want to be, moved apart where they or anything behind them would overlap, and routes their lines. */
function settle(kids, room = 0) {
  kids.forEach((kid, i) => {
    kid.y = kid.want;
    for (const above of kids.slice(0, i)) {
      above.shape.forEach((a, m) => kid.shape.forEach((b, n) => {
        if (a.from >= b.to || b.from >= a.to) return; // side by side
        const siblings = m === 0 && n === 0;
        let gap = SIZE.slot.plus + SIZE.kinGap * Math.max(a.depth ?? 0, b.depth ?? 0, 1); // the more distantly related, the further apart, and always further than a +
        if (a.lines || b.lines) gap = SIZE.lineGap;
        if (a.arrow || b.arrow) gap = SIZE.slot.gap;
        if (siblings) gap = kid.row.upKey ? SIZE.listGap : SIZE.slot.gap; // the goods on a list have nothing to do with each other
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
  return { kids, sections, slots, room, reach: room + SIZE.gap + SIZE.lane * Math.max(0, ...sections.map((s) => s.lane)) };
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
      if (upper.from <= upper.at && lower.from >= lower.at) return; // they turn away from each other, or run straight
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
  const pluses = []; // where the alternatives for one ingredient end and those for the next begin
  const places = new Map(); // node key -> where its backdrop is
  const arrows = []; // the buttons beside the headers

  const place = (node, x, y, side) => {
    const { w } = node.stack;
    const left = side === 'up' ? x - w : x;
    const top = y - node.half;
    for (const p of node.parts) boxes.push({ ...p, x: left, y: top + p.y, w, side, stack: node.stack });
    connect(node.back, side === 'up' ? left : left + w, y, side, (row) => row.key, node.bare || node.stack.type === 'uses' ? SIZE.groupPad + node.back.room : 0);
  };
  /** Draws the nodes of a section, with their sides towards the centre at `x`. */
  const draw = ({ nodes, top, bottom }, x, y, side) => {
    const { stack } = nodes[0].node;
    const { w } = stack;
    const key = stack.key.split('|')[0];
    const at = { x: (side === 'up' ? x - w : x) - SIZE.groupPad, y: y + top, w: w + 2 * SIZE.groupPad, h: bottom - top };
    places.set(key, at);
    groups.push({ key: `${key}|back`, stacks: nodes.map((n) => n.node.stack), ...at });
    boxes.push({ part: 'header', side, stack, ...at, h: headerHeight(stack) });
    if (stack.header?.behind !== undefined) arrows.push({ side, stack, x: side === 'up' ? at.x - SIZE.arrow.gap - SIZE.arrow.w : at.x + at.w + SIZE.arrow.gap, y: at.y, w: SIZE.arrow.w, h: SIZE.header });
    for (const { node, y: offset } of nodes) place(node, x, y + offset, side);
  };
  /** Draws what is behind the edge `near` of a card. The lines end `rim` before it. */
  const connect = ({ sections, slots, room, reach }, near, y, side, keyOf, rim = 0) => {
    const out = side === 'up' ? -1 : 1;
    const far = near + out * reach;
    const w = sections[0]?.nodes[0].node.stack.w;
    slots.forEach(({ key, slot, top }, i) => {
      if (i) pluses.push({ key: `${nodeOf(key)}|plus${slot}`, first: key, x: far + (side === 'up' ? -w : 0), y: y + (slots[i - 1].bottom + top - SIZE.plus) / 2, w, h: SIZE.plus });
    });
    for (const section of sections) {
      const { row, at, from, lane } = section;
      edges.push({ side, key: keyOf(row), x1: far - out * SIZE.groupPad, y1: y + from, x2: near + out * rim, y2: y + at, mid: near + out * (room + SIZE.gap / 2 + SIZE.lane * lane) });
      draw(section, far, y, side);
    }
  };
  for (const side of ['up', 'down']) widen(center.rows, side);
  const behindAll = (side, rowAt) => settle(center.rows.flatMap((row, i) => behind(row, side, rowAt(i))));
  let main;
  if (center.focus.kind === 'good') {
    const [own] = behindAll('up', () => 0).sections;
    const { w } = own.nodes[0].node.stack;
    main = { x: -w / 2 - SIZE.groupPad, y: own.top, w: w + 2 * SIZE.groupPad, h: own.bottom - own.top };
    draw(own, w / 2, 0, 'up');
    connect(behindAll('down', () => 0), main.x + main.w, 0, 'down', (row) => row.downKey);
  } else {
    const [w, h] = [SIZE.centerWidth, SIZE.centerPad.top + center.rows.length * SIZE.centerRow + SIZE.centerPad.bottom];
    const rowAt = (i) => -h / 2 + SIZE.centerPad.top + (i + 0.5) * SIZE.centerRow;
    main = { x: -w / 2, y: -h / 2, w, h };
    boxes.push({ ...main, side: 'center', part: 'list', focus: center.focus, rows: center.rows });
    for (const side of ['up', 'down']) {
      connect(behindAll(side, rowAt), side === 'up' ? main.x : main.x + w, 0, side, (row) => row[`${side}Key`]);
    }
  }
  places.set('center', main);
  return { center: { ...main, focus: center.focus, rows: center.rows }, boxes, groups, arrows, edges, pluses, places, bounds: bounds([...boxes, ...groups, ...arrows, ...pluses]) };
}

function bounds(boxes) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
