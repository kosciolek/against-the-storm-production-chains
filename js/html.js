// Small HTML builders shared by the graph, the codex and the details panel.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const FOLDER = { good: 'goods', building: 'buildings', species: 'species', need: 'needs' };
export const src = (kind, id) => `assets/${FOLDER[kind]}/${id}.webp`;
export const link = (kind, id) => `#/${kind}/${id}`;

export const icon = (kind, id, amount) => `<span class="icon${kind === 'species' ? ' round' : ''}"><img src="${src(kind, id)}" alt="" loading="lazy" draggable="false">${amount == null ? '' : `<b>${amount}</b>`}</span>`;
export const stars = (n) => `<img class="stars" src="assets/ui/star-${n}.webp" alt="${n === 1 ? '1 star' : `${n} stars`}" draggable="false">`;
export const clock = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
export const perMinute = (amount, seconds) => String(Math.round((amount / seconds) * 600) / 10);
export const percent = (chance) => `${Math.round(chance * 100)}%`;

export const CATEGORY = {
  food: 'Food', consumable: 'Consumable Items', building: 'Building Materials',
  crafting: 'Crafting Resources', fuel: 'Fuel & Exploration', trade: 'Trade Goods',
};
const SOURCE = { camp: 'Gathered', farm: 'Farmed', mine: 'Mined', water: 'Rainwater' };
export const KIND = { workshop: 'Production building', camp: 'Gathering camp', farm: 'Farm', mine: 'Mine', water: 'Rainwater building', service: 'Service building' };

export function originLabel(model, id) {
  const kinds = new Set(model.sources(id).map((s) => SOURCE[s.building.kind]));
  if (kinds.size) return [...kinds].join(' · ');
  return model.recipe(id) ? makersLabel(model, id) : 'Found in glades';
}
export function makersLabel(model, id) {
  const { makers } = model.recipe(id);
  return makers.length === 1 ? makers[0].building.name : `${makers.length} buildings`;
}
export const stepsLabel = ({ least, most }) => (least === most ? String(least) : `${least} to ${most}`);
