// Profile summary ("14 kolon: 5 ölçü, …") and the data quality score (0–100)
// with its reasons. Pure module.

import { ROLES, LOW_CONFIDENCE } from './type-detect.js?v=10.1';
import { formatCount } from '../locale/numbers.js?v=10.1';

export function summarizeRoles(columns) {
  const counts = Object.fromEntries(ROLES.map((r) => [r.id, 0]));
  for (const c of columns) counts[c.role] = (counts[c.role] ?? 0) + 1;
  const parts = ROLES.filter((r) => counts[r.id] > 0).map((r) => `${formatCount(counts[r.id])} ${r.plural}`);
  return { counts, text: `${formatCount(columns.length)} kolon${parts.length ? `: ${parts.join(', ')}` : ''}` };
}

const pctText = (x) => `%${(x * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`;

// Each deduction: { id, label, points, detail, columns? }. Score = 100 − Σ points.
// Columns the user set to "yok sayılacak" do not count, except as empty columns.
export function qualityScore(profile) {
  const columns = profile?.columns ?? [];
  const used = columns.filter((c) => c.role !== 'ignore' && c.type !== 'empty');
  const deductions = [];
  const add = (id, label, raw, cap, detail, cols) => {
    const points = Math.min(cap, Math.round(raw));
    if (points > 0) deductions.push({ id, label, points, detail, columns: cols });
  };

  // Blank cells in used columns.
  let cells = 0;
  let blank = 0;
  for (const c of used) {
    cells += c.stats.rows;
    blank += c.stats.blank;
  }
  if (cells && blank) {
    const r = blank / cells;
    add('blank', 'Boş hücreler', r * 100 * 0.6, 25, `Kullanılan kolonlarda boş hücre oranı ${pctText(r)} (${formatCount(blank)} hücre)`);
  }

  // Empty columns.
  const empty = columns.filter((c) => c.type === 'empty' || (c.stats.rows > 0 && c.stats.blank === c.stats.rows));
  if (empty.length) add('emptyColumns', 'Tamamen boş kolonlar', empty.length * 3, 10, `${empty.map((c) => c.name).join(', ')}: hiç değer yok`, empty.map((c) => c.index));

  // Values that do not fit the chosen type.
  let filled = 0;
  let mismatches = 0;
  const bad = [];
  for (const c of used) {
    filled += c.stats.filled;
    mismatches += c.validation.mismatches;
    if (c.validation.mismatches) bad.push(c);
  }
  if (filled && mismatches) {
    const r = mismatches / filled;
    add('mismatch', 'Tipe uymayan değerler', Math.max(1, r * 100 * 2), 25, `${formatCount(mismatches)} değer kolon tipine uymuyor (${bad.map((c) => `${c.name}: ${formatCount(c.validation.mismatches)}`).join(', ')})`, bad.map((c) => c.index));
  }

  // Mixed formats (number style, date formats, day/month order).
  const mixed = used.filter((c) => c.validation.mixed > 0 || c.warnings.some((w) => w.startsWith('Karışık')));
  if (mixed.length) add('mixed', 'Karışık biçim', mixed.length * 3, 15, `${mixed.map((c) => c.name).join(', ')}: aynı kolonda farklı yazım biçimleri var`, mixed.map((c) => c.index));

  // Several currencies in one column.
  const multiCurrency = used.filter((c) => c.type === 'currency' && Object.keys(c.validation.currencies).length > 1);
  if (multiCurrency.length) add('currency', 'Birden fazla para birimi', multiCurrency.length * 3, 9, `${multiCurrency.map((c) => c.name).join(', ')}: farklı para birimleri karışık`, multiCurrency.map((c) => c.index));

  // Open questions and low confidence.
  const open = used.filter((c) => c.question || (c.confidence !== null && c.confidence < LOW_CONFIDENCE));
  if (open.length) add('uncertain', 'Belirsiz tipler', open.length * 2, 10, `${open.map((c) => c.name).join(', ')}: tip güveni düşük veya cevap bekleyen soru var`, open.map((c) => c.index));

  // Duplicate rows.
  const dup = profile?.duplicates;
  if (dup?.count && profile.rowCount) {
    const r = dup.count / profile.rowCount;
    add('duplicates', 'Mükerrer satırlar', Math.max(1, r * 100 * 2), 10, `${formatCount(dup.count)} satır başka bir satırın birebir tekrarı (${pctText(r)})`);
  }
  if (dup?.blankRows) add('blankRows', 'Boş satırlar', dup.blankRows, 5, `${formatCount(dup.blankRows)} satırın tüm hücreleri boş`);

  const total = deductions.reduce((s, d) => s + d.points, 0);
  const score = Math.max(0, 100 - total);
  const grade = score >= 90 ? 'Çok iyi' : score >= 75 ? 'İyi' : score >= 50 ? 'Orta' : 'Zayıf';
  return { score, grade, deductions };
}
