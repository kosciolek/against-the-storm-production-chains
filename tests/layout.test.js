import test from 'node:test';
import assert from 'node:assert/strict';
import { model } from './fixtures.js';
import { buildTree, layoutTree, SIZE } from '../js/layout.js';

const focuses = [
  ...[...model.goods.keys()].map((id) => ({ kind: 'good', id })),
  ...[...model.buildings.keys()].map((id) => ({ kind: 'building', id })),
  ...[...model.species.keys()].map((id) => ({ kind: 'species', id })),
];
const lay = (focus, toggled) => layoutTree(buildTree(model, focus, { toggled }));
const keyOf = (stack) => stack.key.split('|')[0]; // of its node
const rows = (stacks) => stacks.flatMap((s) => s.boxes).flatMap((b) => b.rows);

/** Every page as it opens, and with all rows near the centre opened by hand. */
const layouts = focuses.flatMap((focus) => {
  const toggled = new Map();
  const open = (row, side, depth) => { if (row.expandable) toggled.set(row.key, true); if (depth) for (const r of rows(row[side] ?? [])) open(r, side, depth - 1); };
  for (let pass = 0; pass < 2; pass++) for (const row of buildTree(model, focus, { toggled }).center.rows) for (const side of ['up', 'down']) open(row, side, 2);
  return [{ id: focus.id, ...lay(focus) }, { id: `${focus.id}, expanded`, ...lay(focus, toggled) }];
});

function assertNoOverlap(boxes, label) {
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, b] = [boxes[i], boxes[j]];
      const e = 1e-6; // rounding
      const apart = a.x + a.w <= b.x + e || b.x + b.w <= a.x + e || a.y + a.h <= b.y + e || b.y + b.h <= a.y + e;
      assert.ok(apart, `${label}: ${JSON.stringify([a.x, a.y, a.w, a.h])} overlaps ${JSON.stringify([b.x, b.y, b.w, b.h])}`);
    }
  }
}

test('everything is unfolded, except raw goods and repeats of an opened good', () => {
  for (const focus of focuses) {
    const { center } = buildTree(model, focus);
    for (const side of ['up', 'down']) {
      const closed = [];
      const opened = new Set(center.rows.map((r) => r.good));
      const walk = (stack) => rows(stack).filter((r) => r.expandable).forEach((r) => (r[side] ? (opened.add(r.good), walk(r[side])) : closed.push(r.good)));
      for (const row of center.rows) {
        if (focus.kind === 'good' && side === 'up') assert.ok(row.up && !row.upExpandable, `${focus.id}: its own recipe is always there`);
        else assert.equal(Boolean(row[side]), row[`${side}Expandable`], `${focus.id} ${row.good}`);
        if (row[side]) walk(row[side]);
      }
      for (const good of closed) assert.ok(model.isRaw(good) || opened.has(good), `${focus.id}: ${good} is folded`);
    }
  }
});

test('a good opens by itself only once, at its shallowest place', () => {
  const tree = buildTree(model, { kind: 'good', id: 'pack-of-luxury-goods' });
  const opened = [];
  const walk = (stack) => rows(stack).forEach((r) => r.up && (opened.push(r.good), walk(r.up)));
  walk(tree.center.rows[0].up);
  assert.equal(new Set(opened).size, opened.length);
  assert.ok(opened.includes('barrels'));
  for (const focus of focuses) {
    const { center } = buildTree(model, focus);
    for (const side of ['up', 'down']) {
      const seen = new Set(center.rows.map((r) => r.good));
      for (let level = center.rows; level.length;) { // everything reached at this depth and not above opens here
        const next = level.flatMap((r) => rows(r[side] ?? [])).filter((r) => r.good && r.expandable && !model.isRaw(r.good));
        const fresh = new Set(next.map((r) => r.good).filter((g) => !seen.has(g)));
        for (const good of fresh) assert.ok(next.some((r) => r.good === good && r[side]), `${focus.id}: ${good} opens at its shallowest place`);
        fresh.forEach((g) => seen.add(g));
        level = level.flatMap((r) => rows(r[side] ?? []));
      }
    }
  }
});

test('collapsing a good by hand does not open it somewhere else', () => {
  const open = (focus, toggled) => {
    const keys = [];
    const walk = (row, side, root) => { if (row[side]) { if (!root) keys.push(row.key); rows(row[side]).forEach((r) => walk(r, side)); } };
    for (const row of buildTree(model, focus, { toggled }).center.rows) { walk(row, 'up', true); walk(row, 'down', true); }
    return keys;
  };
  for (const focus of focuses) {
    const before = new Set(open(focus));
    for (const key of before) assert.deepEqual(open(focus, new Map([[key, false]])).filter((k) => !before.has(k)), [], `${focus.id}: collapsing ${key}`);
  }
});

test('a branch can be folded, and a raw good unfolded, by hand', () => {
  const pie = { kind: 'good', id: 'pie' };
  const find = (tree, good) => rows(tree.center.rows[0].up).find((r) => r.good === good);
  const [flour, meat] = ['flour', 'meat'].map((good) => find(buildTree(model, pie), good));
  assert.ok(flour.up);
  assert.ok(!meat.up && meat.expandable);
  const tree = buildTree(model, pie, { toggled: new Map([[flour.key, false], [meat.key, true]]) });
  assert.equal(find(tree, 'flour').up, null);
  assert.ok(find(tree, 'meat').up);
});

test('the page of a good is centred on its own recipe, and the uses start there', () => {
  for (const { id, center, boxes, groups, edges } of layouts) {
    if (center.focus.kind !== 'good') continue;
    const [row] = center.rows;
    const outer = groups.find((g) => row.up.includes(g.stacks[0]));
    assert.deepEqual([center.x, center.y, center.w, center.h], [outer.x, outer.y, outer.w, outer.h], id);
    assert.ok(Math.abs(center.x + center.w / 2) < 0.01 && Math.abs(center.y + center.h / 2) < 1, `${id} is in the middle`);
    assert.ok(boxes.every((b) => b.stack), `${id}: no other card`);
    assert.ok(row.up.every((s) => s.main) && boxes.filter((b) => b.stack.main).every((b) => row.up.includes(b.stack)), id);
    assert.ok(!edges.some((e) => e.key === `up:${row.good}`), `${id}: no line from the recipe to itself`);
    const line = edges.find((e) => e.key === `down:${row.good}`);
    assert.equal(Boolean(line), Boolean(row.down), id);
    if (line) assert.ok(Math.abs(line.x2 - center.x - center.w) < 0.01 && line.y1 === line.y2, `${id}: a straight line to the uses`);
  }
  const { center } = lay({ kind: 'good', id: 'pie' }, new Map([['up:pie', false], ['down:pie', false]]));
  assert.ok(center.rows[0].up && !center.rows[0].down, 'only the uses can be collapsed');
});

test('the icon of the good is above its recipe, and only there', () => {
  for (const { id, center, badge, boxes, groups, bounds } of layouts) {
    assert.equal(Boolean(badge), center.focus.kind === 'good', id);
    if (!badge) continue;
    assert.ok(Math.abs(badge.x + badge.w / 2) < 0.01, `${id}: in the middle`);
    const gap = center.y - badge.y - badge.h;
    assert.ok(gap >= 30 && gap <= 44, `${id}: ${gap} above the recipe`);
    assert.ok(badge.y > bounds.y && badge.w >= 80, id);
    for (const b of [...boxes, ...groups]) assertNoOverlap([badge, b], id);
  }
});

test('nothing overlaps, for any focus', () => {
  for (const { id, boxes } of layouts) assertNoOverlap(boxes, id);
});

test('separate recipes stay further apart than the cards within one', () => {
  for (const layout of layouts) {
    const { id } = layout;
    const boxes = layout.boxes.filter((b) => b.stack && b.part !== 'header');
    for (const a of boxes) for (const b of boxes) {
      if (a.stack === b.stack || a.x + a.w <= b.x || b.x + b.w <= a.x) continue;
      const apart = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
      assert.ok(apart >= (keyOf(a.stack) === keyOf(b.stack) ? SIZE.wayGap - 0.01 : 1.5 * SIZE.join), `${id}: ${a.stack.key} is ${apart} from ${b.stack.key}`);
    }
  }
});

test('a label right above every node on the left says how the good is obtained', () => {
  for (const focus of focuses) {
    const { boxes } = lay(focus);
    for (const stack of new Set(boxes.filter((b) => b.stack).map((b) => b.stack))) {
      const [head, ...rest] = boxes.filter((b) => b.stack === stack && b.part !== 'header');
      const verb = stack.type === 'sources' ? 'Gather' : stack.makers.length ? 'Craft' : undefined; // uses, or the page of the building itself
      assert.equal(stack.verb, verb, `${focus.id}: ${stack.key}`);
      assert.deepEqual([head, ...rest].map((b) => b.part === 'head'), [Boolean(verb), ...rest.map(() => false)]);
      if (!verb) continue;
      const cards = rest[0].y;
      assert.ok(cards - head.y - head.h >= 0 && cards - head.y - head.h <= 8, `${focus.id}: ${stack.key}`);
    }
  }
});

test('nodes joined by OR share one colored edge and one line, and every other node has its own', () => {
  for (const { id, boxes, groups, edges } of layouts) {
    const outer = groups.filter((g) => !g.stacks[0].main); // the main recipe leads nowhere on its right but to its uses
    assert.equal(edges.length, outer.length, id);
    assert.equal(new Set(edges.map((e) => e.key)).size, edges.length, `${id}: one line for each row`);
    for (const g of outer) { // the colored edge is the whole side of the backdrop that faces the centre
      const up = boxes.find((b) => b.stack === g.stacks[0]).side === 'up';
      const near = up ? g.x + g.w : g.x;
      assert.ok(edges.some((e) => [e.x1 - near, e.top - g.y, e.bottom - g.y - g.h].every((d) => Math.abs(d) < 0.01)), `${id}: ${g.key}`);
    }
  }
});

test('every node has one backdrop, around all ways to get its good', () => {
  const e = 1e-6; // rounding
  const inside = (a, b) => a.x >= b.x - e && a.y >= b.y - e && a.x + a.w <= b.x + b.w + e && a.y + a.h <= b.y + b.h + e;
  let both = 0;
  for (const { id, boxes, groups, bounds } of layouts) {
    const stacks = new Set(boxes.filter((b) => b.stack).map((b) => b.stack));
    assert.deepEqual(new Set(groups.flatMap((g) => g.stacks)), stacks, id);
    assert.equal(groups.length, new Set([...stacks].map(keyOf)).size, id);
    for (const g of groups) {
      const label = `${id}: ${g.key}`;
      assert.ok(inside(g, bounds), label);
      assert.equal(new Set(g.stacks.map(keyOf)).size, 1, label);
      if (g.stacks.length > 1) { both += 1; assert.deepEqual(g.stacks.map((s) => s.verb), ['Craft', 'Gather'], label); }
      for (const b of boxes) (g.stacks.includes(b.stack) ? assert.ok(inside(b, g), label) : assertNoOverlap([g, b], label));
      for (const other of groups) {
        if (other === g) continue;
        assertNoOverlap([g, other], label);
        if (g.x + g.w > other.x && other.x + other.w > g.x) assert.ok(Math.max(other.y - g.y - g.h, g.y - other.y - other.h) >= 24, `${label} is too close to ${other.key}`);
      }
    }
  }
  assert.ok(both > 20);
});

test('every ingredient that can be crafted, gathered or found by chance can be expanded to show all of it', () => {
  for (const focus of focuses) {
    const open = new Map();
    const look = () => { const found = []; const walk = (row, own) => { if (row.good && !own) found.push(row); for (const s of row.up ?? []) for (const r of rows([s])) walk(r); }; for (const row of buildTree(model, focus, { toggled: open }).center.rows) walk(row, true); return found; };
    for (let depth = 0; depth < 2; depth++) for (const row of look()) if (row.expandable) open.set(row.key, true); // opening a row shows more of them
    for (const row of look()) {
      const label = `${focus.id}: ${row.key}`;
      const ways = [model.recipe(row.good) && 'ingredients', model.harvests(row.good).length && 'sources'].filter(Boolean);
      assert.equal(Boolean(row.expandable), ways.length > 0, label);
      if (open.has(row.key)) assert.deepEqual(row.up?.map((s) => s.type), ways, label);
    }
  }
});

test('the section for gathering starts right below the one for crafting', () => {
  for (const { id, boxes, groups } of layouts) {
    for (const { stacks: [craft, gather] } of groups.filter((g) => g.stacks.length > 1)) {
      const above = Math.max(...boxes.filter((b) => b.stack === craft).map((b) => b.y + b.h));
      const head = boxes.find((b) => b.stack === gather && b.part === 'head');
      assert.ok(Math.abs(head.y - above - SIZE.wayGap) < 0.01, `${id}: ${craft.key} has ${head.y - above} between its sections`);
    }
  }
});

test('columns stand well apart, and lines bend in the open space between them', () => {
  for (const { id, groups, edges, center } of layouts) {
    const solid = [center, ...groups];
    for (const e of edges) {
      const [from, to] = [Math.min(e.x1, e.x2), Math.max(e.x1, e.x2)]; // the edges on both sides of the gap
      const beside = solid.filter((b) => b.y <= Math.max(e.y1, e.y2) && b.y + b.h >= Math.min(e.y1, e.y2));
      const left = Math.max(...beside.filter((b) => b.x + b.w / 2 < from && b.x + b.w < to).map((b) => b.x + b.w));
      const right = Math.min(...beside.filter((b) => b.x + b.w / 2 > to && b.x > from).map((b) => b.x));
      assert.ok(Number.isFinite(right - left), e.key);
      assert.ok(right - left >= 60, `${id}: only ${right - left} free beside ${e.key}`);
      assert.ok(e.mid - left >= 20 && right - e.mid >= 20, `${id}: ${e.key} bends too close to a node`);
    }
  }
});

test('ingredients sit left of the centre and uses sit right of it', () => {
  const { boxes, center } = lay({ kind: 'good', id: 'flour' });
  for (const b of boxes) {
    if (b.side === 'up') assert.ok(b.stack.main || b.x + b.w < center.x);
    if (b.side === 'down') assert.ok(b.x > center.x + center.w);
  }
  assert.ok(boxes.some((b) => b.side === 'up') && boxes.some((b) => b.side === 'down'));
});

test('a building centre lists its products and uses its own recipe amounts', () => {
  const tree = buildTree(model, { kind: 'building', id: 'crude-workstation' });
  const planks = tree.center.rows.find((r) => r.good === 'planks');
  assert.equal(planks.up[0].maker.building.id, 'crude-workstation');
  assert.equal(rows(planks.up)[0].amount, 8);
});

test('uses share one card, sorted by category', () => {
  const order = ['food', 'consumable', 'building', 'crafting', 'fuel', 'trade'];
  const check = (stacks, label) => {
    for (const { boxes } of stacks) {
      const [goods, others] = [true, false].map((wanted) => boxes.filter((b) => b.rows.every((r) => Boolean(r.good) === wanted)));
      assert.ok(goods.length <= 1 && goods.length + others.length === boxes.length, `${label}: ${boxes.length} cards`);
      assert.ok(others.every((b) => b.title === 'Wanted by'), label);
      const ranks = goods.flatMap((b) => b.rows).map((r) => order.indexOf(model.goods.get(r.good).category));
      assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), label);
      for (const r of goods.flatMap((b) => b.rows)) if (r.down) check(r.down, r.key);
    }
  };
  for (const id of model.goods.keys()) {
    const down = buildTree(model, { kind: 'good', id }).center.rows[0].down ?? [];
    check(down, id);
    assert.equal(rows(down).filter((r) => r.good).length, model.uses(id).length, `${id}: every use is listed`);
  }
});

test('a raw good shows where it is gathered', () => {
  const tree = buildTree(model, { kind: 'good', id: 'wood' });
  const list = rows(tree.center.rows[0].up);
  assert.deepEqual([list.at(-1).building, list.filter((r) => r.building).length], ['woodcutters-camp', 1], 'one building for all trees');
});

test('crafting and gathering the same good are separate nodes that belong together', () => {
  const both = [...model.goods.keys()].filter((id) => model.isRaw(id) && model.recipe(id));
  for (const id of both) {
    const layout = lay({ kind: 'good', id });
    const [make, gather] = layout.center.rows[0].up;
    assert.deepEqual(layout.center.rows[0].up.map((s) => s.type).slice(0, 2), ['ingredients', 'sources'], id);
    assert.ok(rows([make]).every((r) => r.good) && rows([gather]).every((r) => r.building || r.place), id);
    assert.ok(Math.abs(2 * layout.center.y + layout.center.h) < 1, `${id}: together they are the centre`);
  }
});

test('an ingredient opens into a node for each way to get it', () => {
  const tools = { kind: 'good', id: 'tools' };
  const key = 'up:tools/1:crystalized-dew';
  const dew = rows(buildTree(model, tools, { toggled: new Map([[key, true]]) }).center.rows[0].up).find((r) => r.key === key);
  assert.deepEqual(dew.up.map((s) => s.type), ['ingredients', 'sources']);
  assert.equal(rows([dew.up[1]])[0].building, 'foresters-hut');
  const own = buildTree(model, { kind: 'building', id: 'alchemists-hut' }).center.rows.find((r) => r.good === 'crystalized-dew');
  assert.deepEqual(own.up.map((s) => s.type), ['ingredients'], 'a building shows only what it does itself');
});

test('one node lists every place to gather a good, with the buildings that harvest it below', () => {
  for (const id of model.goods.keys()) {
    const up = lay({ kind: 'good', id }).center.rows[0].up ?? [];
    const gather = up.filter((s) => s.type === 'sources');
    const [places, sources] = [model.foundIn(id), model.sources(id)];
    assert.equal(gather.length, places.length || sources.length ? 1 : 0, id);
    if (!gather.length) continue;
    const list = rows(gather);
    assert.deepEqual(new Set(list.filter((r) => r.place).map((r) => r.place.id)), new Set(places.map((d) => d.id)), id);
    for (const s of sources) assert.ok(list.some((r) => r.building === s.building.id), `${id}: ${s.building.id}`);
    assert.equal(new Set(list.map((r) => r.key)).size, list.length, `${id}: every row has its own key`);
    assert.ok(list.at(-1).building, `${id}: places are followed by their buildings`);
  }
});

test('the list of buildings above a box has room for a line each', () => {
  const { boxes } = lay({ kind: 'good', id: 'pie' });
  const list = boxes.find((b) => b.part === 'makers');
  const box = boxes.find((b) => b.part === 'box' && b.side === 'up');
  assert.equal(list.stack.makers.length, 5);
  assert.ok(list.h >= 5 * SIZE.maker);
  assert.ok(list.y + list.h <= box.y);
});

test('a line runs straight if it can, and bends with a full curve if not', () => {
  for (const { id, edges } of layouts) {
    for (const e of edges) {
      const label = `${id}: ${e.key}`;
      const step = Math.abs(e.y1 - e.y2);
      assert.ok(step < 0.01 || step >= 18, `${label} has a step of ${step}`);
      if (e.y2 > e.top + 14 && e.y2 < e.bottom - 14) assert.equal(step, 0, `${label} could be straight`);
      else assert.ok(Math.abs(e.y1 - (e.top + e.bottom) / 2) < 0.01, `${label} starts in the middle of its node`);
    }
  }
});

test('lines that run side by side have room between them', () => {
  for (const { id, edges } of layouts) {
    const bent = edges.filter((e) => e.y1 !== e.y2);
    for (const a of bent) for (const b of bent) {
      if (a.mid === b.mid) continue;
      const beside = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) > Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2));
      if (beside) assert.ok(Math.abs(a.mid - b.mid) >= 18, `${id}: ${a.key} and ${b.key} are ${Math.abs(a.mid - b.mid)} apart`);
    }
  }
});

test('lines never cross or run on top of each other', () => {
  for (const { id, edges } of layouts) {
    const vertical = (e) => ({ x: e.mid, from: Math.min(e.y1, e.y2), to: Math.max(e.y1, e.y2) });
    for (const e of edges) {
      const flat = [[e.x1, e.mid, e.y1], [e.mid, e.x2, e.y2]].map(([a, b, y]) => ({ from: Math.min(a, b), to: Math.max(a, b), y }));
      for (const other of edges) {
        if (other === e) continue;
        const v = vertical(other);
        const mine = vertical(e);
        const bent = v.from < v.to && mine.from < mine.to;
        assert.ok(v.x !== mine.x || (bent ? v.to + 10 <= mine.from || mine.to + 10 <= v.from : v.to <= mine.from || mine.to <= v.from), `${id}: ${e.key} runs along ${other.key}`);
        for (const h of flat) assert.ok(!(h.from < v.x && v.x < h.to && v.from < h.y && h.y < v.to), `${id}: ${e.key} crosses ${other.key}`);
      }
    }
  }
});

test('a node collapses into one line, with everything behind it as lines', () => {
  for (const focus of focuses) {
    const full = lay(focus);
    const some = new Map(full.boxes.filter((b) => b.part === 'header' && !b.stack.main).filter((_, i) => i % 3 === 0).map((b) => [`${keyOf(b.stack)}|line`, true]));
    for (const options of [{ lines: true }, { toggled: some }]) {
      const id = `${focus.id}${options.lines ? '' : ', some'}`;
      const { boxes, groups, edges, places } = layoutTree(buildTree(model, focus, options));
      const nodes = groups;
      assertNoOverlap(nodes, id);
      const headers = boxes.filter((b) => b.part === 'header');
      const lines = headers.filter((b) => b.stack.type === 'line');
      if (options.lines) assert.ok(lines.length === headers.filter((b) => !b.stack.main).length && boxes.every((b) => !b.stack || b.stack.main || b.part === 'header'), `${id}: only the main recipe is open`);
      for (const { stack } of lines) for (const row of stack.rows) {
        if (!row.good) continue;
        assert.ok(row[stack.side].every((s) => s.type === 'line' || !options.lines), `${id}: ${row.key} is behind its line`);
        assert.ok(edges.some((e) => e.key === row.key) && places.has(row.key), `${id}: ${row.key} is drawn`);
      }
      for (const e of edges) for (const g of nodes) {
        const through = e.mid > g.x - 8 && e.mid < g.x + g.w + 8 && Math.min(e.y1, e.y2) < g.y + g.h && Math.max(e.y1, e.y2) > g.y && e.y1 !== e.y2;
        assert.ok(!through, `${id}: ${e.key} runs through a node`);
      }
    }
  }
});

test('between collapsed nodes, a + stands where the alternatives for one ingredient end and the next begin', () => {
  for (const focus of focuses) {
    assert.equal(lay(focus).pluses.length, 0, `${focus.id}: open cards show it themselves`);
    const { boxes, pluses, places, edges } = layoutTree(buildTree(model, focus, { lines: true }));
    const nodes = [...places].filter(([key]) => key !== 'center').map(([, at]) => at);
    for (const { stack, rows: all } of boxes.filter((b) => b.part === 'header' && b.side === 'up')) {
      const key = keyOf(stack);
      const recipe = all.filter((row) => row.good);
      const own = pluses.filter((p) => p.key.startsWith(`${key}|`));
      assert.equal(own.length, Math.max(0, new Set(recipe.map((row) => row.slot)).size - 1), `${focus.id}: ${key}`);
      recipe.slice(1).forEach((row, i) => {
        const [above, below] = [places.get(recipe[i].key), places.get(row.key)];
        const between = own.filter((p) => p.y >= above.y + above.h && p.y + p.h <= below.y);
        assert.equal(between.length, row.slot === recipe[i].slot ? 0 : 1, `${focus.id}: between ${recipe[i].key} and ${row.key}`);
      });
    }
    for (const plus of pluses) {
      for (const at of nodes) assertNoOverlap([plus, at], `${focus.id}: ${plus.key}`);
      for (const e of edges) assert.ok(!(e.mid > plus.x && e.mid < plus.x + plus.w && e.y1 !== e.y2 && Math.min(e.y1, e.y2) < plus.y + plus.h && Math.max(e.y1, e.y2) > plus.y), `${focus.id}: ${e.key} runs through ${plus.key}`);
    }
  }
});

/** 0 for nodes behind the same node, 1 if they only share what is behind that, and so on. */
const degree = (a, b) => {
  const [one, two] = [a, b].map((key) => key.split('/'));
  let shared = 0;
  while (shared < one.length && one[shared] === two[shared]) shared += 1;
  return Math.max(one.length, two.length) - shared - 1;
};

test('the more distantly two nodes are related, the further apart they stand', () => {
  const seen = new Set();
  for (const focus of focuses) for (const lines of [false, true]) {
    const { groups } = layoutTree(buildTree(model, focus, { lines }));
    for (const [i, a] of groups.entries()) for (const b of groups.slice(i + 1)) {
      if (a.x + a.w <= b.x || b.x + b.w <= a.x) continue;
      const kin = degree(keyOf(a.stacks[0]), keyOf(b.stacks[0]));
      const apart = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
      if (kin) assert.ok(apart >= SIZE.slot.plus + 16 * kin - 0.01, `${focus.id}: ${a.key} and ${b.key} are ${apart} apart, degree ${kin}`);
      if (kin && apart < SIZE.slot.plus + 16 * kin + 0.01) seen.add(kin);
    }
  }
  assert.ok([1, 2, 3].every((kin) => seen.has(kin)), `the smallest distances occur: ${[...seen]}`);
});

test('alternatives stand close together, those joined by a + further apart, and any other collapsed nodes even further', () => {
  for (const focus of focuses) {
    const { boxes } = layoutTree(buildTree(model, focus, { lines: true }));
    const group = new Map(); // node -> what it is an alternative for
    for (const { stack, side, rows: all } of boxes.filter((b) => b.part === 'header')) for (const row of all) if (row.good) group.set(row.key, `${side} ${keyOf(stack)} ${row.slot}`);
    const lines = boxes.filter((b) => b.part === 'header' && b.stack.type === 'line');
    let close = 0;
    for (const [i, a] of lines.entries()) for (const b of lines.slice(i + 1)) {
      if (a.x + a.w <= b.x || b.x + b.w <= a.x) continue;
      const apart = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
      const together = group.has(keyOf(a.stack)) && group.get(keyOf(a.stack)) === group.get(keyOf(b.stack));
      const [one, two] = [a, b].map((x) => group.get(keyOf(x.stack))?.replace(/ \S+$/, ''));
      const joined = one && one === two && !together; // by a +
      assert.ok(together ? apart >= 11.99 : joined ? apart >= SIZE.slot.plus - 0.01 : apart > SIZE.slot.plus + 10, `${focus.id}: ${keyOf(a.stack)} and ${keyOf(b.stack)} are ${apart} apart`);
      if (together && apart < 12.01) close += 1;
    }
    if (focus.id === 'pie') assert.ok(close >= 6, 'alternatives without anything behind them are close');
  }
});

test('the header of a node is the same whether it is collapsed or not', () => {
  for (const focus of focuses) {
    const [full, lines] = [lay(focus), layoutTree(buildTree(model, focus, { lines: true }))].map(({ boxes, places }) => {
      const headers = new Map(boxes.filter((b) => b.part === 'header').map((b) => [keyOf(b.stack), b]));
      for (const [key, at] of places) {
        const header = headers.get(key);
        assert.equal(Boolean(header), key !== 'center', `${focus.id}: ${key}`);
        if (header) assert.deepEqual([header.x, header.y, header.w, header.h], [at.x, at.y, at.w, SIZE.header], `${focus.id}: ${key}`);
        if (header?.stack.type === 'line') assert.ok(Math.abs(at.h - SIZE.header) < 0.01, `${focus.id}: only the header is left`);
      }
      return headers;
    });
    for (const [key, a] of full) {
      const b = lines.get(key);
      assert.deepEqual([a.w, a.side, a.stack.good, a.rows.length], [b.w, b.side, b.stack.good, b.rows.length], `${focus.id}: ${key}`);
    }
  }
});

test('what was collapsed only because the node before it is can be opened by hand', () => {
  const pie = { kind: 'good', id: 'pie' };
  const toggled = new Map([['up:pie/0:flour|line', true]]);
  const grain = () => rows(buildTree(model, pie, { toggled }).center.rows[0].up).find((r) => r.good === 'flour').up[0].rows.find((r) => r.good === 'grain').up;
  assert.equal(grain()[0].type, 'line');
  toggled.set('up:pie/0:flour/0:grain|line', false);
  assert.notEqual(grain()[0].type, 'line');
});
