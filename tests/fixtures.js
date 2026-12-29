import { readFileSync } from 'node:fs';
import { buildModel } from '../js/model.js';

export const root = new URL('../', import.meta.url);
export const data = JSON.parse(readFileSync(new URL('data/game.json', root), 'utf8'));
export const model = buildModel(data);

/** What to open next, in the form of `open`: all that is still closed on the level nearest to the centre where anything is. */
export function nextLevel({ center }) {
  const behindAll = (stacks, side) => stacks.flatMap((s) => s.slots).flat().map((row) => [row[side], side]);
  const own = ({ up, down }) => [...(up?.[0].main ? behindAll(up, 'up') : [[up, 'up']]), [down, 'down']];
  let level = center.rows.flatMap(own).filter(([stacks]) => stacks);
  while (level.length) {
    const closed = level.flatMap(([[{ key, header }]]) => {
      const node = key.split('|')[0];
      return [...(header.behind === false ? [node] : []), ...(header.card === false ? [`${node}|card`] : [])];
    });
    if (closed.length) return closed;
    level = level.flatMap(([stacks, side]) => behindAll(stacks, side));
  }
  return [];
}
