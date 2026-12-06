// Wizard router: which step is active and which steps may be entered.
// Pure module: keeps its state in the store's `ui` field. app.js binds it to
// the URL hash; this file never touches window or the DOM.

export const STEPS = Object.freeze([
  { id: 'upload', slug: 'yukle', label: 'Yükle' },
  { id: 'analyze', slug: 'analiz', label: 'Analiz' },
  { id: 'clean', slug: 'temizlik', label: 'Temizlik' },
  { id: 'template', slug: 'sablon', label: 'Şablon' },
  { id: 'dashboard', slug: 'dashboard', label: 'Dashboard' },
]);

// A step can be entered when every step before it is complete.
export function canEnter(index, completed) {
  if (!Number.isInteger(index) || index < 0 || index >= STEPS.length) return false;
  for (let i = 0; i < index; i++) if (!completed[i]) return false;
  return true;
}

export function maxReachable(completed) {
  let i = 0;
  while (i < STEPS.length - 1 && completed[i]) i++;
  return i;
}

export function indexFromSlug(slug) {
  return STEPS.findIndex((s) => s.slug === slug);
}

export function createRouter(store) {
  const ui = () => store.get('ui');
  const completed = () => ui().completed;

  function go(index) {
    if (!canEnter(index, completed())) return false;
    if (ui().step !== index) store.patch('ui', { step: index });
    return true;
  }

  return {
    steps: STEPS,
    current: () => ui().step,
    isComplete: (index) => Boolean(completed()[index]),
    canEnter: (index) => canEnter(index, completed()),
    maxReachable: () => maxReachable(completed()),
    go,
    next: () => go(ui().step + 1),
    prev: () => go(ui().step - 1),

    // Marking a step incomplete also resets every later step: their input
    // is no longer valid. The active step falls back if it became unreachable.
    setComplete(index, done) {
      const list = [...completed()];
      list[index] = Boolean(done);
      if (!done) for (let i = index + 1; i < list.length; i++) list[i] = false;
      const step = Math.min(ui().step, maxReachable(list));
      store.patch('ui', { completed: list, step });
    },
  };
}
