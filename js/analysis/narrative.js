// Turkish sentences written only from computed facts. Every sentence comes
// from a fact that carries its calculation (method, formula, inputs); a fact
// without one is refused. Numbers are written in tr-TR. Each insight also
// lists the numbers its sentence shows (value + text) so they can be checked.
// Pure module: no DOM, no store.

import { formatValue, formatSignedPercent, formatSignedValue, formatPercent, formatCount, formatNumber } from '../locale/numbers.js?v=10.1';
import { bucketLabel } from '../charts/aggregate.js?v=10.1';

// Grain words with their case endings (no suffix is ever put after a number or a label).
const CASES = {
  gün: { dat: 'güne', abl: 'günden', gen: 'günün', possDat: 'gününe' },
  hafta: { dat: 'haftaya', abl: 'haftadan', gen: 'haftanın', possDat: 'haftasına' },
  ay: { dat: 'aya', abl: 'aydan', gen: 'ayın', possDat: 'ayına' },
  çeyrek: { dat: 'çeyreğe', abl: 'çeyrekten', gen: 'çeyreğin', possDat: 'çeyreğine' },
};
const cases = (unit) => CASES[unit] ?? { dat: 'döneme', abl: 'dönemden', gen: 'dönemin', possDat: 'dönemine' };

const arrow = (x) => (x > 0 ? '▲' : x < 0 ? '▼' : '■');
const NUMBERY = /\d/;

export class NarrativeError extends Error {}

// Writes one insight. ctx: { fmt: format of the main measure, measure }.
export function writeInsight(fact, ctx = {}) {
  if (!fact || !fact.calc || !fact.calc.formula || !fact.calc.method) {
    throw new NarrativeError(`Hesabı olmayan içgörü yazılmaz: ${fact?.id ?? '?'}`);
  }
  const fmt = ctx.fmt ?? { format: 'number' };
  const shown = [];
  const keep = (text, value, as) => {
    shown.push({ text, value, as });
    return text;
  };
  // Formatters that record what they show.
  const V = (v, f = fmt) => keep(formatValue(v, { ...f, short: true }), v, 'value');
  const SV = (v, f = fmt) => keep(formatSignedValue(v, { ...f, short: true }), v, 'value');
  const P = (p) => keep(formatSignedPercent(p), p, 'pct');
  const U = (p, digits) => keep(formatPercent(p, digits === undefined ? undefined : { maxDigits: digits }), p, 'pct');
  const C = (n) => keep(formatCount(n), n, 'count');
  const N = (x, digits = 2) => keep(formatNumber(x, { maxDigits: digits }), x, 'num');
  const measureName = ctx.measure ?? 'Kayıt sayısı';
  const d = fact.data ?? {};
  let text;

  switch (fact.kind) {
    case 'empty':
      text = `Filtrelere uyan satır yok (${C(0)} satır); analiz yapılamadı.`;
      break;
    case 'insufficient':
      text = `${d.label} için en az ${C(d.need)} ${d.unit} gerekir, veride ${C(d.have)} var.`;
      if (d.topic === 'pareto' && d.column) text = `${d.label} için en az ${C(d.need)} farklı değerli bir kırılım gerekir; en çok değerli kolonda (${d.column}) ${C(d.have)} değer var.`;
      break;
    case 'trend.noTime':
      text = `Trend analizi için tarih kolonu gerekir; bu analizde tarih rolünde ${C(d.count)} kolon seçili.`;
      break;
    case 'trend.noDates':
      text = `Seçili satırların hiçbirinde tarih yok (${C(0)} / ${C(d.rows)}); zamana bağlı analizler yapılamadı.`;
      break;

    // ----- Summary -----
    case 'summary.total': {
      const lead = d.agg === 'count' ? `Toplam kayıt: ${C(d.value)}.` : `${d.agg === 'sum' ? 'Toplam' : d.agg === 'avg' ? 'Ortalama' : 'Değer:'} ${measureName}: ${V(d.value)} (${C(d.rows)} satır).`;
      text = lead;
      if (d.change) {
        const c = d.change;
        const u = ctx.unitWord ?? 'dönem';
        text += ` Son ${u} (${c.label}) önceki ${cases(u).dat} (${c.prevLabel}) göre ${arrow(c.pct)} ${P(c.pct)} (${V(c.a)} → ${V(c.b)}).`;
        if (c.skippedPartial) text += ` ${c.skippedPartial} eksik olduğu için son tam dönem kullanıldı.`;
      }
      break;
    }
    case 'summary.ranking': {
      const item = (x) => `${x.label} (${d.shares ? U(x.share) : V(x.value)})`;
      if (d.k === 1) text = `En güçlü ${d.breakdown}: ${item(d.top[0])}; en zayıf: ${item(d.bottom[0])} (${C(d.count)} değer arasında).`;
      else text = `En güçlü ${C(d.k)} ${d.breakdown}: ${d.top.map(item).join(', ')}. En zayıf ${C(d.k)}: ${d.bottom.map(item).join(', ')} (${C(d.count)} değer arasında).`;
      break;
    }
    case 'summary.pareto':
      text = `Yoğunlaşma: ${d.column} değerlerinin ilk %20'si (${C(d.topN)} / ${C(d.values)}) toplam ${measureName} içinde ${U(d.share)} paya sahip; ${d.level}.`;
      break;
    case 'summary.target': {
      text = `Hedef gerçekleşmesi ${U(d.ratio)} ${d.ratio >= 100 ? '▲' : '▼'} (${V(d.value)} / ${V(d.targetValue)}).`;
      if (d.below) {
        if (d.below.count === 0) text += ` ${d.breakdown} değerlerinin tamamı (${C(d.below.of)}) hedefin üzerinde.`;
        else text += ` Hedefin altında kalan ${d.breakdown} sayısı: ${C(d.below.count)} / ${C(d.below.of)}; en düşük: ${d.below.worst.map((e) => `${e.label} (${U(e.ratio)})`).join(', ')}.`;
      }
      break;
    }
    case 'summary.quality':
      text = `Veri kalitesi: temizlikte ${C(d.rawRows)} ham satırdan ${C(d.removedRows)} satır çıkarıldı, ${C(d.changedRows)} satırda ${C(d.changedCells)} hücre düzeltildi, ${C(d.flaggedCells)} hücre aykırı olarak işaretlendi (silinmedi). Bu not dosyanın tamamı içindir.`;
      break;

    // ----- Trend -----
    case 'trend.grain':
      text = d.auto
        ? `Dönem: ${d.grain === 'day' ? 'gün' : d.grain === 'week' ? 'hafta' : d.grain === 'month' ? 'ay' : 'çeyrek'} (otomatik). Veri ${C(d.days)} gün, ${C(d.periods)} dönem kapsıyor: ${d.from} – ${d.to}.`
        : `Dönem: ${d.grain === 'day' ? 'gün' : d.grain === 'week' ? 'hafta' : d.grain === 'month' ? 'ay' : 'çeyrek'} (seçildi). ${C(d.periods)} dönem: ${d.from} – ${d.to}.`;
      break;
    case 'trend.partial': {
      const parts = [];
      if (d.which === 'last' || d.which === 'both') parts.push(`Son dönem (${d.last}) eksik: veri ${keep(bucketLabel(d.maxTime, 'day'), d.maxTime, 'date')} tarihinde bitiyor.`);
      if (d.which === 'first' || d.which === 'both') parts.push(`İlk dönem (${d.first}) eksik: veri ${keep(bucketLabel(d.minTime, 'day'), d.minTime, 'date')} tarihinde başlıyor.`);
      text = `${parts.join(' ')} Eksik ${d.which === 'both' ? 'dönemler' : 'dönem'} trend ve anomali hesaplarına katılmadı.`;
      break;
    }
    case 'trend.undated':
      text = `Tarihi boş ${C(d.rows)} satır zaman serisine katılmadı (toplamlarda yer alıyor).`;
      break;
    case 'trend.direction': {
      const per = `${d.unit} başına ortalama ${SV(d.slope)}${d.slopePct !== null ? ` (${P(d.slopePct)})` : ''}`;
      if (d.direction === 'flat') text = `Belirgin bir trend yok: R² = ${N(d.r2)} (0,1 altında); ${per} eğim (${C(d.n)} ${d.unit}).`;
      else text = `${measureName} ${d.direction === 'up' ? 'artış ▲' : 'azalış ▼'} eğiliminde: ${per}. Trend ${d.strength} (R² = ${N(d.r2)}; ${C(d.n)} ${d.unit}).`;
      break;
    }
    case 'trend.firstLast': {
      const c = cases(d.unit);
      text = `İlk ${c.abl} son ${c.dat} (${d.from} → ${d.to}) değişim ${arrow(d.pct)} ${P(d.pct)} (${V(d.a)} → ${V(d.b)}).`;
      break;
    }
    case 'trend.movingAverage': {
      const c = cases(d.unit);
      text = `Hareketli ortalama: son ${C(d.window)} ${c.gen} ortalaması ${V(d.last)} (${d.lastFrom} – ${d.lastTo}); önceki ${C(d.window)} ${c.dat} göre ${arrow(d.pct)} ${P(d.pct)} (${V(d.prev)}).`;
      break;
    }
    case 'trend.previous': {
      const c = cases(d.unit);
      text = `Son ${d.unit} (${d.label}) önceki ${c.dat} (${d.prevLabel}) göre ${arrow(d.pct)} ${P(d.pct)} (${V(d.a)} → ${V(d.b)}).`;
      break;
    }
    case 'trend.yoy': {
      const c = cases(d.unit);
      text = `${d.label}, geçen yılın aynı ${c.possDat} (${d.lyLabel}) göre ${arrow(d.pct)} ${P(d.pct)} (${V(d.a)} → ${V(d.b)}).`;
      break;
    }
    case 'trend.season': {
      const dev = (i) => U(Math.abs(i - 100), 0);
      if (d.found) text = `Mevsimsellik ipucu: ${d.peakName} dönemleri trendin ${dev(d.peakIndex)} üzerinde (endeks ${N(d.peakIndex, 0)}), ${d.troughName} dönemleri ${dev(d.troughIndex)} altında (endeks ${N(d.troughIndex, 0)}); ${C(d.cycles)} döngünün hepsinde aynı yönde.`;
      else text = `Belirgin mevsimsellik yok: en yüksek endeks ${N(d.peakIndex, 0)} (${d.peakName}), en düşük ${N(d.troughIndex, 0)} (${d.troughName}); ${d.spread < 20 ? `fark ${N(d.spread, 0)} puan (20 altında).` : 'desen her döngüde tekrarlanmıyor.'}`;
      break;
    }
    case 'trend.categories': {
      const detail = (x) => `son ${C(d.window)} ${d.unit} ${V(x.recent)}, önceki ${C(d.window)} ${d.unit} ${V(x.before)}`;
      const parts = [];
      if (d.top.pct > 0) parts.push(`En hızlı büyüyen ${d.breakdown}: ${d.top.label} ▲ ${P(d.top.pct)} (${detail(d.top)}).`);
      else parts.push(`Büyüyen ${d.breakdown} yok; en az küçülen: ${d.top.label} ▼ ${P(d.top.pct)} (${detail(d.top)}).`);
      if (d.bottom.pct < 0) parts.push(`En hızlı küçülen: ${d.bottom.label} ▼ ${P(d.bottom.pct)} (${detail(d.bottom)}).`);
      else parts.push(`Küçülen ${d.breakdown} yok; en yavaş büyüyen: ${d.bottom.label} ${arrow(d.bottom.pct)} ${P(d.bottom.pct)} (${detail(d.bottom)}).`);
      text = parts.join(' ');
      break;
    }

    // ----- Anomalies -----
    case 'anomaly.time':
    case 'anomaly.category': {
      const what = d.direction === 'up' ? 'ani sıçrama ▲' : 'ani düşüş ▼';
      const head = fact.kind === 'anomaly.time' ? `${d.label}: ${what}.` : `${d.category} · ${d.label}: kendi geçmişine göre ${what}.`;
      text = `${head} Gerçekleşen ${V(d.actual)}, beklenen ${V(d.expected)}; sapma ${P(d.devPct)} (z = ${N(d.z, 1)}, önem: ${d.severityLabel}).`;
      break;
    }
    case 'anomaly.more':
      text = `Kırılımlarda ${C(d.total)} anomali bulundu; en belirgin ${C(d.shown)} tanesi gösteriliyor.`;
      break;
    case 'anomaly.none':
      if (d.scope === 'time') text = `${C(d.n)} ${d.unit} içinde ani sıçrama ya da düşüş yok: en büyük |z| = ${N(d.maxZ, 1)} (eşik 3,5).`;
      else if (d.scope === 'category') text = `${C(d.n)} ${d.breakdown} değerinin hiçbirinde kendi geçmişine göre belirgin ayrışma yok: en büyük |z| = ${N(d.maxZ, 1)} (eşik 3,5).`;
      else text = `Ölçü kolonlarında (${C(d.n)}) IQR sınırları dışında değer yok.`;
      break;
    case 'anomaly.values':
      text = `${d.column}: ${C(d.count)} değer IQR sınırları dışında (${C(d.n)} değer içinde); ${C(d.extreme)} tanesi 3 × IQR ötesinde. Sınırlar: ${V(d.lo, d.format)} ve ${V(d.hi, d.format)}.`;
      break;
    case 'anomaly.value': {
      const where = [`satır ${C(d.rowNo)}`, d.date, d.category && d.breakdown ? d.category : null].filter(Boolean).join(' · ');
      text = `${d.column} = ${V(d.actual, d.format)} (${where}): beklenen ${d.direction === 'up' ? 'üst' : 'alt'} sınır ${V(d.expected, d.format)}; sapma ${P(d.devPct)} (${N(d.k, 1)} IQR, önem: ${d.severityLabel}).`;
      break;
    }
    default:
      throw new NarrativeError(`Bilinmeyen içgörü türü: ${fact.kind}`);
  }
  if (!NUMBERY.test(text)) throw new NarrativeError(`Sayısız cümle yazılmaz: ${fact.id}`);
  return {
    id: fact.id,
    tab: fact.tab,
    kind: fact.kind,
    group: fact.group ?? null,
    severity: fact.severity ?? null,
    text,
    shown,
    calc: {
      method: fact.calc.method,
      formula: fact.calc.formula,
      inputs: (fact.calc.inputs ?? []).map((x) => ({ label: x.label, text: inputText(x, fmt) })),
    },
    rows: fact.rows ?? null,
    data: fact.data ?? {},
  };
}

function inputText(x, fmt) {
  if (x.value === null || x.value === undefined || (typeof x.value === 'number' && !Number.isFinite(x.value))) return '–';
  switch (x.as) {
    case 'value': return formatValue(x.value, { ...(x.format ?? fmt), short: false });
    case 'count': return `${formatCount(x.value)}${x.suffix ?? ''}`;
    case 'r2': return formatNumber(x.value, { maxDigits: 3 });
    case 'pct': return formatPercent(x.value);
    case 'num': return formatNumber(x.value, { maxDigits: 2 });
    default: return String(x.value);
  }
}

// Severity labels for the UI and the CSV.
export const SEVERITY_LABELS = Object.freeze({ high: 'Yüksek', medium: 'Orta', low: 'Düşük' });
export const TAB_LABELS = Object.freeze({ summary: 'Özet', trend: 'Trend', anomaly: 'Anomali' });

// Plain text of a result for "Yorumları kopyala": every sentence with its calculation.
export function resultText(result, { title = 'İçgörüler' } = {}) {
  const lines = [title];
  if (result.filterNote) lines.push(result.filterNote);
  for (const tab of ['summary', 'trend', 'anomaly']) {
    lines.push('', `${TAB_LABELS[tab]}`);
    for (const x of result[tab] ?? []) {
      lines.push(`• ${x.text}`);
      lines.push(`  Nasıl hesaplandı: ${x.calc.method} Formül: ${x.calc.formula}${x.calc.inputs.length ? `. Girdiler: ${x.calc.inputs.map((i) => `${i.label} = ${i.text}`).join('; ')}` : ''}`);
    }
  }
  return lines.join('\n');
}

// CSV rows for "İçgörüleri CSV indir".
export function resultRows(result) {
  const head = ['Bölüm', 'Yorum', 'Nasıl hesaplandı', 'Formül', 'Dönem / kategori', 'Beklenen', 'Gerçekleşen', 'Sapma %', 'Önem'];
  const out = [head];
  for (const tab of ['summary', 'trend', 'anomaly']) {
    for (const x of result[tab] ?? []) {
      const d = x.data ?? {};
      const anomaly = x.kind === 'anomaly.time' || x.kind === 'anomaly.category' || x.kind === 'anomaly.value';
      const where = x.kind === 'anomaly.time' ? d.label : x.kind === 'anomaly.category' ? `${d.category} · ${d.label}` : x.kind === 'anomaly.value' ? [`satır ${d.rowNo}`, d.date, d.category].filter(Boolean).join(' · ') : '';
      out.push([
        TAB_LABELS[tab],
        x.text,
        x.calc.method,
        x.calc.formula,
        where,
        anomaly ? d.expected : '',
        anomaly ? d.actual : '',
        anomaly && Number.isFinite(d.devPct) ? Math.round(d.devPct * 10) / 10 : '',
        x.severity ? SEVERITY_LABELS[x.severity] : '',
      ]);
    }
  }
  return out;
}
