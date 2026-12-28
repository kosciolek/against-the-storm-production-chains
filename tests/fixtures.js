import { readFileSync } from 'node:fs';
import { buildModel } from '../js/model.js';

export const root = new URL('../', import.meta.url);
export const data = JSON.parse(readFileSync(new URL('data/game.json', root), 'utf8'));
export const model = buildModel(data);
