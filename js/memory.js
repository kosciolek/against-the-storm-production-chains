// Remembers on this device what was expanded or collapsed, for each page on its own.

const KEY = 'production-chains/expanded';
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
    load(focus) {
      const saved = focus && (unsaved[page(focus)] ?? stored()[page(focus)]);
      return new Map(isRecord(saved) ? Object.entries(saved).filter(([, open]) => typeof open === 'boolean') : []);
    },
    save(focus, toggled) {
      unsaved[page(focus)] = Object.fromEntries(toggled);
      try {
        storage().setItem(KEY, JSON.stringify({ ...stored(), ...unsaved })); // another tab may have changed other pages
        unsaved = {};
      } catch { /* blocked or full */ }
    },
  };
}
