// Remembers on this device what was expanded or collapsed, for each page on its own.

const KEY = 'production-chains/expanded';
const isRecord = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

/** `storage` returns the browser's storage. It may throw or be full: then things are remembered until the page closes. */
export function createMemory(storage) {
  let all = {};
  try {
    const saved = JSON.parse(storage().getItem(KEY));
    if (isRecord(saved)) all = saved;
  } catch { /* nothing usable was saved */ }

  const page = (focus) => `${focus.kind}/${focus.id}`;
  return {
    load(focus) {
      const saved = focus && all[page(focus)];
      return new Map(isRecord(saved) ? Object.entries(saved).filter(([, open]) => typeof open === 'boolean') : []);
    },
    save(focus, toggled) {
      all[page(focus)] = Object.fromEntries(toggled);
      try { storage().setItem(KEY, JSON.stringify(all)); } catch { /* blocked or full */ }
    },
  };
}
