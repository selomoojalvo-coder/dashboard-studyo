// Chart registry: chart types, the ECharts loader, shared options and the
// theme/palette bridge. Owns the ECharts import (CLAUDE.md §3).
//
// A chart type module exports:
//   kind: 'echarts' | 'html'
//   prepare(table, widget) -> model     (pure: aggregation, labels, formats)
//   option(model, ctx, widget)          (echarts) ECharts option
//   render(host, model, ctx, widget)    (html) draws into host
//   summary(model, widget) -> string    text summary for screen readers
//   data(model, widget) -> { header, rows }   for CSV and "Tablo olarak göster"
// model.empty === true shows the empty state instead of the chart.

import { LIBS } from '../core/cdn.js?v=7.1';
import { resolvePalette } from './palettes.js?v=7.1';
import { themeColors } from './common.js?v=7.1';

import * as bar from './bar.js?v=7.1';
import * as line from './line.js?v=7.1';
import * as combo from './combo.js?v=7.1';
import * as pie from './pie.js?v=7.1';
import * as funnel from './funnel.js?v=7.1';
import * as gauge from './gauge.js?v=7.1';
import * as treemap from './treemap.js?v=7.1';
import * as heatmap from './heatmap.js?v=7.1';
import * as scatter from './scatter.js?v=7.1';
import * as waterfall from './waterfall.js?v=7.1';
import * as kpi from './kpi.js?v=7.1';
import * as table from './table.js?v=7.1';
import * as insights from './insights.js?v=7.1';

let echartsPromise = null;
export function loadECharts() {
  echartsPromise ??= import(LIBS.echarts.url);
  return echartsPromise;
}

// Widget types. `options` lists the per-type switches a widget can carry in
// widget.options (the settings panel in step 8 builds on this list).
export const CHART_TYPES = Object.freeze([
  { id: 'bar', label: 'Sütun / bar', module: bar, options: ['horizontal', 'stack'] },
  { id: 'line', label: 'Çizgi', module: line, options: ['movingAverage', 'smooth'] },
  { id: 'area', label: 'Alan', module: line, options: ['movingAverage', 'smooth', 'stack'] },
  { id: 'combo', label: 'Combo (bar + çizgi)', module: combo, options: [] },
  { id: 'pie', label: 'Pasta', module: pie, options: [] },
  { id: 'donut', label: 'Halka', module: pie, options: [] },
  { id: 'funnel', label: 'Huni', module: funnel, options: ['order'] },
  { id: 'gauge', label: 'Gösterge', module: gauge, options: ['min', 'max'] },
  { id: 'treemap', label: 'Ağaç haritası (treemap)', module: treemap, options: [] },
  { id: 'heatmap', label: 'Isı haritası', module: heatmap, options: ['scale'] },
  { id: 'scatter', label: 'Dağılım', module: scatter, options: [] },
  { id: 'waterfall', label: 'Şelale', module: waterfall, options: [] },
  { id: 'kpi', label: 'KPI kartı', module: kpi, options: [] },
  { id: 'table', label: 'Tablo', module: table, options: ['pageSize', 'conditional'] },
  { id: 'insights', label: 'İçgörü paneli', module: insights, options: [] },
]);

export function chartType(id) {
  const t = CHART_TYPES.find((c) => c.id === id);
  if (!t) throw new Error(`Bilinmeyen grafik türü: ${id}`);
  return t;
}

export const SIZES = Object.freeze([
  { id: 'S', label: 'Küçük' },
  { id: 'M', label: 'Orta' },
  { id: 'L', label: 'Büyük' },
  { id: 'full', label: 'Tam genişlik' },
]);

// ---------- Palette ----------

let paletteConfig = { id: 'theme' };
export const getPaletteConfig = () => paletteConfig;

// Context passed to every chart: theme colours, resolved palette, screen width.
export function chartContext() {
  const theme = themeColors();
  return {
    theme,
    palette: resolvePalette(paletteConfig, theme.id, theme.surface),
    narrow: window.matchMedia('(max-width: 700px)').matches,
    touch: window.matchMedia('(pointer: coarse)').matches,
  };
}

// ---------- Live widgets ----------

const live = new Set();
export const registerLive = (w) => live.add(w);
export const unregisterLive = (w) => live.delete(w);

export function refreshAll() {
  for (const w of live) w.refresh();
}

// Palette change: every chart repaints at once (dashboard.palette holds the value).
export function setPaletteConfig(config) {
  const next = { id: config?.id ?? 'theme', ...(config?.base ? { base: config.base } : {}) };
  if (JSON.stringify(next) === JSON.stringify(paletteConfig)) return;
  paletteConfig = next;
  refreshAll();
}

if (typeof document !== 'undefined') document.addEventListener('themechange', () => refreshAll());
