// Step 10: CSV export, configuration file, new data for a dashboard, saved
// dashboards and the offline snapshot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BOM, csvField, toCSV, numberText, dateText, cellText, tableRows, tableToCSV, valuesToCSV,
  exportOptions, optionsError, normalizeOptions, exportableColumns, exportFileName,
} from '../js/io/exporter.js';
import { buildConfig, parseConfig, configToJSON, overridesFor, typeFixes, planFromConfig, dashboardFromConfig, ConfigError, CONFIG_SCHEMA } from '../js/io/config.js';
import { suggestMapping, nameSimilarity, isExactMatch, mappingErrors, missingParts, columnUsage, mergeTables, widgetColumns } from '../js/io/remap.js';
import { applyConfigToTable } from '../js/io/pipeline.js';
import { createSavedStore, probeStorage, STORAGE_KEY } from '../js/io/saved.js';
import { snapshotHTML, escapeHTML } from '../js/io/snapshot.js';
import { parseFile, createRaw } from '../js/io/loader.js';
import { splitDelimited } from '../js/io/encoding.js';
import { createProfileHandlers } from '../js/profile/profiler.js';
import { createCleanHandlers } from '../js/clean/cleaner.js';
import { describeFields, mapSlots, buildDashboard, dataKeyOf } from '../js/templates/mapper.js';
import { templateById } from '../js/templates/definitions.js';
import { applyDerived } from '../js/derive/apply.js';
import { fakePapa } from './helpers/fake-papa.js';
import { loadCleanSample } from './helpers/sample-clean.js';

const enc = new TextEncoder();
const parseText = async (name, text) => createRaw(await parseFile({ name, bytes: enc.encode(text) }, { getPapa: async () => fakePapa }));

// Worker handlers called directly: the same code path as the browser.
function directCall() {
  const shared = {};
  const h = { ...createProfileHandlers(shared), ...createCleanHandlers(shared) };
  return async (type, payload) => h[type](payload, { progress: () => {} });
}

async function sampleDashboard(templateId = 'sales') {
  const s = await loadCleanSample();
  const mapping = mapSlots(describeFields(s.clean));
  const d = buildDashboard(templateById(templateId), mapping, null, { dataKey: dataKeyOf(s.clean) });
  return { ...s, dashboard: { ...d, id: 'dtest', name: 'Satış Performansı' } };
}

// ---------- CSV escaping and BOM ----------

test('CSV fields: delimiter, quotes, line breaks and edge spaces are quoted', () => {
  assert.equal(csvField('a;b', ';'), '"a;b"');
  assert.equal(csvField('a;b', ','), 'a;b');
  assert.equal(csvField('a,b', ','), '"a,b"');
  assert.equal(csvField('5" ekran'), '"5"" ekran"');
  assert.equal(csvField('satır\nsonu'), '"satır\nsonu"');
  assert.equal(csvField('satır\r\nsonu'), '"satır\r\nsonu"');
  assert.equal(csvField('dönüş\r'), '"dönüş\r"');
  assert.equal(csvField(' baş'), '" baş"');
  assert.equal(csvField('son '), '"son "');
  assert.equal(csvField(''), '');
  assert.equal(csvField(undefined), '');
  assert.equal(csvField('İĞÜŞÖÇ ığüşöç'), 'İĞÜŞÖÇ ığüşöç');
});

test('CSV file: BOM on by default, CRLF lines, optional BOM, SYLK guard', () => {
  const csv = toCSV([['İl', 'Not'], ['İzmir', 'a;b']], { delimiter: ';' });
  assert.ok(csv.startsWith(BOM));
  assert.equal(csv, `${BOM}İl;Not\r\nİzmir;"a;b"\r\n`);
  const noBom = toCSV([['İl']], { bom: false });
  assert.ok(!noBom.startsWith(BOM));
  // UTF-8 bytes of the BOM: EF BB BF.
  assert.deepEqual([...enc.encode(csv).slice(0, 3)], [0xef, 0xbb, 0xbf]);
  // Excel refuses a BOM-less file starting with "ID" (SYLK); the field is quoted.
  assert.equal(toCSV([['ID', 'Ad'], ['1', 'x']], { bom: false, delimiter: ';' }), '"ID";Ad\r\n1;x\r\n');
  assert.equal(toCSV([['ID', 'Ad'], ['1', 'x']], { bom: false }), '"ID",Ad\r\n1,x\r\n');
  assert.equal(toCSV([['ID', 'Ad']], { bom: true, delimiter: ';' }), `${BOM}ID;Ad\r\n`);
  assert.throws(() => toCSV([['a']], { delimiter: '|' }));
});

test('every tricky cell survives a write and a quote-aware read', () => {
  const cells = ['a;b', 'a,b', '"tırnak"', 'iki\nsatır', 'CR\r\nLF', ' boşluk ', 'İstanbul', '', '=1+2'];
  for (const delimiter of [';', ',']) {
    const csv = toCSV([cells], { delimiter, bom: false });
    const back = splitDelimited(csv.replace(/\r\n$/, ''), delimiter);
    assert.deepEqual(back[0], cells, `delimiter ${delimiter}`);
  }
});

// ---------- Numbers, dates and options ----------

test('Turkish decimal comma, no thousands separator, no float noise', () => {
  assert.equal(numberText(1234567.89, ','), '1234567,89');
  assert.equal(numberText(1234567.89, '.'), '1234567.89');
  assert.equal(numberText(53037755.91000005, ','), '53037755,91');
  assert.equal(numberText(-0.5, ','), '-0,5');
  assert.equal(numberText(-0, ','), '0');
  assert.equal(numberText(42, ','), '42');
  assert.equal(numberText(0.1 + 0.2, ','), '0,3');
  assert.equal(numberText(NaN), '');
  assert.equal(numberText(Infinity), '');
});

test('dates: three formats, times kept, other text untouched', () => {
  assert.equal(dateText('2026-12-06', 'dmy'), '06.12.2026');
  assert.equal(dateText('2026-12-06', 'iso'), '2026-12-06');
  assert.equal(dateText('2026-12-06', 'dmy-slash'), '06/12/2026');
  assert.equal(dateText('2026-12-06T09:30:00', 'dmy'), '06.12.2026 09:30');
  assert.equal(dateText('2026-12-06T09:30:15', 'iso'), '2026-12-06 09:30:15');
  assert.equal(dateText('Ara 2026', 'dmy'), 'Ara 2026');
  assert.equal(cellText('2026-12-06', { type: 'date' }, exportOptions()), '06.12.2026');
  assert.equal(cellText('2026-12-06', { type: 'text' }, exportOptions()), '2026-12-06');
  assert.equal(cellText(true, null, exportOptions()), 'Evet');
  assert.equal(cellText(false, null, exportOptions()), 'Hayır');
  assert.equal(cellText(null, null, exportOptions()), '');
});

test('decimal and field separator can never be the same', () => {
  assert.equal(optionsError({ delimiter: ';', decimal: ',' }), null);
  assert.equal(optionsError({ delimiter: ',', decimal: '.' }), null);
  assert.match(optionsError({ delimiter: ',', decimal: ',' }), /aynı olamaz/);
  assert.deepEqual(normalizeOptions({ delimiter: ',', decimal: ',' }, 'delimiter'), { delimiter: ',', decimal: '.', dateFormat: 'dmy', bom: true });
  assert.deepEqual(normalizeOptions({ delimiter: ',', decimal: ',' }, 'decimal'), { delimiter: ';', decimal: ',', dateFormat: 'dmy', bom: true });
  assert.deepEqual(normalizeOptions({ delimiter: ';', decimal: '.' }, 'decimal'), { delimiter: ';', decimal: '.', dateFormat: 'dmy', bom: true });
  assert.throws(() => tableToCSV({ columns: [{ name: 'a' }], rows: [[1.5]] }, { delimiter: ',', decimal: ',' }), /aynı olamaz/);
  assert.throws(() => valuesToCSV([[1.5]], { delimiter: ',', decimal: ',' }), /aynı olamaz/);
  // Unknown values fall back to the defaults.
  assert.deepEqual(exportOptions({ delimiter: '|', decimal: 'x', dateFormat: '?', bom: 0 }), { delimiter: ',', decimal: '.', dateFormat: 'dmy', bom: true });
  // Default (Selomo, 2026-12-06): comma between fields, decimal point.
  assert.deepEqual(exportOptions(), { delimiter: ',', decimal: '.', dateFormat: 'dmy', bom: true });
});

test('file name: dashboard-adi_YYYY-AA-GG.csv', () => {
  const day = new Date(2026, 11, 6, 21, 30);
  assert.equal(exportFileName('Satış Performansı', { date: day }), 'satis-performansi_2026-12-06.csv');
  assert.equal(exportFileName('Satış Performansı', { date: day, part: 'içgörüler' }), 'satis-performansi-icgoruler_2026-12-06.csv');
  assert.equal(exportFileName('İŞ ÖZETİ / Ç1', { date: day, ext: 'json' }), 'is-ozeti-c1_2026-12-06.json');
  assert.equal(exportFileName('', { date: day }), 'dashboard_2026-12-06.csv');
});

// ---------- Data export ----------

test('clean data export: header, numbers in the chosen style, dates; calculated measures left out', async () => {
  const { clean } = await loadCleanSample();
  const { table } = applyDerived(clean, [
    { id: 'd1', kind: 'formula', level: 'row', expr: '[Ciro (TL)] - [Hedef (TL)]', name: 'Sapma' },
    { id: 'd2', kind: 'formula', level: 'group', expr: '[Ciro (TL)] / [Hedef (TL)] * 100', name: 'Gerçekleşme (toplam)' },
  ]);
  const all = exportableColumns(table);
  assert.ok(all.some((c) => c.name === 'Sapma'));
  assert.ok(!all.some((c) => c.name === 'Gerçekleşme (toplam)'), 'group-level measures have no row values');
  const noDerived = exportableColumns(table, { derivedNames: new Set(['Sapma', 'Gerçekleşme (toplam)']), derived: false });
  assert.deepEqual(noDerived.map((c) => c.name), clean.columns.map((c) => c.name));
  const rows = tableRows(table, { columns: all, delimiter: ';', decimal: ',' });
  assert.equal(rows.length, clean.rows.length + 1);
  assert.equal(rows[0][0], 'Tarih');
  assert.equal(rows[1][0], '01.06.2025');
  const ciro = rows[0].indexOf('Ciro (TL)');
  assert.equal(rows[1][ciro], '41864,2');
  assert.equal(rows[1][rows[0].indexOf('Müşteri No')], '133890');
  assert.equal(rows[1][rows[0].indexOf('Sapma')], numberText(41864.2 - 62200, ','));
  const def = tableRows(table, { columns: all });
  assert.equal(def[1][ciro], '41864.2', 'default: decimal point');
});

test('export -> import round trip gives the same values (TR and EN settings)', async () => {
  const { clean } = await loadCleanSample();
  for (const opts of [{ delimiter: ';', decimal: ',', dateFormat: 'dmy' }, { delimiter: ',', decimal: '.', dateFormat: 'iso' }, { delimiter: ';', decimal: ',', dateFormat: 'dmy-slash', bom: false }]) {
    const csv = tableToCSV(clean, opts);
    const raw = await parseText('geri.csv', csv);
    assert.deepEqual(raw.columns, clean.columns.map((c) => c.name));
    assert.equal(raw.rows.length, clean.rows.length);
    const call = directCall();
    const first = await call('profile', { key: 'rt', columns: raw.columns, rows: raw.rows, source: raw.source });
    // Detected again from plain text: the same types, except a percent column
    // written as plain numbers (67,3 without "%"), which the saved
    // configuration pins (see typeFixes).
    const differ = first.columns.filter((c, j) => c.type !== clean.columns[j].type).map((c) => c.name);
    assert.ok(differ.every((n) => clean.columns.find((c) => c.name === n).type === 'percent'), `${differ}`);
    const overrides = Object.fromEntries(clean.columns.map((c, j) => [j, { type: c.type, role: c.role }]));
    const profile = await call('profile', { key: 'rt', columns: raw.columns, rows: raw.rows, source: raw.source, overrides });
    // Cleaning the export with everything off reproduces the clean values.
    const { createPlan, setAllEnabled } = await import('../js/clean/issues.js');
    const report = await call('issues', { key: 'rt', profile });
    const plan = setAllEnabled(createPlan(report), false);
    const convert = report.issues.filter((i) => i.rule === 'convert').map((i) => i.id);
    for (const id of convert) plan.choices[id] = { ...plan.choices[id], enabled: true };
    const back = await call('clean', { key: 'rt', profile, plan });
    for (let i = 0; i < clean.rows.length; i += 97) assert.deepEqual(back.rows[i], clean.rows[i], `row ${i} ${JSON.stringify(opts)}`);
    assert.deepEqual(back.rows.at(-1), clean.rows.at(-1));
  }
});

// ---------- Configuration ----------

test('configuration: no data rows, no report, no cross filter; JSON round trip', async () => {
  const { raw, profile, plan, dashboard } = await sampleDashboard();
  const d = { ...dashboard, filters: { ...dashboard.filters, cross: { column: 'Bölge', value: 'Ege', source: 'w1' } } };
  const config = buildConfig({ dashboard: d, profile, cleanPlan: plan, columns: raw.columns, savedAt: new Date('2026-12-06T18:00:00Z') });
  const json = configToJSON(config);
  assert.ok(json.length < 30_000, `config is small (${json.length} bytes)`);
  for (const key of ['"rows"', '"report"', '"examples"', '"dataKey"', '"validation"', '"stats"']) assert.ok(!json.includes(key), `no ${key}`);
  // No data values: customer numbers and row-level amounts never appear.
  assert.ok(!json.includes('133890'));
  assert.ok(!json.includes('41.864,20') && !json.includes('41864.2'));
  assert.equal(config.dashboard.filters.cross, null);
  assert.equal(config.schemaVersion, CONFIG_SCHEMA);
  assert.deepEqual(config.columns, raw.columns);
  const back = parseConfig(json);
  assert.deepEqual(back, parseConfig(config));
  assert.deepEqual(back.dashboard.widgets, d.widgets);
  assert.deepEqual(back.cleaning, config.cleaning);
  // Cleaning rules by column name, duplicate keys by name.
  assert.ok(back.cleaning.some((r) => r.rule === 'blankColumns' && r.column === null));
  assert.ok(back.cleaning.every((r) => r.column === null || raw.columns.includes(r.column)));
});

test('configuration errors are clear: not JSON, other file, newer schema', () => {
  const err = (input) => {
    try {
      parseConfig(input);
    } catch (e) {
      assert.ok(e instanceof ConfigError);
      return e;
    }
    assert.fail('no error');
  };
  assert.equal(err('{ bozuk').code, 'json');
  assert.equal(err('[1,2]').code, 'kind');
  assert.equal(err(JSON.stringify({ app: 'baska', kind: 'x' })).code, 'kind');
  assert.equal(err(JSON.stringify({ app: 'dashboard-studyo', kind: 'dashboard-config' })).code, 'schema');
  const newer = err(JSON.stringify({ app: 'dashboard-studyo', kind: 'dashboard-config', schemaVersion: 99, dashboard: { template: 'sales', widgets: [] } }));
  assert.equal(newer.code, 'schema-newer');
  assert.match(newer.message, /şema 99/);
  assert.equal(err(JSON.stringify({ app: 'dashboard-studyo', kind: 'dashboard-config', schemaVersion: 1, dashboard: {} })).code, 'dashboard');
  // A BOM at the start (file saved by an editor) is fine.
  const ok = parseConfig(`\uFEFF${JSON.stringify({ app: 'dashboard-studyo', kind: 'dashboard-config', schemaVersion: 1, dashboard: { template: 'sales', widgets: [] } })}`);
  assert.equal(ok.dashboard.template, 'sales');
});

test('applying a saved configuration to the same data rebuilds the same dashboard', async () => {
  const { raw, profile, plan, clean, dashboard } = await sampleDashboard();
  const config = parseConfig(configToJSON(buildConfig({ dashboard, profile, cleanPlan: plan, columns: raw.columns })));
  const out = await applyConfigToTable({ call: directCall(), table: raw, config, key: 'same' });
  assert.deepEqual(out.clean.columns, clean.columns);
  assert.deepEqual(out.clean.rows, clean.rows);
  assert.equal(out.dashboard.dataKey, dataKeyOf(clean));
  const strip = (x) => JSON.parse(JSON.stringify({ ...x, filters: { ...x.filters, cross: null } }));
  assert.deepEqual(strip(out.dashboard), strip(dashboard));
  assert.deepEqual(out.missing.widgets, []);
  assert.deepEqual(out.pinned, []);
});

test('user choices travel: type override, cleaning option, calculated column', async () => {
  const s = await sampleDashboard();
  const call = directCall();
  // The user made "Müşteri No" a category and chose "drop rows" for missing Ciro.
  const j = s.raw.columns.indexOf('Müşteri No');
  const profile = await call('profile', { key: 'u', columns: s.raw.columns, rows: s.raw.rows, source: s.raw.source, overrides: { [j]: { type: 'category', role: 'dimension' } } });
  const { detectIssues, createPlan, updateChoice } = await import('../js/clean/issues.js');
  let plan = createPlan(detectIssues(s.raw, profile));
  const missId = plan.report.issues.find((i) => i.rule === 'missing' && i.columnName === 'Ciro (TL)')?.id;
  assert.ok(missId, 'sample has missing Ciro values');
  plan = updateChoice(plan, missId, { option: 'dropRow', enabled: true });
  const dashboard = { ...s.dashboard, derived: [{ id: 'd1', kind: 'formula', level: 'row', expr: '[Ciro (TL)] - [Hedef (TL)]', name: 'Sapma' }] };
  const config = parseConfig(configToJSON(buildConfig({ dashboard, profile: { ...profile, key: 'u' }, cleanPlan: plan, columns: s.raw.columns })));
  assert.deepEqual(overridesFor(config, s.raw.columns), { [j]: { type: 'category', role: 'dimension' } });
  const out = await applyConfigToTable({ call: directCall(), table: s.raw, config, key: 'u2' });
  assert.equal(out.profile.columns[j].type, 'category');
  const id2 = out.plan.report.issues.find((i) => i.rule === 'missing' && i.columnName === 'Ciro (TL)').id;
  assert.equal(out.plan.choices[id2].option, 'dropRow');
  assert.ok(out.clean.rows.length < s.clean.rows.length);
  assert.deepEqual(out.dashboard.derived, dashboard.derived);
});

test('typeFixes pins a column detected differently in new data', async () => {
  const s = await sampleDashboard();
  const config = buildConfig({ dashboard: s.dashboard, profile: s.profile, cleanPlan: s.plan, columns: s.raw.columns });
  const fake = { columns: s.profile.columns.map((c) => (c.name === 'Adet' ? { ...c, type: 'text', role: 'dimension', override: null } : c)) };
  const fixes = typeFixes(config, fake);
  const j = s.raw.columns.indexOf('Adet');
  assert.deepEqual(Object.keys(fixes), [String(j)]);
  assert.equal(fixes[j].type, s.profile.columns[j].type);
  assert.equal(fixes[j].role, 'measure');
  const prev = planFromConfig(config, s.profile);
  assert.ok(Object.keys(prev.choices).length > 0);
});

// ---------- Column matching ----------

test('column matching: exact, case / Turkish letters, similar; each new column once', () => {
  assert.equal(nameSimilarity('Ciro (TL)', 'ciro tl'), 1);
  assert.equal(nameSimilarity('Bölge', 'BOLGE'), 1);
  assert.ok(nameSimilarity('Ciro (TL)', 'Ciro') >= 0.67);
  assert.ok(nameSimilarity('Bölge', 'Kanal') < 0.67);
  const old = ['Tarih', 'Bölge', 'Ciro (TL)', 'Hedef (TL)', 'Satış Temsilcisi', 'Kanal'];
  const neu = ['tarih', 'BÖLGE', 'Ciro TL', 'Hedef', 'Temsilci', 'Yeni Kolon'];
  const { map, how } = suggestMapping(old, neu);
  assert.deepEqual(map, { Tarih: 'tarih', Bölge: 'BÖLGE', 'Ciro (TL)': 'Ciro TL', 'Hedef (TL)': 'Hedef', 'Satış Temsilcisi': 'Temsilci', Kanal: null });
  assert.equal(how.Tarih, 'name');
  assert.equal(how['Hedef (TL)'], 'similar');
  assert.ok(!isExactMatch(old, neu));
  assert.ok(isExactMatch(['a', 'b'], ['b', 'a', 'c']));
  // Exact names win over similar ones.
  assert.deepEqual(suggestMapping(['Ciro', 'Ciro (TL)'], ['Ciro (TL)', 'Ciro']).map, { Ciro: 'Ciro', 'Ciro (TL)': 'Ciro (TL)' });
  assert.deepEqual(mappingErrors({ a: 'x', b: 'x' }, ['x']).length, 1);
  assert.deepEqual(mappingErrors({ a: 'y' }, ['x']).length, 1);
  assert.deepEqual(mappingErrors({ a: 'x', b: null }, ['x']), []);
});

test('missing columns mark the widgets, filters and calculated columns that use them', async () => {
  const { dashboard, clean } = await sampleDashboard();
  const d = { ...dashboard, derived: [
    { id: 'd1', kind: 'formula', level: 'row', expr: '[Ciro (TL)] - [Hedef (TL)]', name: 'Sapma' },
    { id: 'd2', kind: 'formula', level: 'row', expr: '[Sapma] * 2', name: 'Çift sapma' },
  ] };
  d.widgets = [...d.widgets, { id: 'wx', type: 'bar', title: 'Çift sapma', fields: { x: 'Bölge', y: 'Çift sapma' } }];
  const names = clean.columns.map((c) => c.name);
  assert.deepEqual(missingParts(d, names).widgets, []);
  const without = names.filter((n) => n !== 'Hedef (TL)');
  const m = missingParts(d, without);
  assert.deepEqual(m.derived, ['Sapma', 'Çift sapma']);
  assert.ok(m.columns.includes('Hedef (TL)'));
  assert.ok(!m.columns.includes('Sapma'));
  assert.ok(m.widgets.some((w) => w.id === 'wx'));
  const hedefWidgets = d.widgets.filter((w) => widgetColumns(w).includes('Hedef (TL)')).map((w) => w.id);
  for (const id of hedefWidgets) assert.ok(m.widgets.some((w) => w.id === id));
  const usage = columnUsage(d);
  assert.ok(usage.get('Hedef (TL)').includes('Hesaplanan kolon: Sapma'));
  assert.ok(usage.get('Hedef (TL)').includes('Çift sapma'), 'transitively through Sapma');
  const noTime = missingParts(d, names.filter((n) => n !== 'Tarih'));
  assert.equal(noTime.time, 'Tarih');
});

test('merge: replace renames to the old names; append keeps old rows, pads new columns', () => {
  const base = { columns: ['Tarih', 'Bölge', 'Ciro'], rows: [['01.01.2026', 'Ege', '10'], ['02.01.2026', 'Marmara', '20']], source: { name: 'ocak.csv' } };
  const incoming = { columns: ['BÖLGE', 'tarih', 'Ciro TL', 'Kanal'], rows: [['Ege', '01.02.2026', '30', 'Bayi']], source: { name: 'subat.csv' } };
  const { map } = suggestMapping(base.columns, incoming.columns);
  const rep = mergeTables(base, incoming, map, 'replace');
  assert.deepEqual(rep.columns, ['Tarih', 'Bölge', 'Ciro', 'Kanal']);
  assert.deepEqual(rep.rows, [['01.02.2026', 'Ege', '30', 'Bayi']]);
  assert.deepEqual(rep.stats.extra, ['Kanal']);
  assert.equal(rep.source.name, 'subat.csv');
  const app = mergeTables(base, incoming, map, 'append');
  assert.deepEqual(app.columns, ['Tarih', 'Bölge', 'Ciro', 'Kanal']);
  assert.deepEqual(app.rows, [['01.01.2026', 'Ege', '10', ''], ['02.01.2026', 'Marmara', '20', ''], ['01.02.2026', 'Ege', '30', 'Bayi']]);
  assert.equal(app.stats.totalRows, 3);
  assert.equal(app.source.name, 'ocak.csv + subat.csv');
  // A column the user left unmatched: blank in appended rows, gone when replacing.
  const partial = { ...map, Ciro: null };
  const ap = mergeTables(base, incoming, partial, 'append');
  assert.deepEqual(ap.columns, ['Tarih', 'Bölge', 'Ciro', 'Ciro TL', 'Kanal']);
  assert.deepEqual(ap.rows[2], ['01.02.2026', 'Ege', '', '30', 'Bayi']);
  assert.deepEqual(ap.rows[0], ['01.01.2026', 'Ege', '10', '', '']);
  const rp = mergeTables(base, incoming, partial, 'replace');
  assert.deepEqual(rp.columns, ['Tarih', 'Bölge', 'Ciro TL', 'Kanal']);
  assert.deepEqual(rp.stats.missing, ['Ciro']);
  // Excel date hints follow their columns.
  const xl = mergeTables(base, { ...incoming, source: { name: 'x.xlsx', excelFormats: { dateColumns: [1], percentColumns: [] } } }, map, 'replace');
  assert.deepEqual(xl.source.excelFormats.dateColumns, [0]);
});

test('new month with renamed and missing columns: rules apply, widgets marked', async () => {
  const s = await sampleDashboard();
  const config = buildConfig({ dashboard: s.dashboard, profile: s.profile, cleanPlan: s.plan, columns: s.raw.columns });
  // "Next month": the sample's last 300 rows, Bölge -> BÖLGE, Hedef (TL) dropped.
  const keep = s.raw.columns.filter((c) => c !== 'Hedef (TL)');
  const incoming = {
    columns: keep.map((c) => (c === 'Bölge' ? 'BÖLGE' : c)),
    rows: s.raw.rows.slice(-300).map((r) => keep.map((c) => r[s.raw.columns.indexOf(c)])),
    source: { name: 'aralik.csv' },
  };
  const { map } = suggestMapping(s.raw.columns, incoming.columns);
  assert.equal(map['Bölge'], 'BÖLGE');
  assert.equal(map['Hedef (TL)'], null);
  const merged = mergeTables(s.raw, incoming, map, 'replace');
  const out = await applyConfigToTable({ call: directCall(), table: merged, config, key: 'm' });
  assert.ok(out.clean.rows.length > 250 && out.clean.rows.length <= 300);
  assert.ok(out.missing.columns.includes('Hedef (TL)'));
  assert.ok(out.missing.widgets.length > 0);
  assert.ok(out.dashboard.widgets.length === s.dashboard.widgets.length, 'widgets are kept and marked, not deleted');
  // Same types as before for every column still there.
  for (const c of out.profile.columns) assert.equal(c.type, s.profile.columns.find((x) => x.name === c.name).type, c.name);
  // Appending the same rows again: the duplicate rule removes them.
  const app = mergeTables(s.raw, { ...incoming, columns: s.raw.columns, rows: s.raw.rows.slice(-300) }, suggestMapping(s.raw.columns, s.raw.columns).map, 'append');
  const out2 = await applyConfigToTable({ call: directCall(), table: app, config, key: 'a' });
  assert.equal(out2.clean.rows.length, s.clean.rows.length, 'appended copies are duplicates');
  assert.ok(out2.coverage.kept > 0);
});

// ---------- Saved dashboards ----------

function fakeStorage({ failWrites = false, failAll = false } = {}) {
  const m = new Map();
  return {
    getItem(k) {
      if (failAll) throw new Error('SecurityError');
      return m.has(k) ? m.get(k) : null;
    },
    setItem(k, v) {
      if (failAll) throw new Error('SecurityError');
      if (failWrites) {
        const e = new Error('The quota has been exceeded.');
        e.name = 'QuotaExceededError';
        throw e;
      }
      m.set(k, String(v));
    },
    removeItem(k) {
      if (failAll) throw new Error('SecurityError');
      m.delete(k);
    },
    dump: () => m,
  };
}

test('saved dashboards: put, list (newest first), rename, delete; storage errors never throw', async () => {
  const s = await sampleDashboard();
  const config = buildConfig({ dashboard: s.dashboard, profile: s.profile, cleanPlan: s.plan, columns: s.raw.columns });
  const storage = fakeStorage();
  const saved = createSavedStore(storage);
  assert.equal(saved.persistent, true);
  assert.ok(saved.put({ ...config, id: 'a', name: 'Birinci' }, { now: new Date('2026-12-01') }));
  assert.ok(saved.put({ ...config, id: 'b', name: 'İkinci' }, { now: new Date('2026-12-02') }));
  assert.deepEqual(saved.list().map((x) => x.id), ['b', 'a']);
  assert.ok(saved.put({ ...config, id: 'a', name: 'Birinci' }, { now: new Date('2026-12-03') }));
  assert.deepEqual(saved.list().map((x) => x.id), ['a', 'b']);
  assert.ok(saved.rename('a', '  Aralık raporu  '));
  assert.equal(saved.get('a').name, 'Aralık raporu');
  assert.equal(saved.get('a').config.name, 'Aralık raporu');
  assert.equal(saved.rename('a', '   '), false);
  assert.ok(saved.remove('b'));
  assert.equal(saved.remove('b'), false);
  assert.deepEqual(saved.list().map((x) => x.id), ['a']);
  // Stored text has no data rows either.
  assert.ok(!storage.dump().get(STORAGE_KEY).includes('133890'));
  // Corrupt storage: an empty list, not an exception.
  storage.setItem(STORAGE_KEY, '{bozuk');
  assert.deepEqual(saved.list(), []);

  // Quota full: put returns null and explains.
  const full = createSavedStore(fakeStorage({ failWrites: true }));
  assert.equal(full.put({ ...config, id: 'c' }), null);
  assert.match(full.lastError, /dolu/);

  // Safari private mode: storage throws on every access -> memory only.
  assert.equal(probeStorage(() => fakeStorage({ failAll: true })), null);
  assert.equal(probeStorage(() => { throw new Error('SecurityError'); }), null);
  const mem = createSavedStore(probeStorage(() => fakeStorage({ failAll: true })));
  assert.equal(mem.persistent, false);
  assert.ok(mem.put({ ...config, id: 'm', name: 'Bellek' }));
  assert.equal(mem.list().length, 1);
  // A store built on a throwing object still never throws.
  const broken = createSavedStore(fakeStorage({ failAll: true }));
  assert.deepEqual(broken.list(), []);
  assert.equal(broken.put({ ...config, id: 'x' }), null);
  assert.equal(broken.remove('x'), false);
});

// ---------- Offline snapshot ----------

test('snapshot: self-contained, escaped, warns that it holds data', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const html = snapshotHTML({
    title: 'Satış <script>alert(1)</script>',
    theme: 'dark',
    css: ':root{--bg:#000} </style><script>x</script>',
    meta: [['Veri', 'ocak.csv']],
    filters: ['Bölge: Ege'],
    cards: [
      { type: 'bar', title: 'Bölgeler', hint: 'Ciro (toplam)', kind: 'image', src: png, alt: 'Ege en yüksek', data: { header: ['Bölge', 'Ciro'], rows: [['Ege', '1.234,5']], numeric: [false, true] } },
      { type: 'bar', title: 'Kötü', kind: 'image', src: 'https://evil.example/x.png' },
      { type: 'kpi', title: 'KPI', kind: 'html', html: '<div class="kpi">12</div>' },
    ],
    data: { header: ['A'], rows: [['<b>x</b>']], total: 1 },
    csv: '\uFEFFA\r\nx\r\n',
    csvName: 'satis_2026-12-06.csv',
  });
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.match(html, /Bu dosya veri içerir/);
  assert.ok(!html.includes('<script'), 'no script element at all');
  assert.ok(!/(?:src|href)="https?:/.test(html), 'no external URL');
  assert.ok(!html.includes('evil.example'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(html.includes(png));
  assert.ok(html.includes('data:text/csv;charset=utf-8,'));
  assert.ok(html.includes('data-theme="dark"'));
  assert.equal(escapeHTML(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
});

test('sample file stays the reference: export of the sample matches satis_ornek_temiz.csv values', async () => {
  const { clean } = await loadCleanSample();
  const ref = readFileSync(new URL('../sample-data/satis_ornek_temiz.csv', import.meta.url), 'utf8');
  const refRows = splitDelimited(ref.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\n$/, ''), ',');
  const ours = tableRows(clean, { delimiter: ',', decimal: '.', dateFormat: 'iso' });
  assert.deepEqual(ours[0], refRows[0]);
  for (let i = 1; i < refRows.length; i += 211) assert.deepEqual(ours[i], refRows[i], `row ${i}`);
});
