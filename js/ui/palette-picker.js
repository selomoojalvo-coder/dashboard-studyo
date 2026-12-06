// Palette picker: built-in palettes with swatches, a base-colour picker for a
// derived palette with a contrast check, and the link to the dashboard
// configuration (store.dashboard.palette). Any change repaints every chart.

import { PALETTES, resolvePalette, checkBaseColor, isHex, contrastRatio } from '../charts/palettes.js?v=11.0';
import { setPaletteConfig } from '../charts/registry.js?v=11.0';
import { themeColors } from '../charts/common.js?v=11.0';
import { currentTheme } from './theme.js?v=11.0';
import { formatNumber } from '../locale/numbers.js?v=11.0';
import { el } from './dom.js?v=11.0';

const KEY = 'dashboard-studyo.palette';
export const SCHEMA_VERSION = 1;

export function readSavedPalette() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v.id === 'string' ? v : null;
  } catch {
    return null;
  }
}

function savePalette(config) {
  try {
    localStorage.setItem(KEY, JSON.stringify(config));
  } catch {
    /* storage can be blocked */
  }
}

// Keeps store.dashboard.palette / .theme and the charts in step.
export function bindPaletteToStore(store) {
  const apply = (d) => setPaletteConfig(d?.palette ?? { id: 'theme' });
  store.subscribe('dashboard', apply);
  const d = store.get('dashboard');
  const palette = d?.palette ?? readSavedPalette() ?? { id: 'theme' };
  store.set('dashboard', { schemaVersion: SCHEMA_VERSION, ...(d ?? {}), theme: currentTheme(), palette });
  document.addEventListener('themechange', (e) => {
    store.set('dashboard', { ...(store.get('dashboard') ?? { schemaVersion: SCHEMA_VERSION }), theme: e.detail.theme });
  });
}

export function setPalette(store, palette) {
  savePalette(palette);
  store.set('dashboard', { ...(store.get('dashboard') ?? { schemaVersion: SCHEMA_VERSION }), palette });
}

const ratioText = (r) => `${formatNumber(r, { maxDigits: 1 })}:1`;

function swatches(colors) {
  return el('span', { class: 'swatches', 'aria-hidden': 'true' }, colors.map((c) => el('span', { class: 'sw', style: `background:${c}` })));
}

export function mountPalettePicker(host, store) {
  const name = `palette-${Math.random().toString(36).slice(2, 8)}`;
  const list = el('div', { class: 'palette-list', role: 'radiogroup', 'aria-label': 'Renk paleti' });
  const colorInput = el('input', { type: 'color', id: `${name}-color`, value: '#1c5cab', 'aria-describedby': `${name}-check` });
  const hexInput = el('input', { type: 'text', inputmode: 'text', maxlength: '7', size: '8', value: '#1c5cab', 'aria-label': 'Ana renk (onaltılık kod)', spellcheck: 'false', autocomplete: 'off' });
  const check = el('div', { class: 'contrast-check', id: `${name}-check`, role: 'status', 'aria-live': 'polite' });
  const customBox = el('div', { class: 'custom-color' }, [
    el('label', { for: `${name}-color`, text: 'Ana renk' }),
    el('div', { class: 'color-row' }, [colorInput, hexInput]),
    check,
  ]);
  const scales = el('div', { class: 'scales' });
  host.replaceChildren(el('div', { class: 'palette-picker' }, [list, customBox, scales]));

  const current = () => store.get('dashboard')?.palette ?? { id: 'theme' };

  function choose(palette) {
    setPalette(store, palette);
  }

  function render() {
    const cfg = current();
    const theme = themeColors();
    const base = isHex(cfg.base) ? cfg.base : colorInput.value;
    const hadFocus = list.contains(document.activeElement);
    list.replaceChildren(...PALETTES.map((p) => {
      const resolved = resolvePalette(p.id === 'custom' ? { id: 'custom', base } : { id: p.id }, theme.id, theme.surface);
      const input = el('input', { type: 'radio', name, value: p.id, checked: cfg.id === p.id });
      input.addEventListener('change', () => choose(p.id === 'custom' ? { id: 'custom', base } : { id: p.id }));
      const pass = resolved.check;
      return el('label', { class: `palette-opt${cfg.id === p.id ? ' on' : ''}` }, [
        input,
        el('span', { class: 'po-text' }, [
          el('b', { text: p.label }),
          el('small', { text: `${p.hint} · ${pass.passing}/${pass.total} renk zemine karşı ≥ 3:1` }),
        ]),
        swatches(resolved.cat),
      ]);
    }));
    if (hadFocus) list.querySelector('input:checked')?.focus(); // keep keyboard focus after repaint

    customBox.hidden = cfg.id !== 'custom';
    if (cfg.id === 'custom') {
      colorInput.value = base;
      if (document.activeElement !== hexInput) hexInput.value = base;
      const c = checkBaseColor(base, theme.surface);
      const items = [
        el('p', { class: c.graphicOk ? 'ok' : 'warn' }, [
          el('span', { 'aria-hidden': 'true', text: c.graphicOk ? '✓ ' : '! ' }),
          `Zemine karşı kontrast ${ratioText(c.ratio)}: ${c.graphicOk ? 'grafik öğeleri için yeterli (≥ 3:1)' : 'grafik öğeleri için yetersiz (en az 3:1 gerekir)'}${c.textOk ? ', metin için de yeterli (≥ 4,5:1).' : '.'}`,
        ]),
      ];
      if (c.suggestion) {
        items.push(el('button', { type: 'button', class: 'btn', onclick: () => choose({ id: 'custom', base: c.suggestion }) }, [
          el('span', { class: 'sw', style: `background:${c.suggestion}`, 'aria-hidden': 'true' }),
          `Okunabilir tonu kullan (${c.suggestion}, ${ratioText(contrastRatio(c.suggestion, theme.surface))})`,
        ]));
      }
      check.replaceChildren(...items);
    }

    const r = resolvePalette(cfg, theme.id, theme.surface);
    scales.replaceChildren(
      el('div', { class: 'scale' }, [el('span', { text: 'Ardışık (ısı haritası)' }), el('span', { class: 'bar', style: `background:linear-gradient(90deg,${r.ramp.join(',')})` })]),
      el('div', { class: 'scale' }, [el('span', { text: 'Iraksak (negatif / pozitif)' }), el('span', { class: 'bar', style: `background:linear-gradient(90deg,${r.diverging.join(',')})` })]),
    );
  }

  colorInput.addEventListener('input', () => {
    hexInput.value = colorInput.value;
    choose({ id: 'custom', base: colorInput.value });
  });
  hexInput.addEventListener('input', () => {
    const v = hexInput.value.trim();
    const hex = v.startsWith('#') ? v : `#${v}`;
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) choose({ id: 'custom', base: hex.toLowerCase() });
  });

  store.subscribe('dashboard', render);
  document.addEventListener('themechange', render);
  render();
}
