// Runs the three analyses (executive summary, trend, anomalies) on a table
// and writes their sentences; plus the worker handlers. Column roles decide
// what runs: a measure for every analysis, a time column for trend and the
// time-series anomalies, a breakdown for rankings and category anomalies, a
// target for attainment. Pure module: no DOM, no store.

import { columnIndex, isTimeColumn, isCalcColumn } from '../charts/aggregate.js?v=10.0';
import { filterForDashboard } from '../templates/filters.js?v=10.0';
import { applyDerived } from '../derive/apply.js?v=10.0';
import { periodSeries, GRAIN_WORDS, ANALYSIS_GRAINS } from './series.js?v=10.0';
import { analyzeSummary } from './summary.js?v=10.0';
import { analyzeTrend } from './trend.js?v=10.0';
import { analyzeAnomalies, formatOfColumn } from './anomaly.js?v=10.0';
import { writeInsight } from './narrative.js?v=10.0';

const NUMERIC = new Set(['integer', 'decimal', 'currency', 'percent']);

// Options for the panel's selectors.
export function analysisChoices(table) {
  const measures = table.columns.filter((c) => (c.role === 'measure' && NUMERIC.has(c.type)) || (isCalcColumn(c) && c.aggregate?.kind !== 'window')).map((c) => c.name);
  const breakdowns = table.columns.filter((c) => c.role === 'dimension' && !isCalcColumn(c)).map((c) => c.name);
  const times = table.columns.filter((c) => isTimeColumn(c) && c.role !== 'ignore' && c.role !== 'id').map((c) => c.name);
  return { measures, breakdowns, times, grains: ANALYSIS_GRAINS };
}

// Analysis settings from an insight widget: fields.y measure, fields.x time,
// fields.series breakdown, fields.target, widget.grain. Unknown columns are dropped.
export function configFromWidget(table, widget) {
  const f = widget?.fields ?? {};
  const has = (name) => name && columnIndex(table, name) >= 0;
  const measure = [f.y].flat().find(has) ?? null;
  const time = has(f.x) && isTimeColumn(table.columns[columnIndex(table, f.x)]) ? f.x : null;
  const breakdown = has(f.series) ? f.series : null;
  const target = has(f.target) && f.target !== measure ? f.target : null;
  const grain = ANALYSIS_GRAINS.includes(widget?.grain) ? widget.grain : 'auto';
  const col = measure ? table.columns[columnIndex(table, measure)] : null;
  // A rate is averaged, an amount summed; calculated measures compute themselves.
  const aggregation = !col ? 'count' : isCalcColumn(col) ? 'sum' : col.type === 'percent' ? 'avg' : [widget?.aggregation].flat()[0] ?? 'sum';
  return { measure, time, breakdown, target, grain, aggregation };
}

// table: the filtered table. config: configFromWidget(). extra:
//   quality: clean.summary of the whole file, rowIndex(row) -> index in the
//   unfiltered dashboard table (for "show in table"), totalRows.
// Returns { config, rows, grain, summary: [...], trend: [...], anomaly: [...], chart, marks }.
export function runAnalysis(table, config, { quality = null, rowIndex = null, totalRows = null } = {}) {
  const c = { ...config };
  const col = c.measure ? table.columns[columnIndex(table, c.measure)] : null;
  const fmt = col ? (isCalcColumn(col) ? { format: col.type === 'percent' ? 'percent' : 'number' } : formatOfColumn(col)) : { format: 'number' };
  const out = { config: c, rows: table.rows.length, totalRows: totalRows ?? table.rows.length, format: fmt, grain: null, summary: [], trend: [], anomaly: [], chart: null, marks: [] };
  const write = (fact, unitWord) => writeInsight(fact, { fmt, measure: c.measure, unitWord });

  if (!table.rows.length) {
    for (const tab of ['summary', 'trend', 'anomaly']) out[tab].push(write({ id: `${tab}-empty`, tab, kind: 'empty', data: {}, calc: { method: 'Aktif filtrelerle satır kalmadı.', formula: 'satır sayısı = 0', inputs: [] } }));
    return out;
  }

  const series = c.time ? periodSeries(table, { measure: c.measure, time: c.time, grain: c.grain, aggregation: c.aggregation, breakdown: c.breakdown }) : null;
  const unitWord = series ? GRAIN_WORDS[series.grain] : null;
  out.grain = series?.grain ?? null;

  const summary = analyzeSummary(table, series, { measure: c.measure, aggregation: c.aggregation, breakdown: c.breakdown, target: c.target, quality });
  out.summary = summary.facts.map((f) => write(f, unitWord));

  if (!c.time) {
    out.trend.push(write({ id: 'trend-no-time', tab: 'trend', kind: 'trend.noTime', data: { count: 0 }, calc: { method: 'Zamana bağlı analizler (trend, dönemsel büyüme, mevsimsellik, zaman serisi anomalileri) tarih rolündeki bir kolonla yapılır.', formula: 'tarih kolonu sayısı ≥ 1', inputs: [] } }));
  } else if (!series) {
    out.trend.push(write({ id: 'trend-no-dates', tab: 'trend', kind: 'trend.noDates', data: { rows: table.rows.length }, calc: { method: 'Tarih hücreleri boş olan satırlar bir döneme yerleştirilemez.', formula: 'tarihli satır sayısı ≥ 1', inputs: [] } }));
  } else {
    const trend = analyzeTrend(series, { breakdown: c.breakdown });
    out.trend = trend.facts.map((f) => write(f, unitWord));
    out.chart = trend.chart;
  }

  const anomalies = analyzeAnomalies(table, series, { measure: c.measure, breakdown: c.breakdown, rowIndex });
  out.anomaly = anomalies.facts.map((f) => write(f, unitWord));
  out.marks = series ? { time: c.time, grain: series.grain, measure: c.measure, breakdown: c.breakdown, points: anomalies.marks } : null;
  return out;
}

// Worker handlers. The dashboard table (clean data + calculated columns) is
// sent once per data change; every filter change sends only the filters.
//   analysisTable: { key, clean: { columns, rows }, derived, quality } -> { key, rows }
//   analyze:       { key, filters, timeColumn, config } -> runAnalysis() result
export const TABLE_MISSING = 'ANALYSIS_TABLE_MISSING';
export function createAnalysisHandlers(shared = {}) {
  return {
    analysisTable({ key, clean, derived = [], quality = null }) {
      const { table } = applyDerived(clean, derived);
      const index = new Map(table.rows.map((r, i) => [r, i]));
      shared.analysis = { key, table, quality, index };
      return { key, rows: table.rows.length };
    },
    analyze({ key, filters, timeColumn = null, config }) {
      const a = shared.analysis;
      if (!a || a.key !== key) throw new Error(TABLE_MISSING);
      const tables = filterForDashboard(a.table, filters, { timeColumn });
      return runAnalysis(tables.all, config, { quality: a.quality, rowIndex: (r) => a.index.get(r) ?? -1, totalRows: a.table.rows.length });
    },
  };
}
