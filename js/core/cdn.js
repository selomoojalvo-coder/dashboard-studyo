// Pinned CDN libraries (see CLAUDE.md §2). Only URLs live here; each library
// is imported by the module that owns it:
//   io/loader.js -> PapaParse, SheetJS   charts/registry.js -> ECharts   ui/dnd.js -> SortableJS
// Versions checked on 2026-12-06.

export const LIBS = Object.freeze({
  echarts: Object.freeze({
    name: 'ECharts',
    version: '6.1.0',
    url: 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.esm.min.js',
  }),
  papaparse: Object.freeze({
    name: 'PapaParse',
    version: '5.7.1',
    // jsDelivr's ES module build of the pinned npm release
    url: 'https://cdn.jsdelivr.net/npm/papaparse@5.7.1/+esm',
  }),
  sheetjs: Object.freeze({
    name: 'SheetJS',
    version: '0.20.3',
    // Official SheetJS CDN only (the old npm "xlsx" package is not used)
    url: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs',
  }),
  sortable: Object.freeze({
    name: 'SortableJS',
    version: '1.15.7',
    url: 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.7/modular/sortable.esm.js',
  }),
});

// Normalise a dynamically imported module: UMD-style builds expose `default`.
export function moduleExport(mod) {
  return mod?.default ?? mod;
}
