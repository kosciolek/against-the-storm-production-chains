import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemory } from '../js/memory.js';

const KEY = 'production-chains/pages';
const fake = (start = {}) => {
  const all = new Map(Object.entries(start));
  return { all, getItem: (k) => all.get(k) ?? null, setItem: (k, v) => all.set(k, String(v)) };
};
const pie = { kind: 'good', id: 'pie' };
const tea = { kind: 'good', id: 'tea' };
const empty = { open: new Set(), at: null };
const flour = { open: new Set(['up:pie/0:flour', 'down:pie']), at: { x: -12.5, y: 300, k: 0.7 } };

test('what is expanded and where the view was is remembered for each page on its own', () => {
  const storage = fake();
  const memory = createMemory(() => storage);
  assert.deepEqual(memory.load(pie), empty);
  memory.save(pie, flour);
  memory.save({ kind: 'building', id: 'cellar' }, { open: new Set(['up:wine']), at: null });
  const later = createMemory(() => storage);
  assert.deepEqual(later.load(pie), flour);
  assert.deepEqual(later.load({ kind: 'building', id: 'cellar' }), { open: new Set(['up:wine']), at: null });
  assert.deepEqual(later.load({ kind: 'good', id: 'cellar' }), empty);
});

test('a changed copy does not change what is remembered until it is saved', () => {
  const memory = createMemory(() => fake());
  memory.load(pie).open.add('up:pie/0:flour');
  assert.deepEqual(memory.load(pie), empty);
  const storage = fake();
  const mine = { open: new Set(['down:pie']), at: null };
  const kept = createMemory(() => storage);
  kept.save(pie, mine);
  mine.open.clear();
  kept.load(pie).open.add('up:pie/1:meat');
  assert.deepEqual(kept.load(pie).open, new Set(['down:pie']));
});

test('two open tabs keep each other\'s pages', () => {
  const storage = fake();
  const [one, two] = [createMemory(() => storage), createMemory(() => storage)];
  one.save(pie, flour);
  two.save(tea, flour);
  for (const memory of [one, two, createMemory(() => storage)]) assert.deepEqual([memory.load(pie), memory.load(tea)], [flour, flour]);
});

test('what could not be stored is kept, and stored once there is room', () => {
  const storage = fake();
  let full = true;
  const memory = createMemory(() => ({ ...storage, setItem: (k, v) => { if (full) throw new Error('full'); storage.setItem(k, v); } }));
  memory.save(pie, flour);
  assert.deepEqual(memory.load(pie), flour);
  full = false;
  memory.save(tea, empty);
  assert.deepEqual(createMemory(() => storage).load(pie), flour);
});

test('broken or blocked storage never breaks the page', () => {
  for (const bad of ['{', 'null', '7', '[]', '{"good/pie":5}', '{"good/pie":null}', '{"good/pie":{"open":"no","at":[]}}', '{"good/pie":{"open":{},"at":7}}', '{"good/pie":{"open":[1,null],"at":{"x":1,"y":2}}}']) {
    const memory = createMemory(() => fake({ [KEY]: bad }));
    assert.deepEqual(memory.load(pie), empty, bad);
  }
  for (const at of ['{"x":1,"y":2,"k":0}', '{"x":"1","y":2,"k":1}', '{"x":null,"y":2,"k":1}']) assert.equal(createMemory(() => fake({ [KEY]: `{"good/pie":{"open":[],"at":${at}}}` })).load(pie).at, null, at);
  const repaired = fake({ [KEY]: '{' });
  createMemory(() => repaired).save(pie, flour);
  assert.deepEqual(createMemory(() => repaired).load(pie), flour);
  const blocked = createMemory(() => { throw new Error('blocked'); });
  blocked.save(pie, flour);
  assert.deepEqual(blocked.load(pie), flour, 'still remembered until the page closes');
});
