// Module worker for heavy work: parsing, profiling, cleaning, analysis.
// Started with new Worker(url, { type: 'module' }); imports pure modules from js/.
// PapaParse and SheetJS are loaded here (lazily, from the pinned CDN URLs) by io/loader.js.
import { createDispatcher, handlers } from '../js/core/worker-protocol.js?v=10.1';
import { parseFile, loadPapaParse, loadSheetJS } from '../js/io/loader.js?v=10.1';
import { createProfileHandlers } from '../js/profile/profiler.js?v=10.1';
import { createCleanHandlers } from '../js/clean/cleaner.js?v=10.1';
import { createAnalysisHandlers } from '../js/analysis/engine.js?v=10.1';

// The profile and clean handlers share the last table sent to the worker.
const shared = {};

const dispatch = createDispatcher({
  ...handlers,
  // payload: { name, bytes: ArrayBuffer, sheet? }
  parse: (payload, { progress }) => parseFile(payload, { progress, getPapa: loadPapaParse, getXLSX: loadSheetJS }),
  // profile: { key, columns, rows, source, overrides? } -> profile
  // profileColumn: { key, index, override } -> column profile (needs a prior profile call)
  ...createProfileHandlers(shared),
  // issues: { key, profile } -> report; duplicates: { key, profile, report, columns } -> report
  // clean: { key, profile, plan } -> clean data (each may carry table when the worker lost it)
  ...createCleanHandlers(shared),
  // analysisTable: { key, clean, derived, quality } -> { key, rows } (once per data change)
  // analyze: { key, filters, timeColumn, config } -> summary, trend and anomaly insights
  ...createAnalysisHandlers(shared),
});

self.onmessage = (event) => {
  dispatch(event.data, (message) => self.postMessage(message));
};
