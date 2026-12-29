// Small HTML builders shared by the graph, the codex and the details panel.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const FOLDER = { good: 'goods', building: 'buildings', species: 'species', need: 'needs' };
export const src = (kind, id) => `assets/${FOLDER[kind]}/${id}.webp`;
export const link = (kind, id) => `#/${kind}/${id}`;

export const icon = (kind, id, amount) => `<span class="icon${kind === 'species' ? ' round' : ''}"><img src="${src(kind, id)}" alt="" loading="lazy" draggable="false">${amount == null ? '' : `<b>${amount}</b>`}</span>`;
/** The grade of a recipe. Geyser Pumps have none. */
export const stars = (n) => (n == null ? '' : `<img class="stars" src="assets/ui/star-${n}.webp" alt="${n === 1 ? '1 star' : `${n} stars`}" draggable="false">`);
export const range = (least, most = least) => (least === most ? String(least) : `${least}–${most}`);
export const clock = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
export const perMinute = (amount, seconds) => String(Math.round((amount / seconds) * 600) / 10);
export const percent = (chance) => `${Math.round(chance * 100)}%`;
export const chances = ({ least, most }) => (least === most ? percent(most) : `${Math.round(least * 100)}–${percent(most)}`);

/** Things below each other, each as [kind, { id, name }, amount, note], where the last two may be missing. */
export const listed = (items) => `<div class="alts">${items.map(([kind, { id, name }, amount, note = '']) => `<span class="alt">${amount ? `<b>${amount}</b>` : ''}<img src="${src(kind, id)}" alt="">${esc(name)}${note}</span>`).join('')}</div>`;
/** The ingredients of a recipe, with a + between those that are needed together. `amount` and `note` get the slot and the good. */
export const ingredients = (model, slots, amount, note = () => '') => slots.map((goods, i) => listed(goods.map((good) => ['good', model.goods.get(good), amount(i, good), note(i, good)]))).join('<div class="and">+</div>');
/** How much more or less the building `own` needs, or with `more` makes, than those with other stars, like +1 vs two stars. Buildings with the same stars are alike. */
export function versus(makers, own, amount, more = false) {
  const grades = new Map(makers.map((m) => [m.stars, amount(own) - amount(m)]));
  return [...grades].filter(([, by]) => by).sort(([a], [b]) => b - a)
    .map(([grade, by]) => `<span class="versus ${(by > 0) === more ? 'better' : 'worse'}">${by > 0 ? '+' : '−'}${Math.abs(by)} vs ${stars(grade)}</span>`).join('');
}

export const CATEGORY = {
  food: 'Food', consumable: 'Consumable Items', building: 'Building Materials',
  crafting: 'Crafting Resources', fuel: 'Fuel & Exploration', trade: 'Trade Goods',
};
export const KIND = { workshop: 'Production building', camp: 'Gathering camp', farm: 'Farm', mine: 'Mine', water: 'Rainwater building', service: 'Service building' };

export function makersLabel(model, id) {
  const { makers } = model.recipe(id);
  return makers.length === 1 ? makers[0].building.name : `${makers.length} buildings`;
}
