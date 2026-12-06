// Anomaly analysis:
//   time series   robust z-score against the median of the neighbouring periods
//                 (MAD scale): sudden jumps and drops
//   categories    the same test on each category's own period series
//   values        IQR fences on every measure column (row level)
// Each anomaly carries the period / category, expected and actual value,
// deviation %, z (or IQR distance), severity, and the rows behind it so the
// detail table can be filtered. Pure module: no DOM, no store.

import { robustScores, quartiles, isNum } from './stats.js?v=10.0';
import { usableSlice, GRAIN_WORDS } from './series.js?v=10.0';
import { insufficient } from './trend.js?v=10.0';
import { columnIndex, isCalcColumn, timeOf, bucketLabel, BLANK_LABEL } from '../charts/aggregate.js?v=10.0';
import { categoryKey } from '../templates/filters.js?v=10.0';

export const Z_THRESHOLD = 3.5; // Iglewicz & Hoaglin; approved 2026-12-06
export const MIN_DEV_PCT = 5; // a deviation under 5 % of the expected value is not reported
export const NEIGHBOURS = 3; // ± periods around a point
export const MIN_ANOMALY_PERIODS = 7;
export const Z_SEVERITY = Object.freeze([
  { min: 6, id: 'high', label: 'yüksek' },
  { min: 4.5, id: 'medium', label: 'orta' },
  { min: 0, id: 'low', label: 'düşük' },
]);
// Severity also by the size of the deviation; the higher of the two counts.
export const DEV_SEVERITY = Object.freeze([
  { min: 50, id: 'high', label: 'yüksek' },
  { min: 25, id: 'medium', label: 'orta' },
  { min: 0, id: 'low', label: 'düşük' },
]);
// IQR: values beyond Q1 − 1,5 × IQR or Q3 + 1,5 × IQR are outliers; rows
// beyond 3 × IQR are listed one by one, with severity by distance (in IQRs).
export const IQR_K = 1.5;
export const IQR_LIST_K = 3;
export const IQR_SEVERITY = Object.freeze([
  { min: 10, id: 'high', label: 'yüksek' },
  { min: 6, id: 'medium', label: 'orta' },
  { min: 0, id: 'low', label: 'düşük' },
]);
export const MAX_VALUE_ROWS = 5; // listed rows of the main measure
export const MAX_OTHER_VALUE_ROWS = 3; // listed rows of another measure (high severity only)
export const MAX_CATEGORY_ANOMALIES = 12;
export const MIN_IQR_VALUES = 8;

const NUMERIC = new Set(['integer', 'decimal', 'currency', 'percent']);
const sev = (list, x) => list.find((s) => x >= s.min);
const SEV_ORDER = { high: 0, medium: 1, low: 2 };

export const formatOfColumn = (col) => ({ format: col?.type === 'currency' ? 'currency' : col?.type === 'percent' ? 'percent' : 'number', currency: col?.currency ?? 'TRY' });

// Robust z test on one series. Returns { found: [...], maxAbsZ, n, scale }.
function scanSeries(values, periods) {
  const s = robustScores(values, NEIGHBOURS);
  const found = [];
  let maxAbsZ = 0;
  values.forEach((v, i) => {
    const z = s.z[i];
    if (!isNum(z)) return;
    if (Math.abs(z) > maxAbsZ) maxAbsZ = Math.abs(z);
    const expected = s.expected[i];
    const devPct = expected ? ((v - expected) / Math.abs(expected)) * 100 : null;
    if (Math.abs(z) < Z_THRESHOLD) return;
    if (devPct !== null && Math.abs(devPct) < MIN_DEV_PCT) return;
    const byZ = sev(Z_SEVERITY, Math.abs(z));
    const byDev = devPct === null ? byZ : sev(DEV_SEVERITY, Math.abs(devPct));
    const level = SEV_ORDER[byDev.id] < SEV_ORDER[byZ.id] ? byDev : byZ;
    found.push({ i, label: periods[i].label, time: periods[i].time, actual: v, expected, devPct, z, severity: level.id, severityLabel: level.label, direction: v >= expected ? 'up' : 'down' });
  });
  return { found, maxAbsZ, n: values.length, scale: s.scale, scaleMethod: s.scaleMethod };
}

function zCalc(a, scale, scaleMethod, unitWord, scope) {
  return {
    method: `${scope}: her ${unitWord} için beklenen değer, kendisi hariç önceki ve sonraki ${NEIGHBOURS} ${unitWord}ün medyanıdır. Sapma, tüm sapmaların medyan mutlak sapmasıyla (MAD) ölçeklenir; |z| ≥ ${String(Z_THRESHOLD).replace('.', ',')} ve sapma ≥ %${MIN_DEV_PCT} anomalidir. Önem, |z| (≥ 6 yüksek, 4,5–6 orta, 3,5–4,5 düşük) ve sapma (≥ %50 yüksek, %25–50 orta) sınıflarından yüksek olanıdır.`,
    formula: scaleMethod === 'mad'
      ? 'z = (gerçekleşen − beklenen) / (1,4826 × MAD); sapma % = (gerçekleşen − beklenen) / |beklenen| × 100'
      : 'z = (gerçekleşen − beklenen) / (1,2533 × ortalama mutlak sapma) (MAD 0 olduğu için); sapma % = (gerçekleşen − beklenen) / |beklenen| × 100',
    inputs: [
      { label: 'Gerçekleşen', value: a.actual, as: 'value' },
      { label: 'Beklenen (komşu medyanı)', value: a.expected, as: 'value' },
      { label: 'Ölçek', value: scale, as: 'value' },
      { label: 'z', value: a.z, as: 'num' },
    ],
  };
}

// table: filtered table; series: periodSeries() (or null without a time
// column); rowIndex(row) -> index of the row in the dashboard table.
export function analyzeAnomalies(table, series, { measure = null, breakdown = null, rowIndex = null } = {}) {
  const tab = 'anomaly';
  const facts = [];
  const idx = rowIndex ?? ((r) => table.rows.indexOf(r));
  const indexRows = (rows) => rows.map(idx).filter((i) => i >= 0);
  const marks = [];

  // ----- Time series -----
  if (series) {
    const unit = GRAIN_WORDS[series.grain];
    const { values, periods, offset } = usableSlice(series);
    if (values.length < MIN_ANOMALY_PERIODS) {
      facts.push(insufficient(tab, 'time', MIN_ANOMALY_PERIODS, values.length, unit, { label: 'Zaman serisinde anomali taraması' }));
    } else {
      const scan = scanSeries(values, periods);
      for (const a of scan.found) {
        const rows = indexRows(series.rowsOf(a.i + offset));
        facts.push({ id: `anomaly-time-${a.time}`, tab, kind: 'anomaly.time', group: 'time', severity: a.severity, data: { ...a, measure, unit }, rows, calc: zCalc(a, scan.scale, scan.scaleMethod, unit, 'Zaman serisi') });
        marks.push({ id: `anomaly-time-${a.time}`, time: a.time, label: a.label, category: null, direction: a.direction, severity: a.severity });
      }
      if (!scan.found.length) {
        facts.push({ id: 'anomaly-time-none', tab, kind: 'anomaly.none', group: 'time', data: { scope: 'time', n: values.length, maxZ: scan.maxAbsZ, unit }, calc: { ...zCalc({ actual: null, expected: null, z: scan.maxAbsZ }, scan.scale, scan.scaleMethod, unit, 'Zaman serisi'), inputs: [{ label: 'Dönem sayısı', value: values.length, as: 'count' }, { label: 'En büyük |z|', value: scan.maxAbsZ, as: 'num' }] } });
      }

      // ----- Categories against their own history -----
      if (series.categories?.length) {
        const found = [];
        let maxZ = 0;
        let scanned = 0;
        for (const c of series.categories) {
          if (c.label === BLANK_LABEL) continue;
          const { values: cv } = usableSlice(series, c.values);
          const filled = cv.filter((v) => isNum(v) && v !== 0).length;
          if (filled < MIN_ANOMALY_PERIODS) continue;
          scanned++;
          const sc = scanSeries(cv, periods);
          maxZ = Math.max(maxZ, sc.maxAbsZ);
          for (const a of sc.found) found.push({ ...a, category: c.label, scale: sc.scale, scaleMethod: sc.scaleMethod });
        }
        found.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
        for (const a of found.slice(0, MAX_CATEGORY_ANOMALIES)) {
          const id = `anomaly-cat-${a.category}-${a.time}`;
          const rows = indexRows(series.rowsOf(a.i + offset, a.category));
          facts.push({ id, tab, kind: 'anomaly.category', group: 'category', severity: a.severity, data: { ...a, breakdown, measure, unit }, rows, calc: zCalc(a, a.scale, a.scaleMethod, unit, `${a.category} serisi`) });
          marks.push({ id, time: a.time, label: a.label, category: a.category, direction: a.direction, severity: a.severity });
        }
        if (found.length > MAX_CATEGORY_ANOMALIES) {
          facts.push({ id: 'anomaly-cat-more', tab, kind: 'anomaly.more', group: 'category', data: { shown: MAX_CATEGORY_ANOMALIES, total: found.length }, calc: { method: `En büyük |z| değerine sahip ${MAX_CATEGORY_ANOMALIES} kırılım gösterilir.`, formula: '|z| büyükten küçüğe', inputs: [{ label: 'Bulunan', value: found.length, as: 'count' }] } });
        }
        if (!found.length && scanned) {
          facts.push({ id: 'anomaly-cat-none', tab, kind: 'anomaly.none', group: 'category', data: { scope: 'category', n: scanned, breakdown, maxZ, unit }, calc: { method: `Her ${breakdown} değerinin kendi ${unit} serisi aynı robust z testiyle tarandı.`, formula: 'z = (gerçekleşen − komşu medyanı) / (1,4826 × MAD)', inputs: [{ label: 'Taranan değer', value: scanned, as: 'count' }, { label: 'En büyük |z|', value: maxZ, as: 'num' }] } });
        } else if (!scanned) {
          facts.push(insufficient(tab, 'category', MIN_ANOMALY_PERIODS, Math.max(0, ...series.categories.map((c) => usableSlice(series, c.values).values.filter((v) => isNum(v) && v !== 0).length)), unit, { label: `${breakdown} kırılımında anomali taraması` }));
        }
      }
    }
  }

  // ----- Values (IQR) on every measure column -----
  const timeCol = series ? columnIndex(table, series.timeColumn) : -1;
  const bi = breakdown ? columnIndex(table, breakdown) : -1;
  const measureCols = table.columns
    .map((c, j) => ({ c, j }))
    .filter(({ c }) => c.role === 'measure' && NUMERIC.has(c.type) && !isCalcColumn(c));
  measureCols.sort((a, b) => (a.c.name === measure ? -1 : b.c.name === measure ? 1 : 0));
  let anyValues = false;
  for (const { c, j } of measureCols) {
    const vals = table.rows.map((r) => r[j]);
    const q = quartiles(vals);
    if (!q || q.n < MIN_IQR_VALUES || !(q.iqr > 0)) continue;
    anyValues = true;
    const lo = q.q1 - IQR_K * q.iqr;
    const hi = q.q3 + IQR_K * q.iqr;
    const outliers = [];
    table.rows.forEach((r) => {
      const v = r[j];
      if (!isNum(v) || (v >= lo && v <= hi)) return;
      const k = v > q.q3 ? (v - q.q3) / q.iqr : (q.q1 - v) / q.iqr;
      outliers.push({ r, v, k });
    });
    const fmt = formatOfColumn(c);
    if (!outliers.length) continue;
    const extreme = outliers.filter((o) => o.k >= IQR_LIST_K);
    facts.push({
      id: `anomaly-values-${c.name}`,
      tab,
      kind: 'anomaly.values',
      group: 'values',
      data: { column: c.name, count: outliers.length, extreme: extreme.length, n: q.n, lo, hi, q1: q.q1, q3: q.q3, iqr: q.iqr, format: fmt },
      rows: indexRows(outliers.map((o) => o.r)),
      calc: {
        method: `Çeyrekler arası açıklık (IQR) yöntemi: Q1 − ${String(IQR_K).replace('.', ',')} × IQR altı veya Q3 + ${String(IQR_K).replace('.', ',')} × IQR üstü değerler aykırıdır; ${IQR_LIST_K} × IQR ötesindekiler tek tek listelenir.`,
        formula: 'IQR = Q3 − Q1; alt sınır = Q1 − 1,5 × IQR; üst sınır = Q3 + 1,5 × IQR',
        inputs: [{ label: 'Q1', value: q.q1, as: 'value', format: fmt }, { label: 'Q3', value: q.q3, as: 'value', format: fmt }, { label: 'IQR', value: q.iqr, as: 'value', format: fmt }, { label: 'Değer sayısı', value: q.n, as: 'count' }],
      },
    });
    extreme.sort((a, b) => b.k - a.k);
    // Main measure: the most extreme rows; other measures: high severity only.
    const listed = c.name === measure ? extreme.slice(0, MAX_VALUE_ROWS) : extreme.filter((o) => o.k >= IQR_SEVERITY[0].min).slice(0, MAX_OTHER_VALUE_ROWS);
    for (const o of listed) {
      const level = sev(IQR_SEVERITY, o.k);
      const fence = o.v > hi ? hi : lo;
      const t = timeCol >= 0 ? timeOf(o.r[timeCol]) : null;
      const rowNo = idx(o.r);
      facts.push({
        id: `anomaly-value-${c.name}-${rowNo}`,
        tab,
        kind: 'anomaly.value',
        group: 'values',
        severity: level.id,
        data: { column: c.name, actual: o.v, expected: fence, devPct: fence ? ((o.v - fence) / Math.abs(fence)) * 100 : null, k: o.k, severity: level.id, severityLabel: level.label, direction: o.v > hi ? 'up' : 'down', rowNo: rowNo + 1, date: t !== null ? bucketLabel(t, 'day') : null, category: bi >= 0 ? categoryKey(o.r[bi]) : null, breakdown, format: fmt },
        rows: rowNo >= 0 ? [rowNo] : [],
        calc: {
          method: `Değer, IQR sınırının ${String(Math.round(o.k * 10) / 10).replace('.', ',')} IQR ötesinde. Önem: ≥ 10 IQR yüksek, 6–10 orta, 3–6 düşük. Ana ölçüde en uç ${MAX_VALUE_ROWS}, diğer ölçülerde yalnızca yüksek önemli en uç ${MAX_OTHER_VALUE_ROWS} satır listelenir.`,
          formula: 'uzaklık = (değer − Q3) / IQR (alt tarafta (Q1 − değer) / IQR); sapma % = (değer − sınır) / |sınır| × 100',
          inputs: [{ label: 'Değer', value: o.v, as: 'value', format: fmt }, { label: 'Sınır', value: fence, as: 'value', format: fmt }, { label: 'Uzaklık (IQR)', value: o.k, as: 'num' }],
        },
      });
    }
  }
  if (!anyValues && measureCols.length) {
    facts.push(insufficient(tab, 'values', MIN_IQR_VALUES, Math.max(0, ...measureCols.map(({ j }) => table.rows.filter((r) => isNum(r[j])).length)), 'değer', { label: 'IQR ile aykırı değer taraması' }));
  } else if (anyValues && !facts.some((f) => f.group === 'values')) {
    facts.push({ id: 'anomaly-values-none', tab, kind: 'anomaly.none', group: 'values', data: { scope: 'values', n: measureCols.length }, calc: { method: 'IQR sınırları her ölçü kolonunda ayrı hesaplandı.', formula: 'Q1 − 1,5 × IQR … Q3 + 1,5 × IQR', inputs: [{ label: 'Kolon', value: measureCols.length, as: 'count' }] } });
  }

  // Groups in order (time, category, values); time anomalies most severe first.
  // Inside "values" each column summary is followed by its rows.
  const order = { time: 0, category: 1, values: 2 };
  const ranked = facts.map((f, i) => ({ f, i }));
  ranked.sort((a, b) => (order[a.f.group] ?? -1) - (order[b.f.group] ?? -1)
    || (a.f.group === 'time' && b.f.group === 'time' ? (SEV_ORDER[a.f.severity] ?? 3) - (SEV_ORDER[b.f.severity] ?? 3) : 0)
    || a.i - b.i);
  return { facts: ranked.map((x) => x.f), marks };
}
