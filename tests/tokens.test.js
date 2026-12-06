// WCAG AA text contrast for every theme in css/tokens.css.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../css/tokens.css', import.meta.url), 'utf8');
const THEMES = ['light', 'navy', 'graphite', 'petrol', 'dark', 'oled'];

function themeVars(id) {
  const block = css.match(new RegExp(`\\[data-theme="${id}"\\]\\s*\\{([^}]*)\\}`));
  assert.ok(block, `theme ${id} not found`);
  return Object.fromEntries([...block[1].matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// [foreground, background] pairs that carry text in the UI.
const PAIRS = [
  ['t1', 'bg'], ['t1', 'surface'], ['t2', 'surface'], ['t2', 'bg'],
  ['title', 'surface'], ['accentInk', 'surface'], ['accentT', 'accentInk'],
  ['up', 'surface'], ['dn', 'surface'],
  ['hdrT', 'hdr'], ['hdrM', 'hdr'], ['tagT', 'tagBg'], ['t1', 'insBg'], ['tipT', 'tipBg'],
];

test('contrast helper matches known values', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

for (const id of THEMES) {
  test(`theme "${id}": text pairs reach WCAG AA (4.5:1)`, () => {
    const v = themeVars(id);
    for (const [fg, bg] of PAIRS) {
      assert.ok(v[fg] && v[bg], `${id}: --${fg} or --${bg} missing`);
      const ratio = contrast(v[fg], v[bg]);
      assert.ok(ratio >= 4.5, `${id}: --${fg} on --${bg} is ${ratio.toFixed(2)}:1`);
    }
    // Non-text UI parts (focus ring, borders) need 3:1 (WCAG 1.4.11).
    assert.ok(contrast(v.accent, v.surface) >= 3, `${id}: --accent on --surface below 3:1`);
  });
}
