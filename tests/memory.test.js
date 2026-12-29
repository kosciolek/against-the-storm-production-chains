import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemory } from '../js/memory.js';

const fake = (start = {}) => {
  const all = new Map(Object.entries(start));
  return { all, getItem: (k) => all.get(k) ?? null, setItem: (k, v) => all.set(k, String(v)) };
};
const pie = { kind: 'good', id: 'pie' };

test('what was opened or closed is remembered for each page on its own', () => {
  const storage = fake();
  const memory = createMemory(() => storage);
  assert.equal(memory.load(pie).size, 0);
  memory.save(pie, new Map([['up:pie', false], ['up:pie/1:meat', true]]));
  memory.save({ kind: 'building', id: 'cellar' }, new Map([['up:wine', false]]));
  const later = createMemory(() => storage);
  assert.deepEqual([...later.load(pie)], [['up:pie', false], ['up:pie/1:meat', true]]);
  assert.deepEqual([...later.load({ kind: 'building', id: 'cellar' })], [['up:wine', false]]);
  assert.equal(later.load({ kind: 'good', id: 'cellar' }).size, 0);
  assert.equal(later.load(null).size, 0);
});

test('a changed copy does not change what is remembered until it is saved', () => {
  const storage = fake();
  const memory = createMemory(() => storage);
  memory.load(pie).set('up:pie', false);
  assert.equal(memory.load(pie).size, 0);
  const mine = new Map([['up:pie', true]]);
  memory.save(pie, mine);
  mine.set('up:pie', false);
  memory.load(pie).set('up:pie/1:meat', true);
  assert.deepEqual([...memory.load(pie)], [['up:pie', true]]);
});

test('two open tabs keep each other\'s pages', () => {
  const storage = fake();
  const [one, two] = [createMemory(() => storage), createMemory(() => storage)];
  const tea = { kind: 'good', id: 'tea' };
  one.save(pie, new Map([['up:pie', false]]));
  two.save(tea, new Map([['up:tea', false]]));
  for (const memory of [one, two, createMemory(() => storage)]) assert.deepEqual([memory.load(pie).size, memory.load(tea).size], [1, 1]);
});

test('what could not be stored is kept, and stored once there is room', () => {
  const storage = fake();
  let full = true;
  const memory = createMemory(() => ({ ...storage, setItem: (k, v) => { if (full) throw new Error('full'); storage.setItem(k, v); } }));
  memory.save(pie, new Map([['up:pie', false]]));
  full = false;
  memory.save({ kind: 'good', id: 'tea' }, new Map([['up:tea', false]]));
  assert.equal(createMemory(() => storage).load(pie).get('up:pie'), false);
});

test('the view of each page is remembered, and whether its nodes are collapsed', () => {
  const storage = fake();
  const memory = createMemory(() => storage);
  assert.equal(memory.view(pie), null);
  memory.saveView(pie, { lines: true, at: { x: -12.5, y: 300, k: 0.7 } });
  memory.saveView({ kind: 'good', id: 'tea' }, { lines: false, at: null });
  memory.save(pie, new Map([['up:pie', false]]));
  const later = createMemory(() => storage);
  assert.deepEqual(later.view(pie), { lines: true, at: { x: -12.5, y: 300, k: 0.7 } });
  assert.deepEqual(later.view({ kind: 'good', id: 'tea' }), { lines: false, at: null });
  assert.equal(later.load(pie).size, 1, 'kept apart from what is expanded');
});

test('a view that makes no sense is ignored', () => {
  for (const bad of ['{', '[]', '{"good/pie":5}', '{"good/pie":{"at":{"x":1,"y":2,"k":3}}}']) assert.equal(createMemory(() => fake({ 'production-chains/views': bad })).view(pie), null, bad);
  for (const at of ['7', '{}', '{"x":1,"y":2}', '{"x":1,"y":2,"k":0}', '{"x":"1","y":2,"k":1}', '{"x":null,"y":2,"k":1}']) assert.deepEqual(createMemory(() => fake({ 'production-chains/views': `{"good/pie":{"lines":true,"at":${at}}}` })).view(pie), { lines: true, at: null }, at);
  const blocked = createMemory(() => { throw new Error('blocked'); });
  blocked.saveView(pie, { lines: true, at: { x: 1, y: 2, k: 1 } });
  assert.deepEqual(blocked.view(pie), { lines: true, at: { x: 1, y: 2, k: 1 } }, 'still remembered until the page closes');
});

test('broken or blocked storage never breaks the page', () => {
  for (const bad of ['{', 'null', '7', '[]', '{"good/pie":5}', '{"good/pie":{"up:pie":"no"}}']) {
    const storage = fake({ 'production-chains/expanded': bad });
    const memory = createMemory(() => storage);
    assert.equal(memory.load(pie).size, 0, bad);
    memory.save(pie, new Map([['up:pie', false]]));
    assert.equal(memory.load(pie).get('up:pie'), false, bad);
  }
  const blocked = createMemory(() => { throw new Error('blocked'); });
  blocked.save(pie, new Map([['up:pie', false]]));
  assert.equal(blocked.load(pie).get('up:pie'), false, 'still remembered until the page closes');
  const full = createMemory(() => ({ getItem: () => null, setItem: () => { throw new Error('full'); } }));
  full.save(pie, new Map([['up:pie', false]]));
  assert.equal(full.load(pie).get('up:pie'), false);
});
