// Chart registry (step 6): chart types, shared options, theme/palette bridge.
// Owns the ECharts import.
import { LIBS } from '../core/cdn.js?v=4.0';

export async function loadECharts() {
  return import(LIBS.echarts.url);
}

// TODO(step 6): register chart types, build ECharts themes from the palettes.
