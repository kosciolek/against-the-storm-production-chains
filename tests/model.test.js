import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { data, model, root } from './fixtures.js';

const ids = (list) => list.map((x) => x.good ?? x.id).sort();

test('the favicon is a square PNG with transparency', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const [, href] = html.match(/<link rel="icon"[^>]* href="([^"]+)"/);
  const png = readFileSync(new URL(href, root));
  assert.equal(png.toString('latin1', 1, 4), 'PNG', href);
  assert.equal(png.readUInt32BE(16), png.readUInt32BE(20), 'square');
  assert.equal(png[25], 6, 'color type 6: RGB with alpha');
});

test('every good, building and species has its icon on disk', () => {
  for (const kind of ['goods', 'buildings', 'species']) {
    for (const { id } of data[kind]) assert.ok(existsSync(new URL(`assets/${kind}/${id}.webp`, root)), `${kind}/${id}`);
  }
});

test('ids are unique and every reference resolves', () => {
  for (const kind of ['goods', 'buildings', 'species', 'needs']) {
    assert.equal(new Set(data[kind].map((x) => x.id)).size, data[kind].length, kind);
  }
  for (const b of data.buildings) {
    for (const r of b.recipes) {
      assert.ok(model.goods.has(r.good), `${b.id}: ${r.good}`);
      for (const slot of r.slots ?? []) for (const x of slot) assert.ok(model.goods.has(x.good), `${b.id}: ${x.good}`);
    }
  }
});

test('a recipe lists its slots, with alternatives inside a slot', () => {
  const pie = model.recipe('pie');
  assert.deepEqual(pie.slots[0], ['flour']);
  assert.deepEqual([...pie.slots[1]].sort(), ['berries', 'fish', 'herbs', 'insects', 'meat']);
  assert.equal(model.recipe('wood'), null);
});

test('makers are ordered best first and carry their own amounts', () => {
  const makers = model.recipe('planks').makers;
  assert.deepEqual(makers.map((m) => m.stars), [3, 2, 2, 2, 0]);
  assert.equal(makers[0].building.id, 'lumber-mill');
  assert.equal(makers[0].amounts[0].wood, 3);
  assert.equal(makers.at(-1).amounts[0].wood, 8);
});

test('all makers of a good share one slot pattern', () => {
  for (const id of model.goods.keys()) {
    const recipe = model.recipe(id);
    for (const maker of recipe?.makers ?? []) {
      recipe.slots.forEach((slot, i) => assert.deepEqual(Object.keys(maker.amounts[i]).sort(), [...slot].sort(), `${maker.building.id} ${id}`));
    }
  }
});

test('uses say whether the good is required or one of several options', () => {
  const flour = model.uses('flour').find((u) => u.good === 'pie');
  assert.equal(flour.options, 1);
  const berries = model.uses('berries').find((u) => u.good === 'pie');
  assert.equal(berries.options, 5);
  assert.deepEqual(model.uses('pack-of-luxury-goods'), []);
});

test('raw goods have sources, crafted goods do not', () => {
  assert.deepEqual(model.sources('wood').map((s) => s.building.id), ['woodcutters-camp']);
  assert.ok(model.sources('coal').some((s) => s.building.id === 'mine'));
  assert.deepEqual(model.sources('planks'), []);
});

test('steps run from the shortest route to the longest', () => {
  const range = (id) => Object.values(model.steps(id));
  assert.deepEqual(range('wood'), [0, 0]);
  assert.deepEqual(range('meat'), [0, 0], 'gathered, even though the Ranch also makes it');
  assert.deepEqual(range('planks'), [1, 1]);
  assert.deepEqual(range('tools'), [1, 3], 'wood or planks, dew or copper bars');
  assert.deepEqual(range('pack-of-luxury-goods'), [2, 6], 'incense is the short way');
  for (const id of model.goods.keys()) {
    if (model.isRaw(id)) continue;
    const { least, most } = model.steps(id);
    for (const slot of model.recipe(id).slots) {
      assert.ok(slot.some((x) => model.steps(x).least < least), `${id}: every slot has an option on the shortest route`);
      for (const x of slot) assert.ok(model.steps(x).most < most, `${x} -> ${id}`);
    }
  }
});

test('oil as one of several fuels does not add a step', () => {
  for (const id of ['copper-bars', 'pottery', 'jerky', 'incense', 'purging-fire']) assert.equal(model.steps(id).least, 1, id);
});

test('goods that are both gathered and made know their crafted steps', () => {
  const both = [...model.goods.keys()].filter((id) => model.isRaw(id) && model.recipe(id));
  assert.deepEqual(both.sort(), ['clay', 'coal', 'crystalized-dew', 'eggs', 'herbs', 'leather', 'meat', 'mushrooms', 'reed', 'resin']);
  for (const id of both) assert.deepEqual(Object.values(model.crafting(id)), [1, 1], id);
});

test('upstream and downstream follow the whole chain', () => {
  assert.deepEqual([...model.upstream('planks')], ['wood']);
  assert.ok(model.upstream('pie').has('grain'), 'through flour');
  assert.ok(model.downstream('grain').has('pie'));
  assert.ok(!model.downstream('grain').has('grain'));
});

test('species want goods directly and through services', () => {
  assert.deepEqual(model.wantedBy('pie').flatMap((w) => w.species.map((s) => s.id)).sort(), ['frog', 'human', 'lizard']);
  const ale = model.wantedBy('ale');
  assert.equal(ale[0].need.name, 'Leisure');
  assert.ok(ale[0].buildings.some((b) => b.id === 'tavern'));
});

test('no text keeps an unfilled game placeholder', () => {
  for (const good of data.goods) assert.doesNotMatch(good.text, /[{}<>]/, good.id);
});

test('sentences in descriptions are separated by a space', () => {
  for (const good of data.goods) assert.doesNotMatch(good.text, /[.!?][A-Z]/, good.id);
});

test('found in lists deposits that give a good as the main or a bonus yield', () => {
  const eggs = model.foundIn('eggs');
  assert.ok(eggs.some((d) => d.name.startsWith('Snake Nest') && d.chance === 1));
  assert.ok(eggs.some((d) => d.name.startsWith('Leech Broodmother') && d.chance < 1));
});

test('search ranks a prefix match above a match inside the name', () => {
  assert.equal(model.search('pla')[0].id, 'planks');
  assert.deepEqual(ids(model.search('  ')), []);
  assert.ok(model.search('druid').some((x) => x.id === 'druids-hut'));
});
