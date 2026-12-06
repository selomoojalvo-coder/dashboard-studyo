// Saved dashboards (step 10): the browser list (io/saved.js on localStorage)
// and the automatic save of the open dashboard. The configuration (template,
// widgets, calculated columns, cleaning rules, type choices, palette, theme,
// filters) is saved ~0,8 s after a change and when the page is hidden;
// never any data row.
import { createSavedStore, newId } from '../io/saved.js?v=10.0';
import { buildConfig } from '../io/config.js?v=10.0';
import { dataKeyOf } from '../templates/mapper.js?v=10.0';
import { templateById } from '../templates/definitions.js?v=10.0';

const DELAY = 800;
export const saved = createSavedStore();

// Name shown for a dashboard: the user's name, else the template's.
export function dashboardName(d) {
  return (d?.name && String(d.name).trim()) || templateById(d?.template)?.name || 'Dashboard';
}

// The open dashboard can be saved when it belongs to the current clean data.
export function isLive(store) {
  const d = store.get('dashboard');
  const clean = store.get('clean');
  return Boolean(d?.template && clean && d.dataKey === dataKeyOf(clean));
}

export function currentConfig(store) {
  const d = store.get('dashboard');
  return buildConfig({
    dashboard: d,
    profile: store.get('profile'),
    cleanPlan: store.get('cleanPlan'),
    columns: store.get('raw')?.columns ?? null,
    name: dashboardName(d),
    id: d.id ?? null,
  });
}

const listeners = new Set();
let status = { state: 'idle', at: null, error: null };
const emit = (next) => {
  status = { ...status, ...next };
  for (const fn of listeners) fn(status);
};
export const autosaveStatus = () => status;
export function onAutosave(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let storeRef = null;
let timer = null;
let lastText = null;

// Saves now (if something changed). Returns the saved entry or null.
export function saveNow() {
  clearTimeout(timer);
  timer = null;
  const store = storeRef;
  if (!store || !isLive(store)) return null;
  let d = store.get('dashboard');
  if (!d.id) {
    d = { ...d, id: newId() };
    store.set('dashboard', d);
  }
  const config = currentConfig(store);
  const text = JSON.stringify({ ...config, savedAt: null });
  if (text === lastText && saved.get(config.id)) return null;
  const entry = saved.put(config);
  if (entry) {
    lastText = text;
    emit({ state: 'saved', at: new Date(), error: null });
  } else emit({ state: 'error', error: saved.lastError });
  return entry;
}

export function initAutosave(store) {
  storeRef = store;
  const schedule = () => {
    if (!isLive(store)) return;
    clearTimeout(timer);
    emit({ state: 'pending' });
    timer = setTimeout(saveNow, DELAY);
  };
  for (const field of ['dashboard', 'profile', 'cleanPlan']) store.subscribe(field, schedule);
  // iPad Safari may close a background tab without warning.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer) saveNow();
  });
  window.addEventListener('pagehide', () => timer && saveNow());
}
