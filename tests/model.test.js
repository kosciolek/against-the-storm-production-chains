import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { data, model, root } from './fixtures.js';

const source = (good, building) => model.sources(good).find((s) => s.building.id === building)?.recipe;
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
    const goods = [...b.cost, ...b.recipes, ...b.recipes.flatMap((r) => [...(r.extra ?? []), ...(r.slots ?? []).flat()])].map((x) => x.good);
    for (const id of b.engineWater ? [...goods, b.engineWater] : goods) assert.ok(model.goods.has(id), `${b.id}: ${id}`);
    for (const r of b.recipes) assert.ok(!r.need || model.needs.has(r.need), `${b.id}: ${r.need}`);
  }
  for (const n of data.needs) assert.ok(model.goods.has(n.good), n.id);
  for (const s of data.species) for (const n of s.needs) assert.ok(model.needs.has(n), `${s.id}: ${n}`);
  for (const d of data.deposits) {
    for (const x of [d, ...d.extra]) assert.ok(model.goods.has(x.good), `${d.name}: ${x.good}`);
    for (const id of d.by) assert.ok(model.buildings.has(id), `${d.name}: ${id}`);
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
      const pattern = (slots) => slots.map((slot) => [...slot].sort().join()).sort();
      assert.deepEqual(pattern(maker.recipe.slots.map((slot) => slot.map((x) => x.good))), pattern(recipe.slots), `${maker.building.id} ${id}`);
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

test('some goods are both gathered and made', () => {
  const both = [...model.goods.keys()].filter((id) => model.isRaw(id) && model.recipe(id));
  assert.deepEqual(both.sort(), ['clay', 'coal', 'crystalized-dew', 'eggs', 'herbs', 'leather', 'meat', 'mushrooms', 'reed', 'resin']);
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


test('the pond decides how much a fishing hut catches', () => {
  const catches = (id) => Object.fromEntries(model.buildings.get(id).recipes.map((r) => [r.good, [r.amount, r.most ?? r.amount]]));
  assert.deepEqual(catches('fishing-hut'), { fish: [1, 2], scales: [1, 2], algae: [1, 2] });
  assert.deepEqual(catches('small-fishing-hut'), { fish: [1, 1], scales: [1, 1], algae: [1, 1] });
  for (const b of data.buildings) for (const r of b.recipes) assert.ok(r.most === undefined || (b.kind === 'camp' && r.most > r.amount), b.id);
});

test('ways to gather a good are grouped by building, the most useful first', () => {
  const show = (id) => model.harvests(id).map((h) => [h.places.map((p) => p.name).join(', '), h.makers.map((m) => `${m.building.name} ${h.amount ? `${h.amount.join('-')} in ` : ''}${m.time}`).join(', ')]);
  assert.deepEqual(show('leather'), [
    ['Water Strider Molt', "Harvesters' Camp 1-2 in 8"],
    ['Leech Broodmother, Slickshell Broodmother, Snake Nest', "Trappers' Camp 17, Small Trappers' Camp 25"],
    ['Dead Leviathan', "Trappers' Camp 17"],
    ['Abyssal Tree, Overgrown Abyssal Tree, Mushwood', "Woodcutters' Camp 7"],
  ]);
  assert.deepEqual(show('stone').slice(0, 2).map(([places]) => places), ['Basalt Tree', 'Overgrown Stone Node, Stone Node, Stone Node (Petrified Necropolis)']);
  assert.deepEqual(show('vegetables').map(([places, makers]) => places || makers), ['Hallowed Small Farm 9-9 in 60', 'Homestead 6-6 in 60', 'Moss Broccoli Patch', 'Small Farm 3-3 in 60', 'Kelpwood']);
  assert.deepEqual(model.harvests('planks'), []);
  for (const id of model.goods.keys()) {
    const all = model.harvests(id);
    assert.ok(all.findIndex((h) => !h.amount) === -1 || all.slice(all.findIndex((h) => !h.amount)).every((h) => !h.amount), `${id}: sure ways come before chances`);
    assert.deepEqual(new Set(all.flatMap((h) => h.places.map((p) => p.id))), new Set(model.foundIn(id).map((p) => p.id)), id);
    for (const s of model.sources(id)) assert.ok(all.some((h) => h.amount && h.makers.some((m) => m.building === s.building)), `${id}: ${s.building.id}`);
    for (const h of all) {
      assert.ok(h.makers.length && h.makers.every((m) => m.time > 0), id);
      for (const place of h.places) assert.deepEqual(new Set(place.versions.flatMap((v) => v.by)), new Set(h.makers.map((m) => m.building.id)), `${id}: ${place.name}`);
    }
  }
});

test('what a place always gives twice counts as its yield, not as a chance', () => {
  for (const d of data.deposits) assert.ok(!d.extra.some((x) => x.good === d.good && x.chance === 1), d.name);
  assert.equal(data.deposits.find((d) => d.name === 'Lush Tree').amount, 2);
  for (const [good, camp, from] of [['wood', 'woodcutters-camp', 'Lush Tree'], ['leather', 'harvesters-camp', 'Water Strider Molt (Large)'], ['sea-marrow', 'stonecutters-camp', 'Sea Marrow Node (Large)']]) {
    const { amount, most, mostFrom } = source(good, camp);
    assert.deepEqual([amount, most, mostFrom], [1, 2, from]);
  }
  assert.equal(source('fish', 'fishing-hut').mostFrom, 'Thunderfish Pond (Large)');
});

test('deposits count only if they are on a map you can settle on', () => {
  const names = (good) => model.foundIn(good).map((d) => d.name);
  assert.ok(!data.deposits.some((d) => d.name === 'Deep Pond'), 'only an effect creates it');
  for (const good of ['meat', 'eggs']) assert.ok(!names(good).some((n) => /Wormtongue/.test(n)), good);
  assert.ok(names('insects').includes('Wormtongue Nest'));
  const stone = model.foundIn('meat').find((d) => /Stone Node/.test(d.name));
  assert.deepEqual([stone.name, stone.least, stone.most, stone.versions.map((v) => v.size)], ['Stone Node (Petrified Necropolis)', 0.3, 0.3, ['Small']], 'a modifier of the map adds it');
  assert.deepEqual(model.foundIn('roots').filter((d) => /^Stone Node/.test(d.name)).map((d) => [d.name, d.least, d.most]), [['Stone Node', 0.2, 0.3]]);
});

test('specializations that give comfort instead of more yield are marked', () => {
  assert.deepEqual([...data.comfort].sort(), ['Brewing', 'Engineering', 'Rainwater', 'Tailoring', 'Warmth']);
  for (const t of data.comfort) assert.ok(data.species.some((s) => s.specializations.includes(t)), t);
});

test('woodcutters get stone from the trees that are made of it', () => {
  const [stone, wood] = [source('stone', 'woodcutters-camp'), source('wood', 'woodcutters-camp')];
  assert.deepEqual([stone.amount, stone.time, stone.note, wood.note], [1, wood.time, 'from Basalt Trees', undefined], 'not "only": Crimsonreach Trees have a chance of it');
});

test('waters say when a building collects them', () => {
  for (const [good, season] of [['drizzle-water', 'Drizzle'], ['clearance-water', 'Clearance'], ['storm-water', 'Storm']]) {
    for (const id of ['rain-collector', 'advanced-rain-collector']) assert.equal(source(good, id).note, `only in ${season}`, id);
    const pump = source(good, 'geyser-pump');
    assert.deepEqual([pump.note, pump.stars], ['only from its geyser', undefined], 'and a pump has no grade');
  }
});

test('found in lists deposits that give a good as the main or a bonus yield', () => {
  const eggs = model.foundIn('eggs');
  assert.ok(eggs.some((d) => d.name === 'Snake Nest' && d.main && d.least === 1));
  assert.ok(eggs.some((d) => d.name === 'Leech Broodmother (Large)' && !d.main && d.most === 0.2), 'only the large one drops eggs');
  assert.ok(eggs.findIndex((d) => !d.main) > eggs.findLastIndex((d) => d.main), 'sure finds first');
});

test('small and large versions of a place are one entry with a range of chances', () => {
  const place = (good, id) => model.foundIn(good).find((d) => d.id === id);
  assert.deepEqual(model.foundIn('incense').map((d) => [d.name, d.good, d.least, d.most]), [['Crimsonreach Tree', 'wood', 0.2, 0.2]]);
  const clay = place('copper-ore', 'clay-node');
  assert.deepEqual([clay.name, clay.good, clay.least, clay.most, clay.versions.length], ['Clay Node', 'clay', 0.5, 0.75, 2]);
  assert.equal(place('leather', 'leech-broodmother').most, 1, '100% and another 60% is still a sure find, not 160%');
  assert.deepEqual(place('stone', 'coal-vein').versions[0].by, ['mine']);
  assert.deepEqual(place('sea-marrow', 'copperfin-trout-pond').versions.map((v) => v.by.length).sort(), [1, 2], 'a small hut cannot fish the large pond');
  for (const d of data.deposits) { assert.ok(d.by.length, d.name); for (const id of d.by) assert.ok(model.buildings.has(id), id); for (const x of d.extra) assert.ok(model.goods.has(x.good), x.good); }
});

test('search ranks a prefix match above a match inside the name', () => {
  assert.equal(model.search('pla')[0].id, 'planks');
  assert.equal(model.search('rain')[0].id, 'rain-collector', 'not Training Gear, which is a good and comes first in the data');
  assert.deepEqual(ids(model.search('  ')), []);
  assert.ok(model.search('druid').some((x) => x.id === 'druids-hut'));
});
