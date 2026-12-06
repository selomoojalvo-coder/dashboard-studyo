// Module worker for heavy work: parsing, profiling, cleaning, analysis.
// Started with new Worker(url, { type: 'module' }); imports pure modules from js/.
import { createDispatcher, handlers } from '../js/core/worker-protocol.js';

const dispatch = createDispatcher(handlers);

self.onmessage = (event) => {
  dispatch(event.data, (message) => self.postMessage(message));
};
