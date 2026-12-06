// Dashboard configuration file (step 10): everything needed to build the same
// dashboard again on the same kind of data, and nothing from the data itself.
//
//   { app, kind, schemaVersion, id, name, savedAt,
//     columns:   [names of the raw columns the rules were made for],
//     profile:   [{ name, type, role, dateOrder?, override? }],
//     cleaning:  [{ rule, column (name | null), enabled, option, params }],
//     dashboard: { schemaVersion, template, slots, slotValues, widgets, filters,
//                  palette, theme, customized, derived } }
//
// No rows, no cleaning report (it holds example values and row numbers), no
// cross filter (it belongs to a tap on the old data), no data key.
// Pure module: no DOM, no store.
import { DASHBOARD_SCHEMA, dataKeyOf } from '../templates/mapper.js?v=11.1';
import { RULES } from '../clean/issues.js?v=11.1';

export const CONFIG_APP = 'dashboard-studyo';
export const CONFIG_KIND = 'dashboard-config';
export const CONFIG_SCHEMA = 1;

export class ConfigError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'ConfigError';
    this.code = code;
  }
}

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// ---------- Building ----------

function profileRules(profile) {
  return (profile?.columns ?? []).map((c) => {
    const out = { name: c.name, type: c.type, role: c.role };
    const order = c.override?.dateOrder ?? c.format?.dateOrder;
    if (order === 'dmy' || order === 'mdy') out.dateOrder = order;
    if (c.override) out.override = { ...c.override };
    return out;
  });
}

function cleaningRules(plan, profile) {
  if (!plan?.report) return [];
  const nameOf = (j) => profile?.columns?.[j]?.name ?? null;
  const out = [];
  for (const issue of plan.report.issues) {
    if (issue.informational) continue;
    const choice = plan.choices?.[issue.id];
    if (!choice) continue;
    const params = clone(choice.params ?? {});
    if (issue.rule === 'duplicates' && Array.isArray(params.columns)) params.columns = params.columns.map(nameOf).filter(Boolean);
    out.push({
      rule: issue.rule,
      column: issue.column === null || issue.column === undefined ? null : nameOf(issue.column),
      enabled: Boolean(choice.enabled),
      option: choice.option ?? null,
      params,
    });
  }
  return out;
}

const DASHBOARD_KEYS = ['template', 'slots', 'slotValues', 'widgets', 'filters', 'palette', 'theme', 'customized', 'derived'];

function dashboardRules(d) {
  const out = { schemaVersion: d?.schemaVersion ?? DASHBOARD_SCHEMA };
  for (const k of DASHBOARD_KEYS) if (d?.[k] !== undefined) out[k] = clone(d[k]);
  out.filters = { date: { preset: 'all' }, dims: [], ...(out.filters ?? {}), cross: null };
  return out;
}

// dashboard: store.dashboard; profile: store.profile; cleanPlan: store.cleanPlan;
// columns: raw column names.
export function buildConfig({ dashboard, profile = null, cleanPlan = null, columns = null, name = null, id = null, savedAt = new Date() }) {
  if (!dashboard?.template) throw new ConfigError('Kaydedilecek dashboard yok: önce bir şablon seç.', 'empty');
  return {
    app: CONFIG_APP,
    kind: CONFIG_KIND,
    schemaVersion: CONFIG_SCHEMA,
    id: id ?? dashboard.id ?? null,
    name: name ?? dashboard.name ?? null,
    savedAt: (savedAt instanceof Date ? savedAt : new Date(savedAt)).toISOString(),
    columns: [...(columns ?? profile?.columns?.map((c) => c.name) ?? [])],
    profile: profileRules(profile),
    cleaning: cleaningRules(cleanPlan, profile),
    dashboard: dashboardRules(dashboard),
  };
}

export const configToJSON = (config) => `${JSON.stringify(config, null, 2)}\n`;

// ---------- Reading ----------

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// text (a JSON file's content) or an object -> a checked configuration.
// Throws ConfigError with a message for the user.
export function parseConfig(input) {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input.replace(/^\uFEFF/, ''));
    } catch {
      throw new ConfigError('Dosya okunamadı: geçerli bir JSON dosyası değil.', 'json');
    }
  }
  if (!isObj(data)) throw new ConfigError('Dosya bir dashboard yapılandırması değil.', 'kind');
  if (data.app !== CONFIG_APP || data.kind !== CONFIG_KIND) {
    throw new ConfigError('Bu dosya bir Dashboard Stüdyosu yapılandırması değil. “Dashboard’u kaydet → JSON indir” ile alınmış bir dosya seç.', 'kind');
  }
  const v = data.schemaVersion;
  if (!Number.isInteger(v) || v < 1) throw new ConfigError('Yapılandırmanın sürüm bilgisi (schemaVersion) eksik veya hatalı.', 'schema');
  if (v > CONFIG_SCHEMA) {
    throw new ConfigError(`Bu yapılandırma daha yeni bir sürümle kaydedilmiş (şema ${v}). Bu sürüm en fazla şema ${CONFIG_SCHEMA} dosyalarını açabilir. Sayfayı yenileyip tekrar dene.`, 'schema-newer');
  }
  const d = data.dashboard;
  if (!isObj(d) || typeof d.template !== 'string' || !Array.isArray(d.widgets)) {
    throw new ConfigError('Yapılandırmada dashboard bilgisi (şablon ve widget listesi) eksik.', 'dashboard');
  }
  if (d.schemaVersion !== undefined && d.schemaVersion > DASHBOARD_SCHEMA) {
    throw new ConfigError(`Dashboard bölümü daha yeni bir sürümle kaydedilmiş (şema ${d.schemaVersion}).`, 'schema-newer');
  }
  return {
    app: CONFIG_APP,
    kind: CONFIG_KIND,
    schemaVersion: CONFIG_SCHEMA,
    id: typeof data.id === 'string' ? data.id : null,
    name: typeof data.name === 'string' ? data.name : null,
    savedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
    columns: Array.isArray(data.columns) ? data.columns.filter((c) => typeof c === 'string') : [],
    profile: Array.isArray(data.profile) ? data.profile.filter((c) => isObj(c) && typeof c.name === 'string') : [],
    cleaning: Array.isArray(data.cleaning) ? data.cleaning.filter((c) => isObj(c) && typeof c.rule === 'string') : [],
    dashboard: dashboardRules(d),
  };
}

// The columns the configuration expects in a data file.
export const expectedColumns = (config) => (config.columns?.length ? config.columns : config.profile.map((c) => c.name));

// ---------- Applying to data ----------

const ruleOf = (config, name) => config.profile.find((c) => c.name === name) ?? null;

// Step 4 overrides for a table's columns (by name): the user's own choices.
export function overridesFor(config, columns) {
  const out = {};
  columns.forEach((name, j) => {
    const ov = ruleOf(config, name)?.override;
    if (ov && Object.keys(ov).length) out[j] = { ...ov };
  });
  return out;
}

// After profiling the new data: columns whose type, role or day/month order
// differs from the configuration are pinned to the saved choice, so widgets
// and cleaning rules see the same structure. Returns { index: override }.
export function typeFixes(config, profile) {
  const out = {};
  for (const c of profile.columns) {
    const rule = ruleOf(config, c.name);
    if (!rule) continue;
    const ov = { ...(c.override ?? {}) };
    let changed = false;
    if (rule.type && c.type !== rule.type) {
      ov.type = rule.type;
      changed = true;
    }
    if (rule.role && c.role !== rule.role) {
      ov.role = rule.role;
      changed = true;
    }
    if (rule.dateOrder && (c.type === 'date' || c.type === 'datetime' || rule.type === 'date' || rule.type === 'datetime') && c.format?.dateOrder !== rule.dateOrder) {
      ov.dateOrder = rule.dateOrder;
      changed = true;
    }
    if (changed) out[c.index] = ov;
  }
  return out;
}

// A previous plan (for createPlan) from the saved rules: issue ids carry the
// column index of the new profile, duplicate key columns are names again.
export function planFromConfig(config, profile) {
  const index = new Map(profile.columns.map((c) => [c.name, c.index]));
  const choices = {};
  for (const r of config.cleaning) {
    let id = r.rule;
    if (r.column !== null && r.column !== undefined) {
      if (!index.has(r.column)) continue;
      id = `${r.rule}:${index.get(r.column)}`;
    }
    const params = clone(r.params ?? {});
    if (r.rule === 'duplicates' && Array.isArray(params.columns)) {
      const cols = params.columns.map((n) => index.get(n)).filter((j) => j !== undefined);
      params.columns = cols.length ? cols : null;
    }
    choices[id] = { enabled: Boolean(r.enabled), option: r.option ?? null, params };
  }
  return { choices };
}

// Saved rules against a new report: issues that kept a saved choice and new
// ones (found only in the new data; they get the default choice).
export function planCoverage(config, report) {
  const saved = new Set(config.cleaning.map((r) => `${r.rule}|${r.column ?? ''}`));
  const issues = report.issues.filter((i) => !i.informational && (i.count ?? 0) > 0);
  const fresh = issues.filter((i) => !saved.has(`${i.rule}|${i.columnName ?? ''}`));
  return {
    kept: issues.length - fresh.length,
    fresh: fresh.map((i) => ({ id: i.id, title: RULES[i.rule]?.title ?? i.rule, column: i.columnName ?? null, count: i.count })),
  };
}

// The dashboard (store.dashboard) for clean data built with the configuration.
export function dashboardFromConfig(config, clean, { id = null, name = null } = {}) {
  const d = clone(config.dashboard);
  return {
    ...d,
    schemaVersion: DASHBOARD_SCHEMA,
    filters: { date: { preset: 'all' }, dims: [], ...(d.filters ?? {}), cross: null },
    derived: d.derived ?? [],
    id: id ?? config.id ?? null,
    name: name ?? config.name ?? null,
    dataKey: dataKeyOf(clean),
  };
}
