// Module worker for heavy work: parsing, profiling, cleaning, analysis.
// Started with new Worker(url, { type: 'module' }); imports pure modules from js/.
// PapaParse and SheetJS are loaded here (lazily, from the pinned CDN URLs) by io/loader.js.
import { createDispatcher, handlers } from '../js/core/worker-protocol.js?v=4.0';
import { parseFile, loadPapaParse, loadSheetJS } from '../js/io/loader.js?v=4.0';
import { createProfileHandlers } from '../js/profile/profiler.js?v=4.0';

const dispatch = createDispatcher({
  ...handlers,
  // payload: { name, bytes: ArrayBuffer, sheet? }
  parse: (payload, { progress }) => parseFile(payload, { progress, getPapa: loadPapaParse, getXLSX: loadSheetJS }),
  // profile: { key, columns, rows, source, overrides? } -> profile
  // profileColumn: { key, index, override } -> column profile (needs a prior profile call)
  ...createProfileHandlers(),
});

self.onmessage = (event) => {
  dispatch(event.data, (message) => self.postMessage(message));
};
