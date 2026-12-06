// Saved dashboards in the browser (localStorage): configurations only, never
// data. Every access is guarded: Safari's private mode, a full quota or a
// blocked storage must not break the app. Without storage the list lives in
// memory for this tab and says so (persistent: false).
// Pure module: the storage object is passed in (localStorage in the browser,
// a fake in Node tests).
import { parseConfig } from './config.js?v=11.0';

export const STORAGE_KEY = 'dashboard-studyo.dashboards';
export const STORE_SCHEMA = 1;
export const MAX_SAVED = 50;

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

// The browser's localStorage when it works (read and write), else null.
export function probeStorage(get = () => globalThis.localStorage) {
  try {
    const s = get();
    if (!s) return null;
    const k = '__dashboard-studyo-probe__';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

export function newId(now = Date.now(), rand = Math.random) {
  return `d${now.toString(36)}${Math.floor(rand() * 36 ** 4).toString(36).padStart(4, '0')}`;
}

// storage: an object with getItem / setItem / removeItem, or null (memory only).
export function createSavedStore(storage = probeStorage()) {
  const persistent = Boolean(storage);
  const backend = storage ?? memoryStorage();
  let lastError = null;

  function readAll() {
    try {
      const text = backend.getItem(STORAGE_KEY);
      if (!text) return [];
      const data = JSON.parse(text);
      if (!data || data.schema !== STORE_SCHEMA || !Array.isArray(data.items)) return [];
      // Entries that no longer parse are left out instead of breaking the list.
      return data.items.flatMap((it) => {
        try {
          return [{ id: String(it.id), name: String(it.name ?? ''), updatedAt: it.updatedAt ?? null, config: parseConfig(it.config) }];
        } catch {
          return [];
        }
      });
    } catch {
      return [];
    }
  }

  function writeAll(items) {
    try {
      backend.setItem(STORAGE_KEY, JSON.stringify({ schema: STORE_SCHEMA, items }));
      lastError = null;
      return true;
    } catch (err) {
      lastError = /quota/i.test(`${err?.name} ${err?.message}`)
        ? 'Tarayıcının kayıt alanı dolu. Eski dashboard’ları silip tekrar dene.'
        : 'Tarayıcı kaydetmeye izin vermedi (ör. gizli mod). JSON olarak indirip saklayabilirsin.';
      return false;
    }
  }

  return {
    persistent,
    get lastError() {
      return lastError;
    },
    // Newest first.
    list() {
      return readAll().sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
    },
    get(id) {
      return readAll().find((x) => x.id === id) ?? null;
    },
    // Adds or replaces the entry with config.id. Returns the entry or null.
    put(config, { now = new Date() } = {}) {
      if (!config?.id) throw new Error('put: config.id is required');
      const items = readAll();
      const entry = { id: config.id, name: config.name || 'Adsız dashboard', updatedAt: (now instanceof Date ? now : new Date(now)).toISOString(), config };
      const i = items.findIndex((x) => x.id === entry.id);
      if (i >= 0) items[i] = entry;
      else items.push(entry);
      // Oldest entries go first when the list is full.
      items.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
      return writeAll(items.slice(0, MAX_SAVED)) ? entry : null;
    },
    rename(id, name) {
      const items = readAll();
      const it = items.find((x) => x.id === id);
      const clean = String(name ?? '').trim().slice(0, 80);
      if (!it || !clean) return false;
      it.name = clean;
      it.config = { ...it.config, name: clean };
      return writeAll(items);
    },
    remove(id) {
      const items = readAll();
      const next = items.filter((x) => x.id !== id);
      if (next.length === items.length) return false;
      return writeAll(next);
    },
  };
}
