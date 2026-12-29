// Remembers on this device what was expanded and where the view was, for each page on its own.

const KEY = 'production-chains/pages';
const isRecord = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/** `storage` returns the browser's storage. It may throw or be full: then things are remembered until the page closes. */
export function createMemory(storage) {
  let unsaved = {}; // pages that could not be stored
  const stored = () => {
    try {
      const all = JSON.parse(storage().getItem(KEY));
      return isRecord(all) ? all : {};
    } catch { return {}; } // blocked, or nothing usable
  };

  const page = (focus) => `${focus.kind}/${focus.id}`;
  return {
    /** `open`: the keys of the expanded nodes; `at`: the view, or null if it was left as the page opens. */
    load(focus) {
      const { open, at } = Object(unsaved[page(focus)] ?? stored()[page(focus)]);
      return {
        open: new Set(Array.isArray(open) ? open.filter((key) => typeof key === 'string') : []),
        at: isRecord(at) && ['x', 'y', 'k'].every((n) => Number.isFinite(at[n])) && at.k > 0 ? { x: at.x, y: at.y, k: at.k } : null,
      };
    },
    save(focus, { open, at }) {
      unsaved[page(focus)] = { open: [...open], at };
      try {
        storage().setItem(KEY, JSON.stringify({ ...stored(), ...unsaved })); // another tab may have changed other pages
        unsaved = {};
      } catch { /* blocked or full */ }
    },
  };
}
