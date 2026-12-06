// Column type and role detection with confidence scores. Pure module.
//
// detectColumnType() looks at a column's values (usually a sample) and returns
// the most likely type, a confidence score (0–100), the format details that the
// type needs (number style, currency, percent scale, date order) and the
// reasons, in Turkish, so the UI can show why a type was chosen.
// coerceValue() reads one value with a chosen type and format; profiler.js
// uses it to check the chosen type on every row.

import { readNumber, detectNumberStyle, valueInStyle, readingStyle, formatCount } from '../locale/numbers.js?v=11.1';
import { readDateParts, detectDateOrder, partsToTime, excelSerialToTime, isPlausibleSerial } from '../locale/dates.js?v=11.1';
import { foldTR, parseBoolean, isBooleanWord, isBlankValue, isNullToken } from '../locale/text.js?v=11.1';

// ---------- Vocabulary ----------

export const TYPES = Object.freeze([
  { id: 'integer', label: 'Tam sayı', family: 'number' },
  { id: 'decimal', label: 'Ondalık sayı', family: 'number' },
  { id: 'currency', label: 'Para birimi', family: 'number' },
  { id: 'percent', label: 'Yüzde', family: 'number' },
  { id: 'date', label: 'Tarih', family: 'date' },
  { id: 'datetime', label: 'Tarih-saat', family: 'date' },
  { id: 'boolean', label: 'Mantıksal (evet/hayır)', family: 'boolean' },
  { id: 'category', label: 'Kategori', family: 'text' },
  { id: 'text', label: 'Serbest metin', family: 'text' },
  { id: 'id', label: 'Kimlik/kod', family: 'text' },
  { id: 'empty', label: 'Boş', family: 'empty' },
]);

export const ROLES = Object.freeze([
  { id: 'measure', label: 'Ölçü', plural: 'ölçü', hint: 'Toplanabilir sayı' },
  { id: 'dimension', label: 'Boyut', plural: 'boyut', hint: 'Kırılım kategorisi' },
  { id: 'time', label: 'Zaman', plural: 'zaman', hint: 'Dönem ekseni' },
  { id: 'id', label: 'Kimlik', plural: 'kimlik', hint: 'Satırı tanımlar; toplanmaz' },
  { id: 'ignore', label: 'Yok sayılacak', plural: 'yok sayılacak', hint: 'Dashboard’da kullanılmaz' },
]);

const TYPE_BY_ID = new Map(TYPES.map((t) => [t.id, t]));
const ROLE_BY_ID = new Map(ROLES.map((r) => [r.id, r]));
export const typeLabel = (id) => TYPE_BY_ID.get(id)?.label ?? id;
export const roleLabel = (id) => ROLE_BY_ID.get(id)?.label ?? id;
export const typeFamily = (id) => TYPE_BY_ID.get(id)?.family ?? 'text';
export const isType = (id) => TYPE_BY_ID.has(id);
export const isRole = (id) => ROLE_BY_ID.has(id);

// Confidence below this is flagged in the UI ("Kontrol et").
export const LOW_CONFIDENCE = 70;

// ---------- Column name hints ----------

// Matching keys for a column name: tr-TR lower case, then dotless ı mapped to i,
// because English words in upper case ("ID", "PRICE") fold to "ıd", "prıce".
// "musteriId" -> ["musteri", "id"], "Ciro (TL)" -> ["ciro", "tl"], "SAYISI" -> ["sayisi"]
export function nameTokens(name) {
  const spaced = String(name ?? '')
    .replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/gu, '$1 $2')
    .replace(/[_\-./()[\]{}:;,#]+/g, ' ');
  return foldTR(spaced).replace(/ı/g, 'i').split(/[^\p{L}\p{N}%₺$€£]+/u).filter(Boolean);
}

const HINTS = {
  id: ['no', 'nr', 'numara', 'numarası', 'numarasi', 'id', 'kimlik', 'kod', 'kodu', 'code', 'telefon', 'tel', 'gsm', 'cep', 'phone', 'tckn', 'tc', 'vkn', 'iban', 'sicil', 'barkod', 'barcode', 'sku', 'ref', 'referans', 'key', 'uuid', 'guid', 'plaka', 'number'],
  percent: ['oran', 'oranı', 'orani', 'pay', 'payı', 'payi', 'yüzde', 'yuzde', 'yüzdesi', 'yuzdesi', 'percent', 'percentage', 'pct', 'rate', 'ratio', 'marj', 'margin', 'share'],
  money: ['ciro', 'tutar', 'tutarı', 'tutari', 'fiyat', 'fiyatı', 'fiyati', 'gelir', 'gider', 'maliyet', 'ücret', 'ucret', 'bedel', 'bütçe', 'butce', 'kâr', 'kar', 'zarar', 'hasılat', 'hasilat', 'price', 'amount', 'revenue', 'cost', 'budget', 'profit'],
  time: ['tarih', 'tarihi', 'date', 'yıl', 'yil', 'year', 'ay', 'month', 'çeyrek', 'ceyrek', 'quarter', 'hafta', 'week', 'dönem', 'donem', 'period', 'gün', 'gun', 'day', 'zaman', 'time'],
  year: ['yıl', 'yil', 'year', 'yılı', 'yili'],
  boolean: ['mi', 'mı', 'mu', 'mü', 'aktif', 'pasif', 'onaylı', 'onayli', 'flag', 'is', 'has'],
};
for (const key of Object.keys(HINTS)) HINTS[key] = [...new Set(HINTS[key].map((w) => w.replace(/ı/g, 'i')))];
const CURRENCY_IN_NAME = { tl: 'TRY', try: 'TRY', '₺': 'TRY', usd: 'USD', $: 'USD', eur: 'EUR', '€': 'EUR', gbp: 'GBP', '£': 'GBP' };

export function nameHints(name) {
  const tokens = nameTokens(name);
  const has = (list) => tokens.some((t) => list.includes(t));
  const raw = String(name ?? '');
  let currency = null;
  for (const t of tokens) if (CURRENCY_IN_NAME[t]) currency ??= CURRENCY_IN_NAME[t];
  for (const ch of ['₺', '$', '€', '£']) if (raw.includes(ch)) currency ??= CURRENCY_IN_NAME[ch];
  return {
    id: has(HINTS.id),
    percent: has(HINTS.percent) || raw.includes('%'),
    money: has(HINTS.money),
    currency,
    time: has(HINTS.time),
    year: has(HINTS.year),
    boolean: has(HINTS.boolean),
  };
}

// ---------- Scanning values ----------

const CODE_RE = /^(?=.*\d)[\p{L}\d][\p{L}\d\-_/.#]*$/u;
const PHONE_RE = /^\+?[\d\s().-]{7,20}$/;

function digitCount(s) {
  let n = 0;
  for (const ch of s) if (ch >= '0' && ch <= '9') n++;
  return n;
}

// One pass over the values; collects everything the decision needs.
export function scanValues(values, ctx = {}) {
  const info = {
    total: values.length,
    blank: 0,
    nullTokens: 0,
    nonEmpty: 0,
    distinct: new Map(), // trimmed text -> count
    totalLength: 0,
    boolAny: 0,
    boolWord: 0,
    boolFolded: new Set(),
    readings: [],
    numeric: 0,
    kinds: { number: 0, percent: 0, currency: 0 },
    currencies: new Map(),
    nativeNumbers: 0,
    plausibleSerials: 0,
    dateParts: [],
    dates: 0,
    dateTimes: 0,
    dateForms: new Map(),
    digitStrings: 0,
    leadingZero: 0,
    digitLengths: new Map(),
    phoneLike: 0,
    codeLike: 0,
    spaces: 0,
  };
  for (const value of values) {
    if (isBlankValue(value)) {
      info.blank++;
      continue;
    }
    if (isNullToken(value)) {
      info.blank++;
      info.nullTokens++;
      continue;
    }
    info.nonEmpty++;
    const text = typeof value === 'string' ? value.trim() : String(value);
    info.distinct.set(text, (info.distinct.get(text) ?? 0) + 1);
    info.totalLength += text.length;
    if (/\s/.test(text)) info.spaces++;

    const bool = parseBoolean(value);
    if (bool !== null) {
      info.boolAny++;
      if (isBooleanWord(value)) info.boolWord++;
      info.boolFolded.add(typeof value === 'string' ? foldTR(value) : String(value));
    }

    if (typeof value === 'number') {
      info.nativeNumbers++;
      if (isPlausibleSerial(value)) info.plausibleSerials++;
    }

    const reading = readNumber(value);
    if (reading) {
      info.numeric++;
      info.kinds[reading.kind]++;
      if (reading.currency) info.currencies.set(reading.currency, (info.currencies.get(reading.currency) ?? 0) + 1);
      info.readings.push(reading);
    }

    if (typeof value === 'string') {
      const parts = readDateParts(text);
      if (parts) {
        info.dates++;
        if (parts.hasTime) info.dateTimes++;
        info.dateParts.push({ ...parts, raw: text });
        const form = parts.form === 'numeric' ? `numeric${parts.sep}` : parts.form;
        info.dateForms.set(form, (info.dateForms.get(form) ?? 0) + 1);
      }
      if (/^\d+$/.test(text)) {
        info.digitStrings++;
        if (text.length > 1 && text.startsWith('0')) info.leadingZero++;
        info.digitLengths.set(text.length, (info.digitLengths.get(text.length) ?? 0) + 1);
      }
      if (PHONE_RE.test(text) && digitCount(text) >= 10 && /[\s().+-]/.test(text)) info.phoneLike++;
      if (CODE_RE.test(text) && text.length <= 40 && !reading) info.codeLike++;
    } else if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
      const len = String(value).length;
      info.digitLengths.set(len, (info.digitLengths.get(len) ?? 0) + 1);
    }
  }
  if (ctx.excelDate) {
    // Date-formatted Excel cells hold serial numbers.
    info.dateForms.set('excel', info.plausibleSerials);
  }
  return info;
}

// ---------- Decision ----------

const pct = (x) => {
  const v = x * 100;
  if (v > 0 && v < 1) return '%1’den az';
  return `%${v.toLocaleString('tr-TR', { maximumFractionDigits: v < 10 ? 1 : 0 })}`;
};
const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)));

function mostCommonEntry(map) {
  let best = null;
  for (const [key, count] of map) if (!best || count > best[1]) best = [key, count];
  return best;
}

// Identity score for integer-like columns (0..1+). Each signal adds weight.
function idSignals(info, hints, values) {
  const signals = [];
  let score = 0;
  const ne = info.nonEmpty;
  const distinctRatio = info.distinct.size / ne;
  if (info.leadingZero > 0 && info.leadingZero >= Math.max(2, ne * 0.01)) {
    score += 0.6;
    signals.push(`${formatCount(info.leadingZero)} değer sıfırla başlıyor (ör. ${[...info.distinct.keys()].find((k) => /^0\d/.test(k))})`);
  }
  if (hints.id) {
    score += 0.45;
    signals.push('Kolon adı kimlik/kod belirtiyor (No, ID, Kod, Telefon…)');
  }
  const lengths = info.digitLengths;
  const lengthEntry = mostCommonEntry(lengths);
  const digitish = info.digitStrings + info.nativeNumbers;
  if (lengthEntry && lengths.size === 1 && lengthEntry[0] >= 4 && digitish >= ne * 0.9 && ne >= 5) {
    score += 0.25;
    signals.push(`Tüm değerler ${lengthEntry[0]} haneli (sabit uzunluk)`);
  }
  if (distinctRatio >= 0.95 && ne >= 20 && values.every(Number.isInteger)) {
    score += 0.3;
    signals.push(`Benzersiz değer oranı ${pct(distinctRatio)}`);
  }
  if (info.phoneLike >= ne * 0.8) {
    score += 0.6;
    signals.push('Değerler telefon numarası biçiminde');
  }
  return { score, signals };
}

// Returns { type, confidence, format, reasons, warnings, alternatives, info }.
export function detectColumnType(name, values, ctx = {}) {
  const info = scanValues(values, ctx);
  const hints = nameHints(name);
  const reasons = [];
  const warnings = [];
  const format = {};
  const ne = info.nonEmpty;
  const result = (type, confidence) => ({ type, confidence: clamp(confidence), format, reasons, warnings, hints, info: summarizeInfo(info) });

  if (ne === 0) {
    reasons.push(info.total ? 'Tüm hücreler boş' : 'Kolonda değer yok');
    return result('empty', 100);
  }

  const ratio = (x) => x / ne;
  const distinct = info.distinct.size;
  const distinctRatio = distinct / ne;
  const avgLength = info.totalLength / ne;
  const smallSample = ne < 10;
  const small = (c) => (smallSample ? c - 15 : c);
  if (smallSample) warnings.push(`Yalnızca ${ne} dolu değer var; tespit güvenilirliği düşük`);

  // Number style is detected whenever numbers occur, so a later type change can use it.
  if (info.readings.length) {
    const style = detectNumberStyle(info.readings);
    format.numberStyle = style.style;
    format.numberStyleReason = style.reason;
    format.numberStyleAmbiguous = style.ambiguousOnly;
    format.numberStyleFromText = info.readings.some((r) => !r.native);
    if (style.mixed) {
      warnings.push(`Karışık sayı biçimi: ${formatCount(style.minority)} değer diğer biçimde (${style.style === 'tr' ? '1,234.56' : '1.234,56'}) yazılmış`);
    }
  }
  if (info.dateParts.length) {
    const order = detectDateOrder(info.dateParts);
    format.dateOrder = order.order;
    format.dateOrderReason = order.reason;
    if (order.order === 'unknown') format.dateOrderSuggestion = order.suggestion;
    if (order.mixed) warnings.push(`Karışık gün/ay sırası: ${order.counts.dmy} değer gün önce, ${order.counts.mdy} değer ay önce`);
    format.dateExamples = order.counts.either ? info.dateParts.filter((p) => p.order === 'either').slice(0, 3).map((p) => p.raw) : [];
  }
  if (ctx.excelDate) {
    format.excelSerial = true;
    format.date1904 = Boolean(ctx.date1904);
  }

  // 1. Boolean words (Evet/Hayır, Var/Yok, E/H, Doğru/Yanlış, True/False).
  if (info.boolWord >= ne * 0.5 && ratio(info.boolAny) >= 0.9 && info.boolFolded.size <= 4) {
    reasons.push(`Evet/hayır türünde değer oranı ${pct(ratio(info.boolAny))} (${[...info.boolFolded].slice(0, 4).join(', ')})`);
    return result('boolean', small(ratio(info.boolAny) * 100));
  }
  // 1/0 only: boolean, but an integer reading is also possible.
  const keys = [...info.distinct.keys()];
  if (keys.length === 2 && keys.every((k) => k === '0' || k === '1')) {
    reasons.push('Yalnızca 1 ve 0 değerleri var');
    if (hints.boolean) reasons.push('Kolon adı evet/hayır sorusu gibi');
    else warnings.push('1/0 değerleri sayı da olabilir');
    return result('boolean', small(hints.boolean ? 90 : 75));
  }

  // 2. Dates.
  const excelDates = ctx.excelDate ? info.plausibleSerials : 0;
  const dateRatio = ratio(info.dates + excelDates);
  if (dateRatio >= 0.8) {
    const forms = [...info.dateForms.entries()].filter(([, c]) => c > 0);
    const datetime = info.dateTimes >= info.dates * 0.5 && info.dates > 0;
    reasons.push(`Tarih olarak okunabilen değer oranı ${pct(dateRatio)}`);
    if (excelDates) reasons.push(`${formatCount(excelDates)} değer Excel'de tarih biçimli seri sayı`);
    if (format.dateOrderReason && info.dateParts.some((p) => p.form === 'numeric')) reasons.push(format.dateOrderReason);
    if (forms.length > 1) warnings.push(`Karışık tarih biçimi: ${forms.map(([f, c]) => `${DATE_FORM_LABELS[f] ?? f} (${formatCount(c)})`).join(', ')}`);
    if (info.dateParts.length && info.dateParts.every((p) => p.precision === 'month')) reasons.push('Değerler ay düzeyinde (gün yok); ayın ilk günü kullanılır');
    let confidence = dateRatio * 100;
    if (format.dateOrder === 'unknown') {
      confidence -= 15;
      warnings.push('Gün/ay sırası belirsiz; lütfen seç');
    }
    format.dateOrder ??= 'dmy';
    return result(datetime ? 'datetime' : 'date', small(confidence));
  }
  // Excel serials without a date format: only with a date-like column name.
  if (!ctx.excelDate && hints.time && !hints.year && ratio(info.plausibleSerials) >= 0.9) {
    format.excelSerial = true;
    format.date1904 = Boolean(ctx.date1904);
    format.dateOrder = 'dmy';
    reasons.push('Kolon adı tarih belirtiyor ve değerler Excel seri tarih aralığında (ör. 45809 = 1 Haziran 2025)');
    warnings.push('Excel seri tarih olarak yorumlandı; sayı ise tipi değiştir');
    return result('date', small(60));
  }

  // 3. Numbers (plain, percent, currency).
  const numericRatio = ratio(info.numeric);
  if (numericRatio >= 0.8) {
    const style = format.numberStyle;
    const nums = info.readings.map((r) => valueInStyle(r, style));
    const allIntegers = nums.every(Number.isInteger);
    const markers = info.kinds.percent + info.kinds.currency;
    let base = numericRatio * 100;
    if (format.numberStyleAmbiguous && !allIntegers) base -= 10;
    if (numericRatio < 1) warnings.push(`${formatCount(ne - info.numeric)} değer sayı değil`);
    if (style && info.readings.some((r) => readingStyle(r) === 'tr' || readingStyle(r) === 'en' || readingStyle(r) === 'ambiguous')) {
      reasons.push(`Sayı biçimi: ${style === 'tr' ? 'TR (1.234,56)' : 'EN (1,234.56)'}. ${format.numberStyleReason}`);
    }

    // Identity numbers (customer no, phone, zero-padded codes) are not measures.
    if (markers === 0 && allIntegers) {
      const id = idSignals(info, hints, nums);
      if (id.score >= 0.5) {
        reasons.push(...id.signals, 'Sayı gibi görünse de kimlik: toplanmaz');
        return result('id', small(Math.min(97, 45 + id.score * 50) * numericRatio));
      }
    }

    // Percent
    if (info.kinds.percent >= info.numeric * 0.5) {
      format.percentScale = 'points';
      reasons.push(`% işaretli değer oranı ${pct(info.kinds.percent / ne)}`);
      if (info.kinds.percent < info.numeric) warnings.push(`${formatCount(info.numeric - info.kinds.percent)} değerde % işareti yok; aynı ölçekte sayıldı`);
      return result('percent', small(base));
    }
    if (ctx.excelPercent && info.nativeNumbers >= info.numeric * 0.5) {
      format.percentScale = 'fraction';
      reasons.push('Excel hücreleri yüzde biçimli (0,125 = %12,5)');
      return result('percent', small(base));
    }
    const inUnit = nums.filter((v) => v >= 0 && v <= 1.5).length;
    if (markers === 0 && hints.percent && !allIntegers && inUnit >= nums.length * 0.8 && nums.every((v) => Math.abs(v) <= 10)) {
      format.percentScale = 'fraction';
      reasons.push('Kolon adı oran/yüzde belirtiyor ve değerler çoğunlukla 0–1 arasında (0,125 = %12,5)');
      warnings.push('0–1 arası oranlar yüzde olarak önerildi; doğru değilse tipi değiştir');
      return result('percent', small(Math.min(base, 65)));
    }
    if (markers === 0 && hints.percent && nums.every((v) => v >= -100 && v <= 1000)) {
      format.percentScale = 'points';
      reasons.push('Kolon adı yüzde belirtiyor ve değerler yüzde aralığında');
      return result('percent', small(Math.min(base, 80)));
    }

    // Currency
    if (info.kinds.currency >= info.numeric * 0.5) {
      const [code] = mostCommonEntry(info.currencies);
      format.currency = code;
      format.currencies = [...info.currencies.entries()].map(([c, n]) => ({ code: c, count: n }));
      reasons.push(`Para birimi yazılı değer oranı ${pct(info.kinds.currency / ne)} (${code})`);
      if (info.currencies.size > 1) warnings.push(`Birden fazla para birimi: ${format.currencies.map((c) => `${c.code} (${formatCount(c.count)})`).join(', ')}. Otomatik çevrim yapılmaz.`);
      return result('currency', small(base));
    }
    if (hints.currency) {
      format.currency = hints.currency;
      reasons.push(`Para birimi kolon adından alındı (${hints.currency})`);
      return result('currency', small(base - 5));
    }
    if (hints.money) {
      format.currency = null;
      reasons.push('Kolon adı tutar/fiyat belirtiyor; para birimi belirtilmemiş');
      return result('currency', small(base - 12));
    }

    if (!allIntegers && inUnit === nums.length && nums.length >= 5) {
      warnings.push('Tüm değerler 0–1 arasında; oran/yüzde olabilir');
    }
    reasons.push(allIntegers ? 'Tüm değerler tam sayı' : 'Ondalıklı değerler var');
    return result(allIntegers ? 'integer' : 'decimal', small(base));
  }

  // 4. Text: codes, categories, free text.
  const mixedShare = Math.max(numericRatio, dateRatio);
  const textPenalty = mixedShare >= 0.5 ? 25 : 0;
  if (mixedShare >= 0.5) warnings.push(`${numericRatio >= dateRatio ? 'Sayı' : 'Tarih'} olan değer oranı ${pct(mixedShare)}; bu tip için en az %80 gerekir`);

  if (ratio(info.phoneLike) >= 0.8) {
    reasons.push('Değerler telefon numarası biçiminde');
    return result('id', small(90 - textPenalty));
  }
  const codeRatio = ratio(info.codeLike + info.digitStrings);
  if (codeRatio >= 0.9 && (distinctRatio >= 0.9 || hints.id) && avgLength <= 40 && ne >= 5) {
    reasons.push('Değerler boşluksuz harf-rakam kodları', `Benzersiz değer oranı ${pct(distinctRatio)}`);
    if (hints.id) reasons.push('Kolon adı kimlik/kod belirtiyor');
    return result('id', small((hints.id ? 92 : 80) - textPenalty));
  }
  if (hints.id && distinctRatio >= 0.5 && info.spaces < ne * 0.5) {
    reasons.push('Kolon adı kimlik/kod belirtiyor', `Benzersiz değer oranı ${pct(distinctRatio)}`);
    return result('id', small(70 - textPenalty));
  }

  reasons.push(`${formatCount(distinct)} farklı değer (benzersiz oranı ${pct(distinctRatio)}), ortalama uzunluk ${Math.round(avgLength)} karakter`);
  let category;
  let confidence;
  if (avgLength > 60) {
    category = false;
    confidence = 90;
  } else if (ne < 20) {
    category = distinct <= 5 || distinctRatio <= 0.6;
    confidence = 70;
  } else if (distinct <= 50 || distinctRatio <= 0.2) {
    category = true;
    confidence = distinctRatio <= 0.1 || distinct <= 20 ? 92 : 78;
  } else if (distinctRatio <= 0.5 && avgLength <= 30) {
    category = true;
    confidence = 66;
  } else {
    category = false;
    confidence = distinctRatio >= 0.8 || avgLength >= 30 ? 85 : 66;
  }
  reasons.push(category ? 'Az sayıda tekrar eden değer: kategori' : 'Değerler çoğunlukla farklı veya uzun: serbest metin');
  return result(category ? 'category' : 'text', small(confidence - textPenalty));
}

export const DATE_FORM_LABELS = {
  iso: 'yyyy-aa-gg',
  'numeric.': 'gg.aa.yyyy',
  'numeric/': 'gg/aa/yyyy',
  'numeric-': 'gg-aa-yyyy',
  text: 'gün ay-adı yıl',
  month: 'ay-adı yıl',
  excel: 'Excel tarihi',
};

function summarizeInfo(info) {
  return {
    nonEmpty: info.nonEmpty,
    blank: info.blank,
    distinct: info.distinct.size,
    avgLength: info.nonEmpty ? info.totalLength / info.nonEmpty : 0,
    numericShare: info.nonEmpty ? info.numeric / info.nonEmpty : 0,
  };
}

// ---------- Roles ----------

// Default role for a type. Returns { role, reason }.
export function suggestRole(type, name, { distinct = null, nonEmpty = null, min = null, max = null } = {}) {
  const hints = nameHints(name);
  if (type === 'empty') return { role: 'ignore', reason: 'Kolon boş' };
  if (nonEmpty > 1 && distinct === 1) return { role: 'ignore', reason: 'Tüm satırlarda aynı değer var' };
  switch (type) {
    case 'id':
      return { role: 'id', reason: 'Kimlik/kod kolonu toplanmaz, kırılım için de çok fazla farklı değer içerir' };
    case 'date':
    case 'datetime':
      return { role: 'time', reason: 'Tarih kolonu dönem ekseni olur' };
    case 'integer':
      if (hints.year && min >= 1900 && max <= 2100) return { role: 'time', reason: 'Kolon adı yıl belirtiyor ve değerler yıl aralığında' };
      return { role: 'measure', reason: 'Toplanabilir sayı' };
    case 'decimal':
    case 'currency':
      return { role: 'measure', reason: 'Toplanabilir sayı' };
    case 'percent':
      return { role: 'measure', reason: 'Oran ölçüsü (toplanmaz, ortalaması alınır)' };
    case 'boolean':
    case 'category':
      return { role: 'dimension', reason: 'Kırılım için kullanılabilecek kategori' };
    case 'text':
      return { role: 'ignore', reason: 'Serbest metin; kırılım için çok fazla farklı değer var' };
    default:
      return { role: 'dimension', reason: '' };
  }
}

// ---------- Reading one value with a chosen type ----------

// Returns { status: 'blank'|'ok'|'mismatch', value, mixed?, currency? }.
// Values: numbers for number types (percent in points), UTC ms for dates,
// booleans, trimmed text for text types.
export function coerceValue(value, type, format = {}) {
  if (isBlankValue(value) || isNullToken(value)) return { status: 'blank', value: null };
  switch (type) {
    case 'integer':
    case 'decimal':
    case 'currency':
    case 'percent': {
      const reading = readNumber(value);
      if (!reading) return { status: 'mismatch', value: null };
      const style = format.numberStyle ?? 'tr';
      const rs = readingStyle(reading);
      const mixed = (style === 'tr' && rs === 'en') || (style === 'en' && rs === 'tr');
      let v = valueInStyle(reading, style);
      if (type === 'integer' && !Number.isInteger(v)) return { status: 'mismatch', value: null };
      if (type === 'percent') {
        if (reading.kind === 'currency') return { status: 'mismatch', value: null };
        if (reading.kind !== 'percent' && format.percentScale === 'fraction') v *= 100;
      } else if (type === 'currency') {
        if (reading.kind === 'percent') return { status: 'mismatch', value: null };
        return { status: 'ok', value: v, mixed, currency: reading.currency ?? format.currency ?? null };
      }
      return { status: 'ok', value: v, mixed };
    }
    case 'date':
    case 'datetime': {
      if (typeof value === 'number') {
        const ok = format.excelSerial ? value >= 1 : isPlausibleSerial(value);
        const t = ok ? excelSerialToTime(value, format.date1904) : NaN;
        return Number.isFinite(t) ? { status: 'ok', value: t } : { status: 'mismatch', value: null };
      }
      const parts = readDateParts(String(value));
      if (!parts) return { status: 'mismatch', value: null };
      const order = format.dateOrder === 'unknown' ? format.dateOrderSuggestion ?? 'dmy' : format.dateOrder ?? 'dmy';
      const t = partsToTime(parts, order);
      if (!Number.isFinite(t)) return { status: 'mismatch', value: null };
      const mixed = parts.form === 'numeric' && (parts.order === 'dmy' || parts.order === 'mdy') && parts.order !== order;
      return { status: 'ok', value: t, mixed };
    }
    case 'boolean': {
      const b = parseBoolean(value);
      return b === null ? { status: 'mismatch', value: null } : { status: 'ok', value: b };
    }
    case 'empty':
      return { status: 'mismatch', value: null };
    default:
      return { status: 'ok', value: typeof value === 'string' ? value.trim() : String(value) };
  }
}
