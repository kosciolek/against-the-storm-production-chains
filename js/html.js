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

export const CATEGORY = {
  food: 'Food', consumable: 'Consumable Items', building: 'Building Materials',
  crafting: 'Crafting Resources', fuel: 'Fuel & Exploration', trade: 'Trade Goods',
};
export const KIND = { workshop: 'Production building', camp: 'Gathering camp', farm: 'Farm', mine: 'Mine', water: 'Rainwater building', service: 'Service building' };

export function makersLabel(model, id) {
  const { makers } = model.recipe(id);
  return makers.length === 1 ? makers[0].building.name : `${makers.length} buildings`;
}
