// Gives every good its own line color and writes js/colors.js. Run: npm run colors
//
// 63 colors cannot all be far apart, so they are placed by need: goods whose lines meet at one good
// or start side by side repel strongest, every other pair less, and the freedom that is left pulls each
// toward its icon.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { layoutMap } from '../js/layout.js';
import { buildModel } from '../js/model.js';

const STAGE = '#1a2128'; // the storm at its brightest, darkened as it is while tracing
// Distance each pair is pushed toward. The push grows so steeply below it that the closest pairs decide.
const ANY = 7.5;
const MEET = 17;
const ICON = 0.8;

const ROUNDS = 250;

// ---- color math: sRGB to OKLab, where distance follows what people see --------------------------------

const linear = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const times = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);

function oklab(rgb) {
  const lms = times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], rgb).map(Math.cbrt);
  return times([[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.4072456426, -0.4327813570]], lms).map((x) => x * 100);
}

const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const luminance = (hex) => times([[0.2126, 0.7152, 0.0722]], linear(hex))[0];

/** OKLab distance times 100. About 2 is barely visible side by side; 15 is easy to tell apart. */
export const distance = (a, b) => apart(oklab(linear(a)), oklab(linear(b)));
export const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// ---- placing the colors ---------------------------------------------------------------------------------

/** Pairs most easily mixed up: ingredients of one good, whose lines meet there, and neighbors on the map. As 'a|b', sorted. */
export function meetings(model) {
  const pairs = new Set();
  for (const id of model.goods.keys()) {
    const group = (model.recipe(id)?.slots.flat() ?? []).sort();
    group.forEach((a, i) => group.slice(i + 1).forEach((b) => pairs.add(`${a}|${b}`)));
  }
  const { nodes } = layoutMap(model);
  for (const a of nodes) for (const b of nodes) {
    if (a.id < b.id && a.tier === b.tier && Math.abs(a.x - b.x) <= a.w && Math.abs(a.y - b.y) <= a.h) pairs.add(`${a.id}|${b.id}`);
  }
  return pairs;
}

/** Readable colors from the whole range a screen can show, thinned out to even steps. */
function candidates() {
  const levels = Array.from({ length: 18 }, (_, i) => (i * 15).toString(16).padStart(2, '0'));
  const kept = [];
  for (const r of levels) for (const g of levels) for (const b of levels) {
    const hex = `#${r}${g}${b}`;
    if (contrast(hex, STAGE) < 3.05) continue;
    const lab = oklab(linear(hex));
    if (kept.every((k) => apart(k.lab, lab) >= 1.9)) kept.push({ hex, lab });
  }
  return kept.map((k) => k.hex);
}

export function assign(model, seed = 17) { // of the 20 tried, 17 keeps the closest pairs furthest apart
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const goods = [...model.goods.values()];
  const met = meetings(model);
  const meet = goods.map((a) => goods.map((b) => met.has([a.id, b.id].sort().join('|'))));

  const palette = candidates();
  const n = palette.length;
  const labs = palette.map((h) => oklab(linear(h)));
  const push = (d, want) => (want / Math.max(d, 0.5)) ** 8;
  const near = new Float32Array(n * n); // cost of two goods that only share the map
  const close = new Float32Array(n * n); // cost of two goods that meet
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) {
    const d = apart(labs[i], labs[j]);
    near[i * n + j] = push(d, ANY);
    close[i * n + j] = push(d, MEET);
  }
  const pull = goods.map((g) => { // toward the icon: hue matters more than lightness
    const tint = oklab(linear(g.tint));
    return labs.map((c) => ICON * (Math.hypot(0.4 * (c[0] - tint[0]), c[1] - tint[1], c[2] - tint[2]) / 10) ** 2);
  });

  const at = goods.map((_, i) => pull[i].indexOf(Math.min(...pull[i])));
  const cost = new Float64Array(n);
  const settle = (i, heat) => {
    cost.set(pull[i]);
    for (let j = 0; j < goods.length; j += 1) {
      if (j === i) continue;
      const table = meet[i][j] ? close : near;
      const row = at[j] * n;
      for (let c = 0; c < n; c += 1) cost[c] += table[row + c];
    }
    let best = 0; let low = Infinity;
    for (let c = 0; c < n; c += 1) {
      const x = heat ? cost[c] + heat * Math.log(-Math.log(random())) : cost[c]; // a random pick that favors low cost
      if (x < low) { low = x; best = c; }
    }
    at[i] = best;
  };
  for (let round = 0; round < ROUNDS; round += 1) { // start loose, then cool down
    const heat = 0.5 * Math.max(0, 1 - round / (ROUNDS - 12)) ** 2;
    for (let i = 0; i < goods.length; i += 1) settle(i, heat);
  }
  return Object.fromEntries(goods.map((g, i) => [g.id, palette[at[i]]]));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = (path) => new URL(`../${path}`, import.meta.url);
  const model = buildModel(JSON.parse(readFileSync(file('data/game.json'), 'utf8')));
  const colors = assign(model);
  writeFileSync(file('js/colors.js'), `// Generated by tools/colors.js: one line color per good.\n\nexport const COLORS = {\n${Object.entries(colors).map(([id, hex]) => `  '${id}': '${hex}',`).join('\n')}\n};\n`);
  const met = meetings(model);
  const all = Object.keys(colors).flatMap((a, i, ids) => ids.slice(i + 1).map((b) => ({ pair: [a, b].sort().join('|'), d: distance(colors[a], colors[b]) }))).sort((x, y) => x.d - y.d);
  const show = (list) => list.slice(0, 4).map((x) => `${x.pair} ${x.d.toFixed(1)}`).join(', ');
  console.log(`closest goods that meet: ${show(all.filter((x) => met.has(x.pair)))}\nclosest goods anywhere:  ${show(all)}`);
}
