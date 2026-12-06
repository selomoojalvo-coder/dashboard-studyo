// Undo / redo for dashboard edits (step 8). Keeps the last `limit` states.
// Pure module: no DOM, no store. The caller decides what a state holds (here:
// the widgets and derived columns; filters are not part of the history).

export function createHistory({ limit = 20 } = {}) {
  let past = []; // [{ state, label }]
  let future = [];
  return {
    // Records the state BEFORE an edit, with a label ("Widget silindi").
    record(state, label = '') {
      past.push({ state, label });
      if (past.length > limit) past = past.slice(past.length - limit);
      future = [];
    },
    // current: the state now. Returns the state to restore (or null).
    undo(current) {
      const last = past.pop();
      if (!last) return null;
      future.push({ state: current, label: last.label });
      return last;
    },
    redo(current) {
      const next = future.pop();
      if (!next) return null;
      past.push({ state: current, label: next.label });
      return next;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undoLabel: () => past.at(-1)?.label ?? '',
    redoLabel: () => future.at(-1)?.label ?? '',
    size: () => past.length,
    clear() {
      past = [];
      future = [];
    },
  };
}
