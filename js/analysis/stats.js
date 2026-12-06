// Statistics for the analyses: mean, median, MAD, quartiles, least-squares
// line, moving average and the robust z-score. Pure module: no DOM, no store.

import { quantileSorted } from '../profile/stats.js?v=10.0';

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// Scale that makes the MAD comparable to a standard deviation for normal data.
export const MAD_SCALE = 1.4826;
// Same for the mean absolute deviation (used when the MAD is 0).
export const MEAN_AD_SCALE = 1.253314;

export function mean(values) {
  let s = 0;
  let n = 0;
  for (const v of values) if (isNum(v)) { s += v; n++; }
  return n ? s / n : null;
}

export function sum(values) {
  let s = 0;
  for (const v of values) if (isNum(v)) s += v;
  return s;
}

export function median(values) {
  const nums = values.filter(isNum).sort((a, b) => a - b);
  return nums.length ? quantileSorted(nums, 0.5) : null;
}

// Quartiles with linear interpolation (Excel QUARTILE.INC).
export function quartiles(values) {
  const nums = values.filter(isNum).sort((a, b) => a - b);
  if (!nums.length) return null;
  const q1 = quantileSorted(nums, 0.25);
  const q3 = quantileSorted(nums, 0.75);
  return { q1, median: quantileSorted(nums, 0.5), q3, iqr: q3 - q1, n: nums.length };
}

// Median absolute deviation around `center` (default: the median).
export function mad(values, center = median(values)) {
  if (center === null) return null;
  return median(values.filter(isNum).map((v) => Math.abs(v - center)));
}

// Least squares line through (x, y) points; x defaults to 0, 1, 2 …
// Points with a missing y are skipped. Returns { slope, intercept, r2, n } or
// null with fewer than 2 points. A perfectly flat line has r2 = 0 (no trend).
export function linearRegression(ys, xs = null) {
  const pts = [];
  ys.forEach((y, i) => {
    const x = xs ? xs[i] : i;
    if (isNum(y) && isNum(x)) pts.push([x, y]);
  });
  const n = pts.length;
  if (n < 2) return null;
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of pts) {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * (y - my);
    syy += (y - my) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r2 = syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  return { slope, intercept, r2, n, meanY: my };
}

// Trailing moving average; null until `window` values exist (missing values
// inside the window are skipped).
export function movingAverage(values, window = 3) {
  const w = Math.max(1, Math.floor(window));
  return values.map((_, i) => {
    if (i < w - 1) return null;
    const slice = values.slice(i - w + 1, i + 1).filter(isNum);
    return slice.length ? slice.reduce((a, b) => a + b, 0) / slice.length : null;
  });
}

// Expected value of each point: the median of the points around it (up to
// `half` on each side), the point itself left out. A point far from its
// neighbours stands out; one spike does not move the expectation of the others.
export function neighbourMedians(values, half = 3) {
  return values.map((_, i) => {
    const around = [];
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
      if (j !== i && isNum(values[j])) around.push(values[j]);
    }
    return around.length ? median(around) : null;
  });
}

// Robust z-scores of a series against its neighbour medians:
//   z = (x − expected) / (1,4826 × MAD of the residuals)
// When more than half of the residuals are 0 (MAD = 0), the scale falls back
// to 1,2533 × mean absolute residual. Returns { expected, residuals, scale, z,
// scaleMethod } (z null where it cannot be computed).
export function robustScores(values, half = 3) {
  const expected = neighbourMedians(values, half);
  const residuals = values.map((v, i) => (isNum(v) && isNum(expected[i]) ? v - expected[i] : null));
  const abs = residuals.filter(isNum).map(Math.abs);
  let scale = abs.length ? MAD_SCALE * median(abs) : 0;
  let scaleMethod = 'mad';
  if (!(scale > 0) && abs.length) {
    scale = MEAN_AD_SCALE * mean(abs);
    scaleMethod = 'meanAD';
  }
  const z = residuals.map((r) => (isNum(r) && scale > 0 ? r / scale : null));
  return { expected, residuals, scale, z, scaleMethod };
}

// Percent change (b − a) / |a| × 100; null when a is 0 or missing.
export function pctChange(from, to) {
  if (!isNum(from) || !isNum(to) || from === 0) return null;
  return ((to - from) / Math.abs(from)) * 100;
}
