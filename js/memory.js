// Remembers on this device what was expanded or collapsed and where the view was, for each page on its own.

const isRecord = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/** One record for each page. */
function createPages(storage, KEY) {
  let unsaved = {}; // pages that could not be stored
  const stored = () => {
    try {
      const all = JSON.parse(storage().getItem(KEY));
      return isRecord(all) ? all : {};
    } catch { return {}; } // blocked, or nothing usable
  };

  const page = (focus) => `${focus.kind}/${focus.id}`;
  return {
    get(focus) {
      const saved = focus && (unsaved[page(focus)] ?? stored()[page(focus)]);
      return isRecord(saved) ? saved : null;
    },
    set(focus, record) {
      unsaved[page(focus)] = record;
      try {
        storage().setItem(KEY, JSON.stringify({ ...stored(), ...unsaved })); // another tab may have changed other pages
        unsaved = {};
      } catch { /* blocked or full */ }
    },
  };
}

/** `storage` returns the browser's storage. It may throw or be full: then things are remembered until the page closes. */
export function createMemory(storage) {
  const expanded = createPages(storage, 'production-chains/expanded');
  const views = createPages(storage, 'production-chains/views');
  return {
    load: (focus) => new Map(Object.entries(expanded.get(focus) ?? {}).filter(([, open]) => typeof open === 'boolean')),
    save: (focus, toggled) => expanded.set(focus, Object.fromEntries(toggled)),
    /** `lines`: whether the nodes of the page are collapsed; `at`: its view, or null if it was left as it opens. Null for a page not seen yet. */
    view(focus) {
      const { lines, at } = views.get(focus) ?? {};
      if (typeof lines !== 'boolean') return null;
      return { lines, at: isRecord(at) && ['x', 'y', 'k'].every((n) => Number.isFinite(at[n])) && at.k > 0 ? { x: at.x, y: at.y, k: at.k } : null };
    },
    saveView: (focus, { lines, at }) => views.set(focus, { lines, at }),
  };
}
