import test from 'node:test';
import assert from 'node:assert/strict';
import { model } from './fixtures.js';
import { buildTree, layoutTree, nextLevel, SIZE } from '../js/layout.js';

const focuses = [
  ...[...model.goods.keys()].map((id) => ({ kind: 'good', id })),
  ...[...model.buildings.keys()].map((id) => ({ kind: 'building', id })),
  ...[...model.species.keys()].map((id) => ({ kind: 'species', id })),
];
const lay = (focus, options) => layoutTree(buildTree(model, focus, options));
const keyOf = (stack) => stack.key.split('|')[0]; // of its node
const rows = (stacks) => stacks.flatMap((s) => s.box?.rows ?? []); // what is listed in the card itself
const goods = (stacks) => stacks.flatMap((s) => s.slots).flat(); // what has a node of its own behind it

/** Every node of a page, by its key: the ways to get or use its good, or one line if it is collapsed. */
const nodesOf = ({ center }) => {
  const all = new Map();
  const walk = (row, side) => { if (!row[side]) return; all.set(row[side][0].key.split('|')[0], row[side]); for (const r of goods(row[side])) walk(r, side); };
  for (const row of center.rows) for (const side of ['up', 'down']) walk(row, side);
  return all;
};
const isLine = (stacks) => stacks[0].type === 'line';
const isOpen = ([{ main, header }]) => main || header.behind || header.card;
/** What is open after so many clicks on Expand One. */
const unfolded = new Map();
const unfold = (focus, clicks = focus.kind === 'good' ? 3 : 2) => {
  const id = [focus.kind, focus.id, clicks].join();
  if (unfolded.has(id)) return new Set(unfolded.get(id));
  const open = new Set();
  for (let i = 0; i < clicks; i++) for (const key of nextLevel(buildTree(model, focus, { open }))) open.add(key);
  unfolded.set(id, open);
  return new Set(open);
};
/** What a tree shows as open. */
const openIn = (tree) => [...nodesOf(tree)].flatMap(([key, [{ main, header }]]) => (main ? [] : [...(header.behind ? [key] : []), ...(header.card ? [`${key}|card`] : [])]));
const whole = (keys) => new Set([...keys].flatMap((key) => [key, `${key}|card`])); // these nodes with their cards and what is behind them

/** Every page as it opens, with everything within two steps of the centre expanded, with two or three levels expanded, and with only the cards or only what is behind them. */
const layouts = focuses.flatMap((focus) => {
  let open = new Set();
  for (let step = 0; step < 2; step++) open = whole(nodesOf(buildTree(model, focus, { open })).keys());
  const all = [...unfold(focus)];
  const only = (cards) => ({ open: new Set(all.filter((key) => key.endsWith('|card') === cards)) });
  return [{ id: `${focus.id}, cards`, ...lay(focus, only(true)) }, { id: `${focus.id}, behind`, ...lay(focus, only(false)) }, { id: focus.id, ...lay(focus) }, { id: `${focus.id}, near`, ...lay(focus, { open }) }, { id: `${focus.id}, all`, ...lay(focus, { open: unfold(focus) }) }];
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

test('a page opens with its recipe or list expanded, and what is next to it collapsed', () => {
  for (const focus of focuses) {
    const tree = buildTree(model, focus);
    assert.equal(openIn(tree).length, 0);
    for (const [key, stacks] of nodesOf(tree)) {
      if (stacks[0].main) assert.ok(focus.kind === 'good' && key === `up:${focus.id}` && !isLine(stacks), `${focus.id}: its own recipe is always there`);
      else assert.ok(isLine(stacks), `${focus.id}: ${key}`);
    }
    for (const row of tree.center.rows) if (focus.kind === 'good') for (const r of goods(row.up)) assert.ok(r.up, `${focus.id}: a node for each ingredient`);
  }
});

test('an expanded node has a collapsed node behind it for each good in it, and a collapsed one has nothing', () => {
  for (const focus of focuses) {
    for (const [key, stacks] of nodesOf(buildTree(model, focus))) {
      if (stacks[0].main) continue;
      const tree = buildTree(model, focus, { open: whole([key]) });
      const mine = nodesOf(tree);
      const inside = [...mine.keys()].filter((k) => k.startsWith(`${key}/`));
      const { card, behind } = stacks[0].header;
      assert.deepEqual([card, behind, isLine(mine.get(key))], [stacks[0].inside.some((s) => s.verb || s.box) ? false : undefined, goods(stacks[0].inside).length ? false : undefined, card === undefined], `${focus.id}: ${key}`);
      assert.deepEqual(openIn(tree).sort(), [...(behind === false ? [key] : []), ...(card === false ? [`${key}|card`] : [])], key);
      assert.deepEqual(inside, goods(mine.get(key)).map((r) => r.key), `${focus.id}: ${key}`);
      for (const k of inside) assert.ok(isLine(mine.get(k)), `${focus.id}: ${k}`);
      for (const [k, other] of mine) if (k !== key && !other[0].main) assert.ok(isLine(other), `${focus.id}: ${k} stays as it was`);
    }
  }
});

test('the card of a node and what is behind it open on their own', () => {
  const pie = { kind: 'good', id: 'pie' };
  const flour = 'up:pie/0:flour';
  const at = (...open) => { const tree = buildTree(model, pie, { open: new Set(open) }); return { stacks: nodesOf(tree).get(flour), open: openIn(tree), ...layoutTree(tree) }; };
  const [behind, card, both] = [at(flour), at(`${flour}|card`), at(flour, `${flour}|card`)];
  assert.ok(isLine(behind.stacks) && goods(behind.stacks).length === 4, 'four goods behind a node that stays one line');
  assert.deepEqual([card.stacks[0].type, card.stacks[0].makers.length > 1, goods(card.stacks).length], ['ingredients', true, 0], 'the buildings, and nothing behind them');
  assert.ok(!isLine(both.stacks) && goods(both.stacks).length === 4);
  assert.deepEqual([behind, card, both].map((x) => x.open), [[flour], [`${flour}|card`], [flour, `${flour}|card`]]);
  assert.deepEqual([behind, card, both].map(({ stacks: [{ header }] }) => [header.behind, header.card]), [[true, false], [false, true], [true, true]]);
  const [header, list] = [behind.boxes.find((b) => b.part === 'header' && keyOf(b.stack) === flour), both.boxes.find((b) => b.part === 'makers' && keyOf(b.stack) === flour)];
  const button = behind.arrows.find((a) => keyOf(a.stack) === flour);
  assert.deepEqual([button.y, button.h, button.x + button.w + SIZE.arrow.gap], [header.y, header.h, header.x], 'beside the header');
  for (const [{ edges }, box] of [[behind, button], [both, list]]) {
    const ends = edges.filter((e) => e.key.startsWith(`${flour}/`));
    assert.ok(ends.length === 4 && ends.every((e) => Math.abs(e.x2 - box.x) < 0.01 && e.y2 > box.y && e.y2 < box.y + box.h), 'the lines lead to what is there');
  }
  assert.equal(card.edges.filter((e) => e.key.startsWith(`${flour}/`)).length, 0);
});

test('a good that can only be gathered opens and closes like any other, with nothing behind it', () => {
  const insects = 'up:pie/1:insects';
  const at = (...open) => nodesOf(buildTree(model, { kind: 'good', id: 'pie' }, { open: new Set(open) })).get(insects);
  assert.deepEqual([at()[0].type, at()[0].header.card, at()[0].header.behind], ['line', false, undefined]);
  const [gather] = at(`${insects}|card`);
  assert.deepEqual([gather.type, gather.header.card], ['sources', true]);
  assert.equal(rows([gather]).filter((r) => r.place).length, model.foundIn('insects').length, 'every place');
});

test('what is remembered about nodes that are not there does no harm', () => {
  const tree = buildTree(model, { kind: 'good', id: 'pie' }, { open: new Set(['up:pie/0:flour/0:grain', 'up:pie/9:gold', 'up:pie']) });
  assert.deepEqual([openIn(tree).length, nodesOf(tree).size], [0, nodesOf(buildTree(model, { kind: 'good', id: 'pie' })).size]);
});

test('Expand One opens the next level, or first the rest of one that is partly open', () => {
  const depth = (key) => key.split('/').length - (key.startsWith('up') ? 1 : 0); // the ingredients of a good are as near as its uses
  let most = 0;
  for (const focus of focuses) {
    const open = new Set();
    for (let click = 1; ; click++) {
      const tree = buildTree(model, focus, { open });
      const next = nextLevel(tree);
      if (!next.length) { assert.deepEqual(openIn(tree).sort(), [...open].sort(), `${focus.id}: all of it is there`); break; }
      if (focus.kind === 'good') assert.deepEqual([...new Set(next.map(depth))], [Math.min(...next.map(depth))], `${focus.id}: one level at a time`);
      for (const key of next) { assert.ok(!open.has(key), key); open.add(key); }
      const left = nextLevel(buildTree(model, focus, { open }));
      if (left.length) assert.ok(Math.min(...left.map((k) => k.split('/').length)) > Math.min(...next.map((k) => k.split('/').length)) || focus.kind === 'good', `${focus.id}: this level is complete`);
      most = Math.max(most, click);
      assert.ok(click < 12, focus.id);
    }
  }
  assert.ok(most > 5);
  const pie = { kind: 'good', id: 'pie' };
  const first = nextLevel(buildTree(model, pie));
  assert.deepEqual(first.filter((k) => !k.endsWith('|card')), ['up:pie/0:flour', 'up:pie/1:herbs', 'up:pie/1:meat']);
  assert.ok(first.includes('up:pie/1:insects|card') && first.includes('down:pie|card') && first.every((k) => k.split('/').length < 3));
  const some = new Set(['up:pie/0:flour', 'up:pie/0:flour|card', 'up:pie/0:flour/1:mushrooms', 'up:pie/1:meat']);
  assert.deepEqual(nextLevel(buildTree(model, pie, { open: some })), first.filter((k) => !some.has(k)), 'the rest of this level');
  assert.ok(nextLevel(buildTree(model, pie, { open: new Set(first) })).every((k) => k.split('/').length === 3), 'then the next');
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
});

test('the main recipe has a header high enough for a large icon, and nothing stands above it', () => {
  for (const { id, center, boxes } of layouts) {
    if (center.focus.kind !== 'good') continue;
    const [title, ...parts] = boxes.filter((b) => b.stack.main);
    assert.deepEqual([title.part, title.y, title.h], ['header', center.y, SIZE.mainTitle], id);
    assert.ok(parts.every((b) => b.y >= title.y + title.h) && Math.abs(title.x + title.w / 2) < 0.01, id);
    for (const b of boxes) if (!b.stack.main) assertNoOverlap([center, b], id);
  }
});

test('the arrows beside the headers cover nothing, and no line runs across them', () => {
  for (const { id, arrows, groups, edges, pluses, bounds, center } of layouts) {
    const some = [...nodesOf({ center }).values()].filter(([{ header }]) => header?.behind !== undefined);
    assert.equal(arrows.length, some.length, `${id}: one for each node with something behind it`);
    for (const a of arrows) {
      assertNoOverlap([a, ...arrows.filter((b) => b !== a)].slice(0, 2), id);
      for (const b of [...groups, ...pluses]) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${id}: the arrow of ${a.stack.key} and ${b.key}`);
      assert.ok(a.x >= bounds.x && a.x + a.w <= bounds.x + bounds.w, `${id}: in view`);
      const crosses = ({ x1, y1, x2, y2, mid }) => {
        const inside = (y) => y > a.y && y < a.y + a.h;
        const spans = (from, to) => Math.min(from, to) < a.x + a.w - 0.01 && Math.max(from, to) > a.x + 0.01;
        return (inside(y1) && spans(x1, mid)) || (inside(y2) && spans(mid, x2)) || (mid > a.x && mid < a.x + a.w && Math.min(y1, y2) < a.y + a.h && Math.max(y1, y2) > a.y);
      };
      assert.equal(edges.find(crosses)?.key, undefined, `${id}: ${a.stack.key}`);
    }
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
      assert.ok(apart >= (keyOf(a.stack) === keyOf(b.stack) ? SIZE.wayGap - 0.01 : 1.5 * SIZE.plus), `${id}: ${a.stack.key} is ${apart} from ${b.stack.key}`);
    }
  }
});

test('a label right above every node on the left says how the good is obtained', () => {
  for (const { id, boxes } of layouts) {
    const focus = { id };
    for (const stack of new Set(boxes.filter((b) => b.stack && b.stack.type !== 'line').map((b) => b.stack))) {
      const [head, ...rest] = boxes.filter((b) => b.stack === stack && b.part !== 'header');
      if (!head) { assert.ok(stack.type === 'uses' && !stack.box, `${id}: ${stack.key}`); continue; }
      const verb = { sources: 'Gather', ingredients: 'Craft' }[stack.type]; // nothing for uses
      assert.equal(stack.verb, verb, `${focus.id}: ${stack.key}`);
      assert.deepEqual([head, ...rest].map((b) => b.part === 'head'), [Boolean(verb), ...rest.map(() => false)]);
      if (!verb) continue;
      const cards = rest[0].y;
      assert.ok(cards - head.y - head.h >= 0 && cards - head.y - head.h <= 8, `${focus.id}: ${stack.key}`);
    }
  }
});

test('every node but the main recipe has one line, which starts at the side that faces the centre', () => {
  for (const { id, boxes, groups, edges } of layouts) {
    const outer = groups.filter((g) => !g.stacks[0].main); // the main recipe leads nowhere on its right but to its uses
    assert.equal(edges.length, outer.length, id);
    assert.equal(new Set(edges.map((e) => e.key)).size, edges.length, `${id}: one line for each row`);
    for (const g of outer) {
      const up = boxes.find((b) => b.stack === g.stacks[0]).side === 'up';
      const near = up ? g.x + g.w : g.x;
      const e = edges.find((x) => x.key === keyOf(g.stacks[0]));
      assert.ok(Math.abs(e.x1 - near) < 0.01 && e.y1 > g.y + 10 && e.y1 < g.y + g.h - 10, `${id}: ${g.key}`);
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
        if (g.x + g.w > other.x && other.x + other.w > g.x) assert.ok(Math.max(other.y - g.y - g.h, g.y - other.y - other.h) >= SIZE.slot.gap - 0.01, `${label} is too close to ${other.key}`);
      }
    }
  }
  assert.ok(both > 20);
});

test('every ingredient that can be crafted, gathered or found by chance can be expanded to show all of it', () => {
  for (const focus of focuses) {
    const nodes = nodesOf(buildTree(model, focus, { open: unfold(focus) }));
    for (const [key, stacks] of nodes) {
      if (!key.startsWith('up') || !key.includes('/')) continue;
      const { good, ways } = stacks[0];
      const types = [model.recipe(good) && 'ingredients', model.harvests(good).length && 'sources'].filter(Boolean);
      if (isLine(stacks)) assert.equal(ways, types.length, `${focus.id}: ${key}`);
      else assert.deepEqual(stacks.map((s) => s.type), types, `${focus.id}: ${key}`);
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
  const { boxes, center } = lay({ kind: 'good', id: 'flour' }, { open: unfold({ kind: 'good', id: 'flour' }) });
  for (const b of boxes) {
    if (b.side === 'up') assert.ok(b.stack.main || b.x + b.w < center.x);
    if (b.side === 'down') assert.ok(b.x > center.x + center.w);
  }
  assert.ok(boxes.some((b) => b.side === 'up') && boxes.some((b) => b.side === 'down'));
});

test('a building centre lists its products and only its own way to make them', () => {
  const tree = buildTree(model, { kind: 'building', id: 'crude-workstation' }, { open: unfold({ kind: 'building', id: 'crude-workstation' }) });
  const planks = tree.center.rows.find((r) => r.good === 'planks');
  assert.deepEqual(planks.up[0].makers.map((m) => m.building.id), ['crude-workstation'], 'only itself, not how others do it');
});

test('uses are sorted by category, and species that want the good are listed', () => {
  const order = ['food', 'consumable', 'building', 'crafting', 'fuel', 'trade'];
  const check = (stacks, label) => {
    for (const stack of stacks) {
      if (stack.box) assert.ok(stack.box.title === 'Wanted by' && stack.box.rows.every((r) => r.species), label);
      const ranks = goods([stack]).map((r) => order.indexOf(model.goods.get(r.good).category));
      assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), label);
      for (const r of goods([stack])) if (r.down) check(r.down, r.key);
    }
  };
  for (const id of model.goods.keys()) {
    const down = buildTree(model, { kind: 'good', id }, { open: unfold({ kind: 'good', id }) }).center.rows[0].down ?? [];
    check(down, id);
    assert.equal(goods(down).length, model.uses(id).length, `${id}: every use has a node`);
    assert.equal(rows(down).length, model.wantedBy(id).flatMap((w) => w.species).length, id);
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
    assert.ok(goods([make]).length && !rows([make]).length && !goods([gather]).length && rows([gather]).every((r) => r.building || r.place), id);
    assert.ok(Math.abs(2 * layout.center.y + layout.center.h) < 1, `${id}: together they are the centre`);
  }
});

test('an ingredient opens into a node for each way to get it', () => {
  const tools = { kind: 'good', id: 'tools' };
  const key = 'up:tools/1:crystalized-dew';
  const dew = goods(buildTree(model, tools, { open: whole([key]) }).center.rows[0].up).find((r) => r.key === key);
  assert.deepEqual(dew.up.map((s) => s.type), ['ingredients', 'sources']);
  assert.equal(rows([dew.up[1]])[0].building, 'foresters-hut');
  const own = buildTree(model, { kind: 'building', id: 'alchemists-hut' }, { open: unfold({ kind: 'building', id: 'alchemists-hut' }) }).center.rows.find((r) => r.good === 'crystalized-dew');
  assert.deepEqual(own.up.map((s) => s.type), ['ingredients'], 'a building shows only what it does itself');
});

test('one node lists every place to gather a good, with the buildings that harvest it below', () => {
  for (const id of model.goods.keys()) {
    const up = lay({ kind: 'good', id }, {}).center.rows[0].up ?? [];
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

test('a card lists no goods: Craft lists the buildings, with room for a line each', () => {
  for (const { id, boxes, center } of layouts) {
    for (const [key, stacks] of nodesOf({ center })) {
      assert.ok(rows(stacks).every((r) => !r.good), `${id}: ${key}`);
      for (const stack of stacks.filter((s) => s.type === 'ingredients')) {
        const all = model.recipe(stack.good).makers;
        const own = center.focus.kind === 'building' && !key.includes('/') && !center.rows.find((r) => r.good === stack.good).need;
        assert.deepEqual(stack.makers, own ? all.filter((m) => m.building.id === center.focus.id) : all, `${id}: ${key}`);
        const parts = boxes.filter((b) => b.stack === stack && b.part !== 'header');
        assert.deepEqual(parts.map((b) => b.part), ['head', 'makers'], `${id}: ${key}`);
        assert.ok(parts[1].h >= stack.makers.length * SIZE.maker, `${id}: ${key}`);
      }
    }
  }
});

test('the lines of ingredients end at the list of buildings, or at the arrow if there is no list, and those of uses at the arrow', () => {
  for (const { id, boxes, arrows, edges, center } of layouts) {
    const lines = new Map(edges.map((e) => [e.key, e]));
    for (const [key, stacks] of nodesOf({ center })) {
      for (const stack of stacks.filter((s) => s.slots.length)) {
        const [up, list] = [key.startsWith('up'), stack.type === 'ingredients'];
        const target = list ? boxes.find((b) => b.stack === stack && b.part === 'makers') : arrows.find((b) => b.stack === stack);
        const ends = goods([stack]).map((row) => lines.get(row.key));
        for (const e of ends) {
          assert.ok(Math.abs(e.x2 - target.x - (up ? 0 : target.w)) < 0.01, `${id}: ${e.key} ends at the edge`);
          assert.ok(e.y2 > target.y + 7 && e.y2 < target.y + target.h - 7, `${id}: ${e.key} ends beside it`);
        }
        ends.slice(1).forEach((e, i) => {
          const apart = e.y2 - ends[i].y2;
          const [a, b] = [i, i + 1].map((n) => stack.slots.findIndex((slot) => slot.includes(goods([stack])[n])));
          assert.ok(apart >= (list ? 5.99 : 2.5) * (a === b ? 1 : 2), `${id}: ${e.key} is ${apart} from the line above`);
        });
        const middle = (ends[0].y2 + ends.at(-1).y2) / 2;
        assert.ok(Math.abs(middle - target.y - target.h / 2) < 0.01, `${id}: ${key}: in the middle`);
      }
    }
  }
});

test('a line runs straight if it can, and bends with a full curve if not', () => {
  for (const { id, edges, places } of layouts) {
    for (const e of edges) {
      const label = `${id}: ${e.key}`;
      const { y: top, h } = places.get(e.key);
      const bottom = top + h;
      const step = Math.abs(e.y1 - e.y2);
      assert.ok(step < 0.01 || step >= 17.99, `${label} has a step of ${step}`);
      if (e.y2 > top + 14.01 && e.y2 < bottom - 14.01) assert.equal(step, 0, `${label} could be straight`);
      else assert.ok(step === 0 || Math.abs(e.y1 - (top + bottom) / 2) < 0.01 || (Math.abs(step - SIZE.step) < 0.01 && e.y1 > top + 10 && e.y1 < bottom - 10), `${label} starts in the middle of its node, or as near as the curve allows`);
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
        assert.ok(v.x !== mine.x || (bent ? v.to + 2.5 <= mine.from || mine.to + 2.5 <= v.from : v.to <= mine.from || mine.to <= v.from), `${id}: ${e.key} runs along ${other.key}`);
        for (const h of flat) assert.ok(!(h.from < v.x && v.x < h.to && v.from < h.y && h.y < v.to), `${id}: ${e.key} crosses ${other.key}`);
      }
    }
  }
});

test('no line runs through a node', () => {
  for (const { id, groups, edges } of layouts) {
    for (const e of edges) for (const g of groups) {
      const through = e.mid > g.x - 8 && e.mid < g.x + g.w + 8 && Math.min(e.y1, e.y2) < g.y + g.h && Math.max(e.y1, e.y2) > g.y && e.y1 !== e.y2;
      assert.ok(!through, `${id}: ${e.key} runs through ${g.key}`);
    }
  }
});

test('a + stands where the nodes for one ingredient end and those for the next begin', () => {
  for (const { id, boxes, pluses, places, edges, center } of layouts) {
    const nodes = [...places].filter(([key]) => key !== 'center').map(([, at]) => at);
    let count = 0;
    for (const [key, stacks] of nodesOf({ center })) {
      if (!key.startsWith('up')) continue;
      const recipe = goods(stacks);
      const own = pluses.filter((p) => p.key.startsWith(`${key}|`));
      count += own.length;
      assert.equal(own.length, Math.max(0, new Set(recipe.map((row) => row.slot)).size - 1), `${id}: ${key}`);
      recipe.slice(1).forEach((row, i) => {
        const [above, below] = [places.get(recipe[i].key), places.get(row.key)];
        const between = own.filter((p) => p.y >= above.y + above.h && p.y + p.h <= below.y);
        assert.equal(between.length, row.slot === recipe[i].slot ? 0 : 1, `${id}: between ${recipe[i].key} and ${row.key}`);
      });
    }
    assert.equal(count, pluses.length, `${id}: only between ingredients`);
    assert.equal(new Set(boxes.filter((b) => b.part === 'header').map((b) => keyOf(b.stack))).size, nodes.length, id);
    for (const plus of pluses) {
      for (const at of nodes) assertNoOverlap([plus, at], `${id}: ${plus.key}`);
      for (const e of edges) assert.ok(!(e.mid > plus.x && e.mid < plus.x + plus.w && e.y1 !== e.y2 && Math.min(e.y1, e.y2) < plus.y + plus.h && Math.max(e.y1, e.y2) > plus.y), `${id}: ${e.key} runs through ${plus.key}`);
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
  for (const { id, groups } of layouts) {
    for (const [i, a] of groups.entries()) for (const b of groups.slice(i + 1)) {
      if (a.x + a.w <= b.x || b.x + b.w <= a.x) continue;
      const kin = degree(keyOf(a.stacks[0]), keyOf(b.stacks[0]));
      const apart = Math.max(b.y - a.y - a.h, a.y - b.y - b.h);
      if (kin) assert.ok(apart >= SIZE.slot.plus + 40 * kin - 0.01, `${id}: ${a.key} and ${b.key} are ${apart} apart, degree ${kin}`);
      if (kin && apart < SIZE.slot.plus + 40 * kin + 0.01) seen.add(kin);
    }
  }
  assert.ok([1, 2].every((kin) => seen.has(kin)), `the smallest distances occur: ${[...seen]}`);
});

test('alternatives stand close together, those joined by a + further apart, and any other nodes even further', () => {
  for (const { id, boxes, center, places } of layouts) {
    const group = new Map(); // node -> [the node it is behind, which ingredient it is for]
    for (const [key, stacks] of nodesOf({ center })) for (const row of goods(stacks)) group.set(row.key, [key, row.slot]);
    const nodes = boxes.filter((b) => b.part === 'header');
    let close = 0;
    for (const [key, [behind, slot]] of group) for (const [other, [too, second]] of group) {
      const [a, b] = [places.get(key), places.get(other)];
      if (behind !== too || b.y <= a.y) continue;
      const apart = b.y - a.y - a.h;
      assert.ok(apart >= (slot === second ? 11.99 : SIZE.slot.plus - 0.01), `${id}: ${key} and ${other} are ${apart} apart`);
      if (apart < 12.01) close += 1;
    }
    if (id === 'pie') assert.equal(close, 4, 'one below the other');
    const list = nodes.filter((b) => !group.has(keyOf(b.stack)) && b.side === 'up').sort((a, b) => a.y - b.y); // goods on a list
    list.slice(1).forEach((b, i) => assert.ok(b.y - list[i].y - list[i].h > SIZE.slot.plus, `${id}: ${keyOf(b.stack)} has nothing to do with ${keyOf(list[i].stack)}`));
  }
});

test('headers name the ingredients slot by slot or the uses, and nothing for goods that are only gathered', () => {
  const at = (id, clicks) => { const says = new Map(); const focus = { kind: 'good', id }; for (const [key, [{ header }]] of nodesOf(buildTree(model, focus, { open: unfold(focus, clicks) }))) says.set(key, header && [header.name, header.slots.map((slot) => slot.map((r) => r.good ?? r.species))]); return says; };
  for (const clicks of [0, 3]) {
    const pie = at('pie', clicks);
    assert.deepEqual(pie.get('up:pie/0:flour'), ['Flour', model.recipe('flour').slots]);
    assert.equal(pie.get('up:pie'), undefined, 'the main recipe shows them anyway');
    assert.deepEqual(pie.get('down:pie')[1], [model.wantedBy('pie').flatMap((w) => w.species).map((s) => s.id)]);
    assert.deepEqual(pie.get('up:pie/1:insects'), ['Insects', []]);
    assert.deepEqual(new Set(at('leather', clicks).get('down:leather')[1].flat()), new Set(model.uses('leather').map((u) => u.good)));
    assert.equal(at('barrels', clicks).get('up:barrels/0:crystalized-dew')[1].length, 3);
  }
});

test('the nodes behind one card are as wide as the longest header among them needs', () => {
  let wider = 0;
  for (const { id, boxes } of layouts) {
    const groups = new Map();
    for (const { stack, side, w } of boxes.filter((b) => b.part === 'header')) {
      const key = keyOf(stack);
      const group = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : side;
      const { name = '', slots = [] } = stack.header ?? {};
      const need = 66 + 8.2 * name.length + (slots.length ? 14 + slots.flat().length * 28 + (slots.length - 1) * 20 : 0);
      assert.ok(w >= need, `${id}: ${key} is ${w} wide and needs ${need}`);
      assert.equal(groups.get(group) ?? w, w, `${id}: ${group}`);
      groups.set(group, w);
      if (stack.main) assert.equal(w, SIZE.boxWidth.up + 2 * SIZE.groupPad, id);
    }
    if ([...groups.values()].some((w) => w > 320)) wider += 1;
    assert.ok([...groups.values()].every((w) => w < 690), id);
  }
  assert.ok(wider > 5);
});

test('a popup names the best way to gather a good, and says how many more there are', () => {
  let folded = 0;
  for (const id of model.goods.keys()) {
    const gather = buildTree(model, { kind: 'good', id }).center.rows[0].up?.find((s) => s.type === 'sources');
    if (!gather) continue;
    const { rows: few, more } = gather.brief;
    const all = rows([gather]);
    if (!more) { assert.deepEqual(few, all, id); assert.ok(few.length <= 4, `${id}: a short list needs nothing more`); continue; }
    folded += 1;
    assert.deepEqual(few.map((r) => r.key), [all[0], ...(all[0].place ? [all.find((r) => r.building)] : [])].map((r) => r.key), `${id}: the best place and the best building for it`);
    assert.equal(more.count, all.filter((r) => !few.includes(r) && (r.place || !r.slim)).length, id); // places, and buildings that need none
    assert.ok(more.icons.length && more.icons.length <= 5 && new Set(more.icons.map(String)).size === more.icons.length, `${id}: no icon twice`);
  }
  assert.ok(folded > 12, `${folded}`);
});

test('alternatives stay as close together when one of them is expanded', () => {
  const trade = { kind: 'good', id: 'pack-of-trade-goods' };
  const oil = 'up:pack-of-trade-goods/0:oil';
  const [fiber, fish] = ['plant-fiber', 'fish'].map((id) => `${oil}/0:${id}`);
  for (const open of [[oil], [oil, fish], [oil, fiber], [oil, fish, fiber]]) {
    const { places } = lay(trade, { open: whole(open) });
    assert.ok(Math.abs(places.get(fish).y - places.get(fiber).y - places.get(fiber).h - SIZE.slot.gap) < 0.01, `${open.length} expanded`);
  }
});

test('a collapsed node knows what it would show', () => {
  for (const focus of focuses.slice(0, 40)) {
    const closed = nodesOf(buildTree(model, focus));
    for (const [key, [stack]] of closed) {
      if (stack.type !== 'line') continue;
      const open = nodesOf(buildTree(model, focus, { open: whole([key]) })).get(key);
      assert.equal(stack.inside.length, stack.ways, key);
      if (stack.header.card === undefined) continue;
      assert.deepEqual(stack.inside.map((s) => [s.type, s.makers.map((m) => m.building.id), goods([s]).map((r) => r.good), rows([s]).map((r) => r.key)]), open.map((s) => [s.type, s.makers.map((m) => m.building.id), goods([s]).map((r) => r.good), rows([s]).map((r) => r.key)]), `${focus.id}: ${key}`);
    }
  }
});

test('expanding a node makes no other node wider', () => {
  for (const focus of focuses) {
    const open = unfold(focus);
    for (const key of [...open].slice(0, 6)) {
      const rest = new Set([...open].filter((k) => k !== key && !k.startsWith(`${key}/`)));
      const [before, after] = [rest, open].map((o) => lay(focus, { open: o }).places);
      for (const [other, at] of before) assert.equal(after.get(other).w, at.w, `${focus.id}: ${other} when ${key} is expanded`);
    }
  }
});

test('a node keeps its header and its width when it collapses or expands', () => {
  for (const focus of focuses) {
    const open = unfold(focus);
    const before = lay(focus, { open });
    for (const key of [...open].filter((k) => k.endsWith('|card')).slice(0, 6).map((k) => k.split('|')[0])) {
      const after = lay(focus, { open: new Set([...open].filter((k) => k.split('|')[0] !== key && !k.startsWith(`${key}/`))) });
      const [a, b] = [before, after].map(({ boxes }) => boxes.find((x) => x.part === 'header' && keyOf(x.stack) === key));
      assert.ok(a.stack.type !== 'line' && b.stack.type === 'line', key);
      assert.deepEqual([a.w, a.side, a.stack.good], [b.w, b.side, b.stack.good], `${focus.id}: ${key}`);
      assert.deepEqual([a, b].map(({ stack: { header } }) => [header.name, header.slots.map((slot) => slot.map((r) => r.key))]).map(String), Array(2).fill(String([b.stack.header.name, b.stack.header.slots.map((slot) => slot.map((r) => r.key))])));
    }
  }
});

test('every node has its header at the top, and nothing else if it is collapsed', () => {
  for (const { id, boxes, places } of layouts) {
    const headers = new Map(boxes.filter((b) => b.part === 'header').map((b) => [keyOf(b.stack), b]));
    for (const [key, at] of places) {
      const header = headers.get(key);
      assert.equal(Boolean(header), key !== 'center', `${id}: ${key}`);
      if (header) assert.deepEqual([header.x, header.y, header.w, header.h], [at.x, at.y, at.w, header.stack.main ? SIZE.mainTitle : SIZE.header], `${id}: ${key}`);
      if (header?.stack.type === 'line') assert.ok(Math.abs(at.h - SIZE.header) < 0.01, `${id}: ${key} is only a header`);
    }
  }
});

