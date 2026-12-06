// Colour palettes and colour maths. Pure module: no DOM.
//
// A palette has `cat` (8 categorical colours). Sequential (`ramp`) and
// diverging scales are built from colours, so they follow the palette and the
// theme. "Diğer" (other) is always a neutral grey, never a palette colour.
// css/tokens.css keeps the UI colours; the theme palette below repeats the
// demo's categorical colours (CLAUDE.md §6) for ECharts.

// ---------- Colour maths ----------

export function parseHex(hex) {
  let h = String(hex ?? '').trim().replace(/^#/, '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

export function toHex([r, g, b]) {
  const c = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export const isHex = (v) => parseHex(v) !== null;

const lin = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const unlin = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function luminance(hex) {
  const [r, g, b] = parseHex(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG contrast ratio (1..21).
export function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// OKLCH (perceptual) <-> hex. L 0..1, C ~0..0.37, H degrees.
export function hexToOklch(hex) {
  const [r, g, b] = parseHex(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: H };
}

function oklchToRgb({ l, c, h }) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

const inGamut = (rgb) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

// Reduces chroma until the colour fits in sRGB, so hue and lightness hold.
export function oklchToHex({ l, c, h }) {
  let lo = 0;
  let hi = c;
  let rgb = oklchToRgb({ l, c, h });
  if (!inGamut(rgb)) {
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToRgb({ l, c: mid, h }))) lo = mid;
      else hi = mid;
    }
    rgb = oklchToRgb({ l, c: lo, h });
  }
  return toHex(rgb.map((v) => unlin(Math.min(1, Math.max(0, v)))));
}

export function mix(a, b, t) {
  const x = parseHex(a);
  const y = parseHex(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}

// Moves a colour's lightness (OKLCH) until it reaches `min` contrast on `bg`.
// Returns the colour unchanged when it already does.
export function ensureContrast(hex, bg, min = 3) {
  if (contrastRatio(hex, bg) >= min) return hex.toLowerCase();
  const o = hexToOklch(hex);
  const darker = luminance(bg) > 0.18;
  for (let step = 1; step <= 100; step++) {
    const l = darker ? o.l - step * 0.01 : o.l + step * 0.01;
    if (l <= 0 || l >= 1) break;
    const candidate = oklchToHex({ ...o, l });
    if (contrastRatio(candidate, bg) >= min) return candidate;
  }
  return darker ? '#000000' : '#ffffff';
}

// ---------- Built-in palettes ----------

// Theme palettes: the demo's categorical colours per theme (CLAUDE.md §6) plus
// dark and OLED variants, lighter so that they stand out on a dark surface.
export const THEME_CAT = Object.freeze({
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
  navy: ['#2f5fa7', '#c9902a', '#7a5cc4', '#6f9a2e', '#b0477c', '#e0a526', '#5b8fd1', '#c2410c'],
  graphite: ['#e8711c', '#3f7fb8', '#c99a12', '#9a6fd0', '#6b9e3a', '#5c7cfa', '#d1495b', '#3d8fd1'],
  petrol: ['#008aa6', '#d08a2e', '#3f6fb5', '#c79a1e', '#8a63b8', '#5f9a3c', '#9a6fd0', '#2e9e6e'],
  dark: ['#5aa2ff', '#ff8a4c', '#34d399', '#fbbf24', '#f472b6', '#a3e635', '#a78bfa', '#f87171'],
  oled: ['#6cb2ff', '#ff9a5c', '#3ee0a6', '#ffcc33', '#ff85c4', '#b4f04a', '#b9a0ff', '#ff8080'],
});

// Sequential ramps (light -> dark on light themes) per theme (CLAUDE.md §6).
export const THEME_RAMP = Object.freeze({
  light: ['#86b6ef', '#5f9ae3', '#3a7bcf', '#235fae', '#104281'],
  navy: ['#7f9fd0', '#5f84bf', '#4269a6', '#2c4f86', '#1d3766'],
  graphite: ['#f2a66a', '#e0823c', '#c4621c', '#994a10', '#6e3008'],
  petrol: ['#7cc7d6', '#45aabf', '#1a8ca4', '#006d83', '#004f60'],
  dark: ['#1d3a5f', '#25548c', '#3271bd', '#5a9cf0', '#a9cdff'],
  oled: ['#16304f', '#1f4c85', '#2d6fc2', '#5aa2ff', '#b3d4ff'],
});

export const OTHER_GREY = Object.freeze({ light: '#b5b8bd', dark: '#6b7280' });

export const PALETTES = Object.freeze([
  { id: 'theme', label: 'Tema paleti', hint: 'Seçili temanın kendi renkleri' },
  {
    id: 'okabe-ito',
    label: 'Okabe-Ito (renk körü dostu)',
    hint: 'Renk körlüğünün yaygın türlerinde ayırt edilebilir 8 renk',
    // Okabe & Ito (2008); black replaced by grey so it shows on dark themes.
    cat: ['#e69f00', '#56b4e9', '#009e73', '#f0e442', '#0072b2', '#d55e00', '#cc79a7', '#999999'],
  },
  { id: 'corporate', label: 'Kurumsal', hint: 'Sakin mavi ve gri tonları', cat: ['#1f4e79', '#4f81bd', '#8eb4e3', '#7f7f7f', '#2e75b6', '#a5a5a5', '#203864', '#5b9bd5'] },
  { id: 'vivid', label: 'Canlı', hint: 'Yüksek doygunluk, belirgin ayrım', cat: ['#0b84f3', '#ff5a36', '#00b37e', '#ffb400', '#a442f5', '#ff2e93', '#00c2d1', '#7a5c00'] },
  { id: 'pastel', label: 'Pastel', hint: 'Yumuşak tonlar; koyu temada daha iyi', cat: ['#8fb8ed', '#f4a988', '#93d3b4', '#f6d27a', '#c6a6e6', '#f2a3c3', '#9ed8e2', '#c9c18a'] },
  { id: 'earth', label: 'Toprak', hint: 'Sıcak, doğal tonlar', cat: ['#8c510a', '#bf812d', '#5a7d2a', '#c7a14a', '#7b3f2b', '#3f6e5c', '#a35d3c', '#6d6046'] },
  { id: 'ocean', label: 'Okyanus', hint: 'Mavi, camgöbeği ve yeşil tonları', cat: ['#03658c', '#0a9396', '#2fb5c9', '#005f73', '#94d2bd', '#3a86ff', '#1b998b', '#56cfe1'] },
  { id: 'custom', label: 'Kendi rengim', hint: 'Seçtiğin ana renkten türetilir' },
]);

export const paletteById = (id) => PALETTES.find((p) => p.id === id) ?? PALETTES[0];

// Diverging scale ends (purple-orange, readable for colour-blind viewers).
export const DIVERGING = Object.freeze({ neg: '#b35806', pos: '#542788' });

// ---------- Derivation ----------

// Eight categorical colours from one base colour: the base first, then hues
// spread around the OKLCH wheel at a fixed lightness and chroma so that they
// look equally strong. Lightness follows the background (darker colours on a
// light surface, lighter on a dark one).
export function derivePalette(base, { background = '#ffffff', count = 8 } = {}) {
  const o = hexToOklch(base);
  const dark = luminance(background) < 0.18;
  const l = dark ? Math.max(o.l, 0.72) : Math.min(Math.max(o.l, 0.5), 0.62);
  const c = Math.max(0.09, Math.min(o.c, 0.17));
  // Hue offsets chosen to avoid neighbours that look alike.
  const offsets = [0, 150, 60, 210, 300, 30, 255, 105, 180, 330, 80];
  const colors = [base.toLowerCase()];
  for (let i = 1; i < count; i++) {
    const h = (o.h + offsets[i % offsets.length]) % 360;
    colors.push(oklchToHex({ l: i % 2 ? l : l + (dark ? -0.08 : 0.08), c, h }));
  }
  return colors;
}

// Contrast check for graphic elements (WCAG 1.4.11 asks 3:1 against the
// adjacent colour) and the base used as text (4.5:1).
export function checkPalette(colors, background) {
  const items = colors.map((color) => {
    const ratio = contrastRatio(color, background);
    return { color, ratio, ok: ratio >= 3 };
  });
  return { items, passing: items.filter((i) => i.ok).length, total: items.length };
}

export function checkBaseColor(base, background) {
  const ratio = contrastRatio(base, background);
  return {
    ratio,
    graphicOk: ratio >= 3,
    textOk: ratio >= 4.5,
    // A readable tone of the same hue, suggested when the base is too weak.
    suggestion: ratio >= 3 ? null : ensureContrast(base, background, 3),
    textSuggestion: ratio >= 4.5 ? null : ensureContrast(base, background, 4.5),
  };
}

// Sequential scale from a colour: light tint -> colour -> deep shade
// (reversed on dark backgrounds, so strong values stay the most visible).
export function rampFrom(color, { background = '#ffffff', steps = 5 } = {}) {
  const o = hexToOklch(color);
  const dark = luminance(background) < 0.18;
  const lo = dark ? 0.3 : 0.9;
  const hi = dark ? 0.88 : 0.32;
  return Array.from({ length: steps }, (_, i) => {
    const t = steps === 1 ? 1 : i / (steps - 1);
    return oklchToHex({ l: lo + (hi - lo) * t, c: o.c * (0.35 + 0.65 * t), h: o.h });
  });
}

// Diverging scale: negative end -> neutral (the surface colour) -> positive end.
export function divergingScale({ neg = DIVERGING.neg, pos = DIVERGING.pos, mid = '#f7f7f7', steps = 7 } = {}) {
  const half = (steps - 1) / 2;
  return Array.from({ length: steps }, (_, i) => (i < half ? mix(neg, mid, i / half) : mix(mid, pos, (i - half) / half)));
}

const DARK_THEMES = new Set(['dark', 'oled']);
export const isDarkTheme = (themeId) => DARK_THEMES.has(themeId);

// Resolves the colours a chart uses, from the dashboard configuration.
//   config: { id, base } (dashboard.palette); themeId; background: surface colour
export function resolvePalette(config = {}, themeId = 'light', background = '#ffffff') {
  const theme = THEME_CAT[themeId] ? themeId : 'light';
  const dark = isDarkTheme(theme);
  const def = paletteById(config.id);
  let cat;
  if (def.id === 'custom' && isHex(config.base)) cat = derivePalette(config.base, { background });
  else if (def.cat) cat = [...def.cat];
  else cat = [...THEME_CAT[theme]];
  const ramp = def.id === 'theme' || (def.id === 'custom' && !isHex(config.base)) ? [...THEME_RAMP[theme]] : rampFrom(cat[0], { background });
  return {
    id: def.id,
    cat,
    ramp,
    diverging: divergingScale({ neg: dark ? '#f1a340' : DIVERGING.neg, pos: dark ? '#b4a7f5' : DIVERGING.pos, mid: dark ? mix(background, '#888888', 0.25) : '#f4f4f4' }),
    other: dark ? OTHER_GREY.dark : OTHER_GREY.light,
    check: checkPalette(cat, background),
  };
}

// Colour for the n-th series; "Diğer" always gets the neutral grey.
export function seriesColor(palette, index, { other = false } = {}) {
  if (other) return palette.other;
  return palette.cat[index % palette.cat.length];
}
