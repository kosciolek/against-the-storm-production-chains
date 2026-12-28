import test from 'node:test';
import assert from 'node:assert/strict';
import { model } from './fixtures.js';
import { buildTree, feeds, layoutTree, SIZE } from '../js/layout.js';

const focuses = [
  ...[...model.goods.keys()].map((id) => ({ kind: 'good', id })),
  ...[...model.buildings.keys()].map((id) => ({ kind: 'building', id })),
  ...[...model.species.keys()].map((id) => ({ kind: 'species', id })),
];
const lay = (focus) => layoutTree(buildTree(model, focus));
const rows = (stacks) => stacks.flatMap((s) => s.boxes).flatMap((b) => b.rows);

function assertNoOverlap(boxes, label) {
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const [a, b] = [boxes[i], boxes[j]];
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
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
        assert.equal(Boolean(row[side]), row[`${side}Expandable`], `${focus.id} ${row.good}`);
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

test('nothing overlaps, for any focus', () => {
  for (const focus of focuses) assertNoOverlap(lay(focus).boxes, `${focus.kind}/${focus.id}`);
});

test('separate recipes stay further apart than the cards within one', () => {
  for (const focus of focuses) {
    const boxes = lay(focus).boxes.filter((b) => b.stack);
    for (const a of boxes) for (const b of boxes) {
      if (a.stack === b.stack || a.x + a.w <= b.x || b.x + b.w <= a.x) continue;
      const apart = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
      assert.ok(apart >= 1.5 * SIZE.join, `${focus.id}: ${a.stack.key} is ${apart} from ${b.stack.key}`);
    }
  }
});

test('a label right above every node on the left says how the good is obtained', () => {
  for (const focus of focuses) {
    const { boxes, groups, edges } = lay(focus);
    for (const stack of new Set(boxes.filter((b) => b.stack).map((b) => b.stack))) {
      const [head, ...rest] = boxes.filter((b) => b.stack === stack);
      const verb = stack.type === 'chance' ? 'Random' : stack.type === 'sources' ? 'Gather' : stack.makers.length ? 'Craft' : undefined; // uses, or the page of the building itself
      assert.equal(stack.verb, verb, `${focus.id}: ${stack.key}`);
      assert.deepEqual([head, ...rest].map((b) => b.part === 'head'), [Boolean(verb), ...rest.map(() => false)]);
      if (!verb) continue;
      const cards = rest[0].y;
      assert.ok(cards - head.y - head.h >= 0 && cards - head.y - head.h <= 8, `${focus.id}: ${stack.key}`);
    }
    assert.equal(edges.length, groups.filter((g) => !g.either).length);
    for (const g of groups.filter((x) => !x.either)) { // the colored edge is the whole side of the backdrop that faces the centre
      const x = boxes.find((b) => b.stack === g.stacks[0]).side === 'up' ? g.x + g.w : g.x;
      assert.ok(edges.some((e) => [e.x1 - x, e.top - g.y, e.bottom - g.y - g.h].every((d) => Math.abs(d) < 0.01)), `${focus.id}: ${g.key}`);
    }
  }
});

test('every node has a backdrop, and nodes joined by OR share another one around them', () => {
  const e = 1e-6; // rounding
  const inside = (a, b) => a.x >= b.x - e && a.y >= b.y - e && a.x + a.w <= b.x + b.w + e && a.y + a.h <= b.y + b.h + e;
  for (const focus of focuses) {
    const { boxes, groups, bounds } = lay(focus);
    const stacks = [...new Set(boxes.filter((b) => b.stack).map((b) => b.stack))];
    const own = groups.filter((g) => !g.either);
    const either = groups.filter((g) => g.either);
    assert.deepEqual(new Set(own.map((g) => g.stacks[0])), new Set(stacks), focus.id);
    assert.equal(own.length, stacks.length);
    const second = stacks.filter((s) => s.boxes[0].join === 'OR');
    assert.deepEqual(either.flatMap((g) => g.stacks.slice(1)).map((s) => s.key).sort(), second.map((s) => s.key).sort(), focus.id);
    for (const g of either) assert.equal(new Set(g.stacks.map((s) => s.key.split('|')[0])).size, 1);
    for (const g of groups) {
      const label = `${focus.id}: ${g.key}`;
      assert.ok(inside(g, bounds), label);
      for (const b of boxes) (g.stacks.includes(b.stack) ? assert.ok(inside(b, g), label) : assertNoOverlap([g, b], label));
      for (const other of groups) {
        if (other === g) continue;
        if (g.either && g.stacks.includes(other.stacks[0])) { assert.ok(inside(other, g) && other.x > g.x && other.y > g.y, label); continue; }
        if (other.either && other.stacks.includes(g.stacks[0])) continue;
        assertNoOverlap([g, other], label);
        if (g.x + g.w > other.x && other.x + other.w > g.x) assert.ok(Math.max(other.y - g.y - g.h, g.y - other.y - other.h) >= 24, `${label} is too close to ${other.key}`);
      }
    }
  }
});

test('every ingredient that can be crafted, gathered or found by chance can be expanded to show all of it', () => {
  for (const focus of focuses) {
    const open = new Map();
    const look = () => { const found = []; const walk = (row, own) => { if (row.good && !own) found.push(row); for (const s of row.up ?? []) for (const r of rows([s])) walk(r); }; for (const row of buildTree(model, focus, { toggled: open }).center.rows) walk(row, true); return found; };
    for (const row of look()) if (row.expandable) open.set(row.key, true);
    for (const row of look()) {
      const label = `${focus.id}: ${row.key}`;
      const ways = [model.recipe(row.good) && 'ingredients', model.sources(row.good).length && 'sources', model.foundIn(row.good).some((d) => !d.main) && 'chance'].filter(Boolean);
      assert.equal(Boolean(row.expandable), ways.length > 0, label);
      if (row.up) assert.deepEqual(row.up.map((s) => s.type), ways, label);
    }
  }
});

test('nodes joined by OR stand close together, however much lies behind them', () => {
  for (const focus of focuses) {
    const { groups } = lay(focus);
    for (const either of groups.filter((g) => g.either)) {
      const own = either.stacks.map((s) => groups.find((g) => !g.either && g.stacks[0] === s));
      own.slice(1).forEach((g, i) => assert.ok(Math.abs(g.y - own[i].y - own[i].h - SIZE.orGap) < 0.01, `${focus.id}: ${either.key} has ${g.y - own[i].y - own[i].h} between its nodes`));
    }
  }
});

test('columns stand well apart, and lines bend in the open space between them', () => {
  for (const focus of focuses) {
    const { groups, edges, center } = lay(focus);
    const solid = [center, ...groups];
    for (const e of edges) {
      const [from, to] = [Math.min(e.x1, e.x2), Math.max(e.x1, e.x2)]; // the edges on both sides of the gap
      const beside = solid.filter((b) => b.y <= Math.max(e.y1, e.y2) && b.y + b.h >= Math.min(e.y1, e.y2));
      const left = Math.max(...beside.filter((b) => b.x + b.w / 2 < from && b.x + b.w < to).map((b) => b.x + b.w));
      const right = Math.min(...beside.filter((b) => b.x + b.w / 2 > to && b.x > from).map((b) => b.x));
      assert.ok(Number.isFinite(right - left), e.key);
      assert.ok(right - left >= 60, `${focus.id}: only ${right - left} free beside ${e.key}`);
      assert.ok(e.mid - left >= 20 && right - e.mid >= 20, `${focus.id}: ${e.key} bends too close to a node`);
    }
  }
});

test('ingredients sit left of the centre and uses sit right of it', () => {
  const { boxes, center } = lay({ kind: 'good', id: 'flour' });
  for (const b of boxes) {
    if (b.side === 'up') assert.ok(b.x + b.w < center.x);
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
  assert.deepEqual(rows(tree.center.rows[0].up).map((r) => r.building), ['woodcutters-camp']);
});

test('crafting and gathering the same good are separate nodes, each with its own line', () => {
  const both = [...model.goods.keys()].filter((id) => model.isRaw(id) && model.recipe(id));
  for (const id of both) {
    const layout = lay({ kind: 'good', id });
    const [make, gather] = layout.center.rows[0].up;
    assert.deepEqual(layout.center.rows[0].up.map((s) => s.type).slice(0, 2), ['ingredients', 'sources'], id);
    assert.ok(rows([make]).every((r) => r.good) && rows([gather]).every((r) => r.building), id);
    const lines = layout.edges.filter((e) => e.key === `up:${id}`);
    assert.deepEqual(lines.map((e) => e.type), layout.center.rows[0].up.map((s) => s.type), id);
    assert.ok(lines[0].bottom + SIZE.orGap <= lines[1].top + 0.01, `${id}: room between the two`);
    assert.ok(Math.abs(lines[0].top + lines.at(-1).bottom) < 1, `${id}: together they are centred on the card`);
  }
});

test('an ingredient opens into a node for each way to get it', () => {
  const tools = { kind: 'good', id: 'tools' };
  const key = 'up:tools/1:crystalized-dew';
  const dew = rows(buildTree(model, tools, { toggled: new Map([[key, true]]) }).center.rows[0].up).find((r) => r.key === key);
  assert.deepEqual(dew.up.map((s) => s.type), ['ingredients', 'sources', 'chance']);
  assert.deepEqual(rows([dew.up[1]]).map((r) => r.building), ['foresters-hut']);
  const own = buildTree(model, { kind: 'building', id: 'alchemists-hut' }).center.rows.find((r) => r.good === 'crystalized-dew');
  assert.deepEqual(own.up.map((s) => s.type), ['ingredients'], 'a building shows only what it does itself');
});

test('a good that also turns up by chance gets a node with the places', () => {
  for (const id of model.goods.keys()) {
    const places = model.foundIn(id).filter((d) => !d.main);
    const up = lay({ kind: 'good', id }).center.rows[0].up ?? [];
    const chance = up.filter((s) => s.type === 'chance');
    assert.equal(chance.length, places.length ? 1 : 0, id);
    if (places.length) assert.deepEqual(rows(chance).map((r) => r.place), places, id);
  }
});

test('a traced row lights only the line of its own node', () => {
  const [make, gather] = ['ingredients', 'sources'].map((type) => ({ key: 'up:coal', type }));
  assert.deepEqual([make, gather].map((e) => feeds(e, 'up:coal/0:wood')), [true, false]);
  assert.deepEqual([make, gather].map((e) => feeds(e, 'up:coal/mine')), [false, true]);
  assert.deepEqual([make, gather].map((e) => feeds(e, 'up:coal')), [true, true], 'the good itself has both');
  const chance = { key: 'up:coal', type: 'chance' };
  assert.deepEqual([make, gather, chance].map((e) => feeds(e, 'up:coal/?basalt-tree')), [false, false, true]);
  assert.deepEqual(['up:coal', 'up:coal/mine', 'up:coal/0:wood'].map((k) => feeds(chance, k)), [true, false, false]);
  assert.equal(feeds(make, 'up:coal-dust/0:wood'), false);
  assert.equal(feeds({ key: 'down:coal', type: 'uses' }, 'down:coal/parts'), true);
});

test('the list of buildings above a box has room for a line each', () => {
  const { boxes } = lay({ kind: 'good', id: 'pie' });
  const list = boxes.find((b) => b.part === 'makers');
  const box = boxes.find((b) => b.part === 'box' && b.side === 'up');
  assert.equal(list.stack.makers.length, 5);
  assert.ok(list.h >= 5 * SIZE.maker);
  assert.ok(list.y + list.h <= box.y);
});

test('a line runs straight if it can, bends with a full curve if not, and lines to the same row share one trunk', () => {
  for (const focus of focuses) {
    const trunks = new Map();
    for (const e of lay(focus).edges) {
      const label = `${focus.id}: ${e.key}`;
      const step = Math.abs(e.y1 - e.y2);
      assert.ok(step < 0.01 || step >= 18, `${label} has a step of ${step}`);
      if (e.y2 > e.top + 14 && e.y2 < e.bottom - 14) assert.equal(step, 0, `${label} could be straight`);
      else assert.ok(Math.abs(e.y1 - (e.top + e.bottom) / 2) < 0.01, `${label} starts in the middle of its node`);
      const key = e.side + e.key;
      assert.equal(trunks.get(key) ?? e.mid, e.mid, `${label} bends beside its trunk`);
      trunks.set(key, e.mid);
    }
  }
});

test('lines that run side by side have room between them', () => {
  for (const focus of focuses) {
    const bent = lay(focus).edges.filter((e) => e.y1 !== e.y2);
    for (const a of bent) for (const b of bent) {
      if (a.key === b.key || a.mid === b.mid) continue;
      const beside = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) > Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2));
      if (beside) assert.ok(Math.abs(a.mid - b.mid) >= 18, `${focus.id}: ${a.key} and ${b.key} are ${Math.abs(a.mid - b.mid)} apart`);
    }
  }
});

test('lines never cross or run on top of each other', () => {
  for (const focus of focuses) {
    const { edges } = lay(focus);
    const vertical = (e) => ({ x: e.mid, from: Math.min(e.y1, e.y2), to: Math.max(e.y1, e.y2) });
    for (const e of edges) {
      const flat = [[e.x1, e.mid, e.y1], [e.mid, e.x2, e.y2]].map(([a, b, y]) => ({ from: Math.min(a, b), to: Math.max(a, b), y }));
      for (const other of edges) {
        if (other === e || (other.key === e.key && other.side === e.side)) continue; // lines to the same row share a trunk
        const v = vertical(other);
        const mine = vertical(e);
        const bent = v.from < v.to && mine.from < mine.to;
        assert.ok(v.x !== mine.x || (bent ? v.to + 10 <= mine.from || mine.to + 10 <= v.from : v.to <= mine.from || mine.to <= v.from), `${focus.id}: ${e.key} runs along ${other.key}`);
        for (const h of flat) assert.ok(!(h.from < v.x && v.x < h.to && v.from < h.y && h.y < v.to), `${focus.id}: ${e.key} crosses ${other.key}`);
      }
    }
  }
});
