import test from 'node:test';
import assert from 'node:assert/strict';
import { model } from './fixtures.js';
import { buildTree, layoutTree, layoutMap, SIZE } from '../js/layout.js';

const focuses = [
  ...[...model.goods.keys()].map((id) => ({ kind: 'good', id })),
  ...[...model.buildings.keys()].map((id) => ({ kind: 'building', id })),
  ...[...model.species.keys()].map((id) => ({ kind: 'species', id })),
];
const lay = (focus) => layoutTree(buildTree(model, focus));
const rows = (stack) => stack.boxes.flatMap((b) => b.rows);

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
  assert.equal(planks.up.maker.building.id, 'crude-workstation');
  assert.equal(rows(planks.up)[0].amount, 8);
});

test('a raw good shows where it is gathered', () => {
  const tree = buildTree(model, { kind: 'good', id: 'wood' });
  assert.deepEqual(rows(tree.center.rows[0].up).map((r) => r.building), ['woodcutters-camp']);
});

test('the list of buildings above a box has room for a line each', () => {
  const { boxes } = lay({ kind: 'good', id: 'pie' });
  const list = boxes.find((b) => b.part === 'makers');
  const box = boxes.find((b) => b.part === 'box' && b.side === 'up');
  assert.equal(list.stack.makers.length, 5);
  assert.ok(list.h >= 5 * SIZE.maker);
  assert.ok(list.y + list.h <= box.y);
});

test('the map groups goods by their shortest route', () => {
  const { nodes } = layoutMap(model);
  const spans = [0, 1, 2].map((n) => nodes.filter((x) => model.steps(x.id).least === n).map((x) => x.x));
  assert.deepEqual(spans.map((xs) => xs.length), [27, 25, 11]);
  for (const n of [1, 2]) assert.ok(Math.min(...spans[n]) >= Math.max(...spans[n - 1]) + SIZE.tile.w + SIZE.tierGap, `a gap before ${n}`);
});

test('the map places every good once, ingredients on the left, without overlap', () => {
  const map = layoutMap(model);
  assert.equal(map.nodes.length, model.goods.size);
  assertNoOverlap(map.nodes, 'map');
  for (const e of map.edges) if (!model.isRaw(e.to)) assert.ok(map.at.get(e.from).x < map.at.get(e.to).x, `${e.from} -> ${e.to}`);
});

test('lines never cross or run on top of each other', () => {
  for (const focus of focuses) {
    const { edges } = lay(focus);
    const vertical = (e) => ({ x: e.mid, from: Math.min(e.y1, e.y2), to: Math.max(e.y1, e.y2) });
    for (const e of edges) {
      const flat = [[e.x1, e.mid, e.y1], [e.mid, e.x2, e.y2]].map(([a, b, y]) => ({ from: Math.min(a, b), to: Math.max(a, b), y }));
      for (const other of edges) {
        if (other === e) continue;
        const v = vertical(other);
        const mine = vertical(e);
        assert.ok(v.x !== mine.x || v.to <= mine.from || mine.to <= v.from, `${focus.id}: ${e.key} runs along ${other.key}`);
        for (const h of flat) assert.ok(!(h.from < v.x && v.x < h.to && v.from < h.y && h.y < v.to), `${focus.id}: ${e.key} crosses ${other.key}`);
      }
    }
  }
});
