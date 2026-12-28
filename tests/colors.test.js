import test from 'node:test';
import assert from 'node:assert/strict';
import { data, model } from './fixtures.js';
import { COLORS } from '../js/colors.js';
import { carries } from '../js/layout.js';
import { contrast, distance, meetings } from '../tools/colors.js';

const ids = data.goods.map((g) => g.id);
const pairs = ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b]));
const gap = ([a, b]) => distance(COLORS[a], COLORS[b]);

test('every good has a color (after new game data: npm run colors)', () => {
  assert.deepEqual(Object.keys(COLORS).sort(), [...ids].sort());
  for (const id of ids) assert.match(COLORS[id], /^#[0-9a-f]{6}$/, id);
});

test('distance is a perceptual difference: 0 for the same color, 100 from black to white', () => {
  assert.equal(distance('#d98a1f', '#d98a1f'), 0);
  assert.equal(Math.round(distance('#000000', '#ffffff')), 100);
});

test('goods whose lines meet or start side by side are easy to tell apart', () => {
  const met = meetings(model);
  assert.ok(met.has('flour|meat'), 'both go into pie');
  assert.ok(met.has('dye|planks'), 'neighbors on the map');
  for (const pair of pairs) if (met.has([...pair].sort().join('|'))) assert.ok(gap(pair) >= 13, `${pair} ${gap(pair).toFixed(1)}`);
});

// With 63 colors on screen the closest pair cannot get much past 7.
test('no two goods anywhere have nearly the same color', () => {
  for (const pair of pairs) assert.ok(gap(pair) >= 6, `${pair} ${gap(pair).toFixed(1)}`);
});

test('every color stands out from the darkened storm', () => {
  for (const id of ids) assert.ok(contrast(COLORS[id], '#1a2128') >= 3, id);
});

test('a line carries the good that travels along it to the traced row', () => {
  assert.equal(carries('up:pie', 'up:pie/0:flour'), 'flour');
  assert.equal(carries('up:pie', 'up:pie/0:flour/0:grain'), 'flour');
  assert.equal(carries('up:pie/0:flour', 'up:pie/0:flour/0:grain'), 'grain');
  assert.equal(carries('up:pie/0:flour', 'up:pie/0:flour'), 'flour', 'the line of the traced row itself');
  assert.equal(carries('up:wood', 'up:wood/woodcutters-camp'), 'wood', 'a building gives the good');
  assert.equal(carries('down:wood', 'down:wood/planks'), 'wood');
  assert.equal(carries('down:wood', 'down:wood/planks/barrels'), 'wood');
  assert.equal(carries('down:wood/planks', 'down:wood/planks/barrels'), 'planks');
  assert.equal(carries('down:pie', 'down:pie/human'), 'pie');
});
