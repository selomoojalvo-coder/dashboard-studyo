// Applies a dashboard configuration (io/config.js) to a raw table: profile
// with the saved type / role choices, cleaning with the saved approvals, then
// the dashboard. Used for "Yeni veri yükle" (the current configuration on a
// new file) and for opening a saved dashboard.
// Pure orchestration: call(type, payload, options) is the worker request in
// the browser and the handlers themselves in Node tests.
import { overridesFor, typeFixes, planFromConfig, planCoverage, dashboardFromConfig } from './config.js?v=11.1';
import { createPlan } from '../clean/issues.js?v=11.1';
import { missingParts } from './remap.js?v=11.1';

// table: { columns, rows, source }. key: worker cache key for this table.
// Returns { profile, plan, clean, dashboard, missing, coverage, pinned }.
export async function applyConfigToTable({ call, table, config, key, id = null, name = null, progress = () => {} }) {
  const step = (from, to) => (p) => progress(from + (to - from) * p);
  const payload = { key, columns: table.columns, rows: table.rows, source: table.source };
  const overrides = overridesFor(config, table.columns);
  progress(0);
  let profile = await call('profile', { ...payload, overrides }, { onProgress: step(0, 0.3) });
  // Columns detected differently in the new data keep the saved type / role.
  const fixes = typeFixes(config, profile);
  const pinned = Object.keys(fixes).map((j) => profile.columns[j].name);
  if (pinned.length) profile = await call('profile', { ...payload, overrides: { ...overrides, ...fixes } }, { onProgress: step(0.3, 0.45) });
  profile = { ...profile, key };

  const previous = planFromConfig(config, profile);
  const report = await call('issues', { key, profile, duplicateColumns: previous.choices.duplicates?.params?.columns ?? null }, { onProgress: step(0.45, 0.75) });
  const plan = createPlan(report, previous);
  const clean = await call('clean', { key, profile, plan }, { onProgress: step(0.75, 0.98) });
  const dashboard = dashboardFromConfig(config, clean, { id, name });
  const missing = missingParts(dashboard, clean.columns.map((c) => c.name));
  // A filter on a column that is gone cannot be shown; widgets stay (marked).
  if (missing.filters.length) dashboard.filters = { ...dashboard.filters, dims: dashboard.filters.dims.filter((x) => !missing.filters.includes(x.column)) };
  progress(1);
  return { profile, plan, clean, dashboard, missing, coverage: planCoverage(config, report), pinned };
}
