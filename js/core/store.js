// Single application store with separate fields and publish/subscribe.
// Pure module: no DOM, no window. Runs in the browser and in Node tests.
//
// Fields never overwrite each other:
//   raw       raw data, deep-frozen once set (read-only)
//   profile   column profile (type, role, stats, user overrides)
//   cleanPlan cleaning suggestions and user approvals
//   clean     clean data produced from raw + cleanPlan
//   derived   derived column definitions
//   dashboard dashboard configuration (JSON)
//   ui        transient UI state (active step, open panels); never saved

export const FIELDS = Object.freeze(['raw', 'profile', 'cleanPlan', 'clean', 'derived', 'dashboard', 'ui']);

const WILDCARD = '*';

export function initialState() {
  return {
    raw: null,
    profile: null,
    cleanPlan: null,
    clean: null,
    derived: [],
    dashboard: null,
    ui: { step: 0, completed: [false, false, false, false, false] },
  };
}

export function deepFreeze(value) {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  // Typed arrays cannot be frozen while they have elements; leave them as they are.
  if (ArrayBuffer.isView(value)) return value;
  Object.freeze(value);
  for (const key of Reflect.ownKeys(value)) deepFreeze(value[key]);
  return value;
}

function assertField(field) {
  if (!FIELDS.includes(field)) {
    throw new Error(`Unknown store field: ${String(field)}`);
  }
}

export function createStore(overrides = {}) {
  const state = initialState();
  for (const [field, value] of Object.entries(overrides)) {
    assertField(field);
    state[field] = field === 'raw' ? deepFreeze(value) : value;
  }

  const listeners = new Map(); // field | '*' -> Set<fn>

  function notify(field, value, previous) {
    const targets = [...(listeners.get(field) ?? []), ...(listeners.get(WILDCARD) ?? [])];
    for (const fn of targets) {
      try {
        fn(value, { field, previous });
      } catch (err) {
        // One faulty subscriber must not stop the others.
        console.error(`[store] subscriber failed for "${field}":`, err);
      }
    }
  }

  return {
    get(field) {
      assertField(field);
      return state[field];
    },

    set(field, value) {
      assertField(field);
      const previous = state[field];
      if (Object.is(previous, value)) return value;
      state[field] = field === 'raw' ? deepFreeze(value) : value;
      notify(field, state[field], previous);
      return state[field];
    },

    // Shallow-merge helper for object fields such as ui.
    patch(field, partial) {
      assertField(field);
      const current = state[field];
      if (current !== null && typeof current !== 'object') {
        throw new Error(`Cannot patch non-object field: ${field}`);
      }
      return this.set(field, { ...(current ?? {}), ...partial });
    },

    subscribe(field, fn) {
      if (field !== WILDCARD) assertField(field);
      if (typeof fn !== 'function') throw new TypeError('Subscriber must be a function');
      if (!listeners.has(field)) listeners.set(field, new Set());
      listeners.get(field).add(fn);
      return () => listeners.get(field)?.delete(fn);
    },

    reset() {
      const fresh = initialState();
      for (const field of FIELDS) this.set(field, fresh[field]);
    },
  };
}
