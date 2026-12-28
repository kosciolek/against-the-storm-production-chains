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
  const best = (a, b) => (b.recipe.stars ?? 0) - (a.recipe.stars ?? 0) || a.building.name.localeCompare(b.building.name);
  for (const r of recipes.values()) r.makers.sort(best);
  for (const list of sources.values()) list.sort(best);

  const uses = new Map();
  for (const r of recipes.values()) for (const slot of r.slots) for (const good of slot) push(uses, good, { good: r.good, options: slot.length });

  const recipe = (id) => recipes.get(id) ?? null;
  const isRaw = (id) => sources.has(id) || !recipes.has(id);

  const wantedBy = (id) => data.needs.filter((n) => n.good === id).map((need) => ({
    need,
    species: data.species.filter((s) => s.needs.includes(need.id)),
    buildings: services.get(need.id) ?? [],
  }));

  /** How a building gathers a good. On farms, a harvest is all the work on one field. */
  const harvester = (id, good) => {
    const building = buildings.get(id);
    const recipe = building.recipes.find((r) => r.good === good && !r.slots);
    return { building, recipe, time: recipe.time ?? recipe.plant + recipe.harvest };
  };

  /**
   * Places that give a good when harvested: always (`main`) or by chance. The chance belongs to the place, not to the building.
   * Small and large versions are one entry; `least` and `most` are the chances of getting at least one. `rate` is what a
   * worker gets each second on average, and puts the best places first.
   */
  const foundIn = (id) => {
    const places = new Map();
    for (const d of data.deposits) {
      const main = d.good === id;
      const drops = d.extra.filter((x) => x.good === id);
      if (!main && !drops.length) continue;
      let [, name, size = null] = d.name.match(/^(.*?)(?: \((Small|Large)\))?$/);
      if (d.only) name += ` (${d.only})`; // there only with this map modifier
      const chance = main ? 1 : Math.round((1 - drops.reduce((none, x) => none * (1 - x.chance), 1)) * 1000) / 1000;
      const key = fold(name).replace(/[^a-z0-9]+/g, '-');
      const place = places.get(key) ?? { id: key, name, good: d.good, main, least: 1, most: 0, rate: 0, versions: [] };
      place.least = Math.min(place.least, chance);
      place.most = Math.max(place.most, chance);
      place.versions.push({ size, amount: d.amount, by: d.by, drops: d.extra });
      places.set(key, place);
    }
    for (const place of places.values()) {
      const sizes = new Set(place.versions.map((v) => v.size));
      const rates = place.versions.map(({ amount, by, drops }) => {
        const gain = drops.reduce((sum, x) => sum + (x.good === id ? x.amount * x.chance : 0), place.main ? amount : 0);
        return gain / Math.min(...by.map((b) => harvester(b, place.good).time));
      });
      place.rate = rates.reduce((sum, x) => sum + x, 0) / rates.length;
      if (sizes.size === 1 && !sizes.has(null) && !place.name.endsWith(')')) place.name += ` (${[...sizes][0]})`;
      place.versions.sort((a, b) => (b.size ?? '').localeCompare(a.size ?? '')); // small, then large
    }
    return [...places.values()].sort((a, b) => b.main - a.main || b.rate - a.rate || a.name.localeCompare(b.name));
  };

  /**
   * All ways to gather a good, the most useful first: sure ones before those by chance, then by how much a worker gets each second.
   * Places that the same buildings harvest equally fast are one entry. Farms and rain collectors need no place.
   * `amount` is the least and the most that a harvest gives, or null if that is up to chance.
   */
  const harvests = (id) => {
    const ways = new Map();
    for (const place of foundIn(id)) {
      const makers = [...new Set(place.versions.flatMap((v) => v.by))].map((b) => harvester(b, place.good)).sort((a, b) => a.time - b.time || best(a, b));
      const key = [place.main, ...makers.map((m) => `${m.building.id} ${m.time}`)].join();
      const way = ways.get(key) ?? { places: [], makers, amount: null, rate: place.rate };
      way.places.push(place);
      if (place.main) {
        const amounts = way.places.flatMap((p) => p.versions.map((v) => v.amount));
        way.amount = [Math.min(...amounts), Math.max(...amounts)];
      }
      ways.set(key, way);
    }
    const placed = [...ways.values()].filter((w) => w.amount).flatMap((w) => w.makers.map((m) => m.building));
    for (const { building, recipe } of sources.get(id) ?? []) {
      if (placed.includes(building)) continue;
      const maker = harvester(building.id, id);
      ways.set(building.id, { places: [], makers: [maker], amount: [recipe.amount, recipe.amount], rate: recipe.amount / maker.time });
    }
    return [...ways.values()].sort((a, b) => Boolean(b.amount) - Boolean(a.amount) || b.rate - a.rate || best(a.makers[0], b.makers[0]));
  };

  const index = [['good', data.goods], ['building', data.buildings], ['species', data.species]]
    .flatMap(([kind, list]) => list.map((x) => ({ kind, id: x.id, name: x.name, key: fold(x.name) })));
  const search = (query) => {
    const q = fold(query);
    if (!q) return [];
    const rank = (x) => (x.key.startsWith(q) ? 0 : x.key.includes(` ${q}`) ? 1 : x.key.includes(q) ? 2 : 3);
    return index.filter((x) => rank(x) < 3).sort((a, b) => rank(a) - rank(b));
  };

  return {
    data, goods, buildings, species, needs, recipe, isRaw, wantedBy, foundIn, harvests, search,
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
