// Theme switcher: 4 light themes, dark and OLED black; the choice persists in
// localStorage. A 'themechange' event on document lets charts repaint.

export const THEMES = Object.freeze([
  { id: 'light', label: 'Mavi' },
  { id: 'navy', label: 'Lacivert' },
  { id: 'graphite', label: 'Grafit' },
  { id: 'petrol', label: 'Petrol' },
  { id: 'dark', label: 'Koyu' },
  { id: 'oled', label: 'OLED siyahı' },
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
  const changed = document.documentElement.dataset.theme !== theme.id;
  document.documentElement.dataset.theme = theme.id;
  if (changed) document.dispatchEvent(new CustomEvent('themechange', { detail: { theme: theme.id } }));
  return theme.id;
}

export const currentTheme = () => document.documentElement.dataset.theme || 'light';

// Changes the theme from code (e.g. a loaded dashboard configuration) and
// keeps the header select in step.
export function setTheme(id) {
  const applied = applyTheme(id);
  save(applied);
  const select = document.getElementById('theme-select');
  if (select && select.value !== applied) select.value = applied;
  return applied;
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
