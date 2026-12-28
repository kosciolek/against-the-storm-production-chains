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
  const memory = createMemory(() => fake());
  memory.load(pie).set('up:pie', false);
  assert.equal(memory.load(pie).size, 0);
});

test('broken or blocked storage never breaks the page', () => {
  for (const bad of ['{', 'null', '7', '[]', '{"good/pie":5}', '{"good/pie":{"up:pie":"no"}}']) {
    const memory = createMemory(() => fake({ 'production-chains/expanded': bad }));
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
