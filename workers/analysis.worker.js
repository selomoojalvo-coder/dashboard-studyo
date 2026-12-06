// Module worker for heavy work: parsing, profiling, cleaning, analysis.
// Started with new Worker(url, { type: 'module' }); imports pure modules from js/.
// PapaParse and SheetJS are loaded here (lazily, from the pinned CDN URLs) by io/loader.js.
import { createDispatcher, handlers } from '../js/core/worker-protocol.js';
import { parseFile, loadPapaParse, loadSheetJS } from '../js/io/loader.js';

const dispatch = createDispatcher({
  ...handlers,
  // payload: { name, bytes: ArrayBuffer, sheet? }
  parse: (payload, { progress }) => parseFile(payload, { progress, getPapa: loadPapaParse, getXLSX: loadSheetJS }),
});

self.onmessage = (event) => {
  dispatch(event.data, (message) => self.postMessage(message));
};
