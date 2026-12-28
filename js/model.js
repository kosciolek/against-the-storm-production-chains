// Indexes over data/game.json. Pure: no DOM.

export function buildModel(data) {
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const goods = byId(data.goods);
  const buildings = byId(data.buildings);
  const species = byId(data.species);
  const needs = byId(data.needs);

  const recipes = new Map(); // good -> { good, slots, makers }
  const sources = new Map(); // good -> [{ building, recipe }]
  const services = new Map(); // need -> [building]
  const push = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);

  for (const building of data.buildings) {
    for (const recipe of building.recipes) {
      if (recipe.need) push(services, recipe.need, building);
      else if (recipe.slots) {
        if (!recipes.has(recipe.good)) recipes.set(recipe.good, { good: recipe.good, slots: recipe.slots.map((s) => s.map((x) => x.good)), makers: [] });
        const entry = recipes.get(recipe.good);
        entry.makers.push({ building, recipe, stars: recipe.stars, amount: recipe.amount, time: recipe.time, amounts: alignSlots(entry.slots, recipe.slots) });
      } else push(sources, recipe.good, { building, recipe });
    }
  }
  const best = (a, b) => b.stars - a.stars || a.building.name.localeCompare(b.building.name);
  for (const r of recipes.values()) r.makers.sort(best);
  for (const list of sources.values()) list.sort((a, b) => b.recipe.stars - a.recipe.stars || a.building.name.localeCompare(b.building.name));

  const uses = new Map();
  for (const r of recipes.values()) for (const slot of r.slots) for (const good of slot) push(uses, good, { good: r.good, options: slot.length });

  const recipe = (id) => recipes.get(id) ?? null;
  const isRaw = (id) => sources.has(id) || !recipes.has(id);

  // Crafting steps, by the shortest and the longest choice of ingredients. Gathered goods take none.
  const known = new Map();
  const steps = (id) => {
    if (!known.has(id)) known.set(id, isRaw(id) ? { least: 0, most: 0 } : crafting(id));
    return known.get(id);
  };
  /** The steps when you do craft it, also for goods you could gather. */
  const crafting = (id) => {
    const slots = recipe(id).slots.map((slot) => slot.map(steps));
    return {
      least: 1 + Math.max(...slots.map((slot) => Math.min(...slot.map((x) => x.least)))),
      most: 1 + Math.max(...slots.flat().map((x) => x.most)),
    };
  };

  const walk = (id, next, seen = new Set()) => {
    for (const other of next(id)) if (!seen.has(other)) walk(other, next, seen.add(other));
    return seen;
  };
  // Chains stop at raw goods: meat can come from a Ranch, but you would normally just gather it.
  const upstream = (id) => walk(id, (x) => (x !== id && isRaw(x) ? [] : recipe(x)?.slots.flat() ?? []));
  const downstream = (id) => walk(id, (x) => (x !== id && isRaw(x) ? [] : (uses.get(x) ?? []).map((u) => u.good)));

  const wantedBy = (id) => data.needs.filter((n) => n.good === id).map((need) => ({
    need,
    species: data.species.filter((s) => s.needs.includes(need.id)),
    buildings: services.get(need.id) ?? [],
  }));

  const foundIn = (id) => data.deposits.flatMap((d) => {
    if (d.good === id) return [{ name: d.name, tree: d.tree, chance: 1 }];
    const extra = d.extra.filter((x) => x.good === id);
    return extra.length ? [{ name: d.name, tree: d.tree, chance: Math.max(...extra.map((x) => x.chance)) }] : [];
  }).sort((a, b) => b.chance - a.chance || a.name.localeCompare(b.name));

  const index = [['good', data.goods], ['building', data.buildings], ['species', data.species]]
    .flatMap(([kind, list]) => list.map((x) => ({ kind, id: x.id, name: x.name, key: fold(x.name) })));
  const search = (query) => {
    const q = fold(query);
    if (!q) return [];
    const rank = (x) => (x.key.startsWith(q) ? 0 : x.key.includes(` ${q}`) ? 1 : x.key.includes(q) ? 2 : 3);
    return index.filter((x) => rank(x) < 3).sort((a, b) => rank(a) - rank(b));
  };

  return {
    data, goods, buildings, species, needs, recipe, isRaw, steps, crafting, upstream, downstream, wantedBy, foundIn, search,
    sources: (id) => sources.get(id) ?? [],
    uses: (id) => uses.get(id) ?? [],
  };
}

const fold = (s) => s.toLowerCase().replace(/['’]/g, '').trim();

// Buildings list the same slots, but nothing guarantees the same order. Match them by content.
function alignSlots(pattern, slots) {
  return pattern.map((goods) => {
    const slot = slots.find((s) => s.length === goods.length && s.every((x) => goods.includes(x.good)));
    if (!slot) throw new Error(`Recipe slots differ between buildings: ${goods.join(', ')}`);
    return Object.fromEntries(slot.map((x) => [x.good, x.amount]));
  });
}
