// Theme switcher: 4 light themes + 1 dark theme; the choice persists in localStorage.

export const THEMES = Object.freeze([
  { id: 'light', label: 'Mavi' },
  { id: 'navy', label: 'Lacivert' },
  { id: 'graphite', label: 'Grafit' },
  { id: 'petrol', label: 'Petrol' },
  { id: 'dark', label: 'Koyu' },
]);

const KEY = 'dashboard-studyo.theme';

function readSaved() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // storage can be blocked (e.g. some private modes)
  }
}

function save(id) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* ignore */
  }
}

export function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  document.documentElement.dataset.theme = theme.id;
  return theme.id;
}

export function initTheme(select) {
  const saved = readSaved();
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const initial = applyTheme(saved ?? (prefersDark ? 'dark' : 'light'));

  select.replaceChildren(
    ...THEMES.map((t) => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.label;
      return opt;
    }),
  );
  select.value = initial;
  select.addEventListener('change', () => save(applyTheme(select.value)));
}
