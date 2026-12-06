// Dashboard edit operations (step 8): add, duplicate, remove, move and update
// widgets, and the derived column definitions. Every function returns a new
// dashboard object (the old one is not changed) with `customized: true`, so
// switching templates warns before the edits are lost.
// Pure module: no DOM, no store.

const touch = (d, patch) => ({ ...d, ...patch, customized: true });

export function uniqueWidgetId(dashboard, base = 'w') {
  const ids = new Set((dashboard?.widgets ?? []).map((w) => w.id));
  const stem = String(base).replace(/-\d+$/, '') || 'w';
  let n = 1;
  while (ids.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

export function addWidget(d, widget, { index = null } = {}) {
  const w = { ...widget, id: widget.id && !d.widgets.some((x) => x.id === widget.id) ? widget.id : uniqueWidgetId(d, widget.type) };
  const widgets = [...d.widgets];
  widgets.splice(index === null ? widgets.length : Math.max(0, Math.min(index, widgets.length)), 0, w);
  return touch(d, { widgets });
}

export function duplicateWidget(d, id) {
  const i = d.widgets.findIndex((w) => w.id === id);
  if (i < 0) return d;
  const src = d.widgets[i];
  const copy = structuredClone(src);
  copy.id = uniqueWidgetId(d, src.type);
  copy.title = `${src.title ?? ''} (kopya)`.trim();
  return addWidget(d, copy, { index: i + 1 });
}

// A cross filter set by the removed widget is dropped with it.
export function removeWidget(d, id) {
  if (!d.widgets.some((w) => w.id === id)) return d;
  const filters = d.filters?.cross?.source === id ? { ...d.filters, cross: null } : d.filters;
  return touch(d, { widgets: d.widgets.filter((w) => w.id !== id), filters });
}

export function moveWidget(d, id, toIndex) {
  const from = d.widgets.findIndex((w) => w.id === id);
  if (from < 0) return d;
  const to = Math.max(0, Math.min(toIndex, d.widgets.length - 1));
  if (to === from) return d;
  const widgets = [...d.widgets];
  const [w] = widgets.splice(from, 1);
  widgets.splice(to, 0, w);
  return touch(d, { widgets });
}

// New order from a list of ids (drag and drop); unknown ids are ignored and
// widgets missing from the list keep their relative order at the end.
export function reorderWidgets(d, ids) {
  const byId = new Map(d.widgets.map((w) => [w.id, w]));
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  const rest = d.widgets.filter((w) => !ids.includes(w.id));
  const widgets = [...ordered, ...rest];
  if (widgets.every((w, i) => w === d.widgets[i])) return d;
  return touch(d, { widgets });
}

export function updateWidget(d, id, widget) {
  const i = d.widgets.findIndex((w) => w.id === id);
  if (i < 0) return d;
  const widgets = [...d.widgets];
  widgets[i] = { ...widget, id };
  // The cross filter belongs to the old field of this widget.
  const cross = d.filters?.cross;
  const filters = cross?.source === id && widget.fields?.x !== cross.column ? { ...d.filters, cross: null } : d.filters;
  return touch(d, { widgets, filters });
}

export function setDerived(d, derived) {
  return touch(d, { derived });
}

// Removes a column from the dashboard: widgets that use it, its filters.
export function dropColumn(d, name) {
  const uses = (w) => Object.values(w.fields ?? {}).flat().includes(name);
  const widgets = d.widgets.filter((w) => !uses(w));
  const f = d.filters ?? {};
  const removedIds = new Set(d.widgets.filter(uses).map((w) => w.id));
  const filters = {
    ...f,
    dims: (f.dims ?? []).filter((x) => x.column !== name),
    cross: f.cross && (f.cross.column === name || removedIds.has(f.cross.source)) ? null : f.cross ?? null,
  };
  return touch(d, { widgets, filters });
}

// The part of a dashboard that undo / redo restores: widgets and derived
// columns. Filters, palette and theme are left as they are now.
export const historyState = (d) => ({ widgets: d.widgets, derived: d.derived ?? [], customized: Boolean(d.customized) });

export function restoreState(d, state) {
  const ids = new Set(state.widgets.map((w) => w.id));
  const cross = d.filters?.cross && !ids.has(d.filters.cross.source) ? null : d.filters?.cross ?? null;
  return { ...d, widgets: state.widgets, derived: state.derived, customized: state.customized, filters: { ...d.filters, cross } };
}
