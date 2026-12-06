// The app's single analysis worker, shared by every module that needs it.
// Modules import this directly instead of receiving the worker from app.js, so
// a cached older app.js cannot leave them without a worker.
// The worker starts on first use; restart() (used to cancel a parse) terminates
// it and the next request starts a fresh one.
import { createWorkerClient } from './worker-client.js?v=10.1';

const WORKER_URL = new URL('../../workers/analysis.worker.js?v=10.1', import.meta.url);
let client = null;

function current() {
  client ??= createWorkerClient(new Worker(WORKER_URL, { type: 'module' }));
  return client;
}

export const workerHost = {
  request: (type, payload, options) => current().request(type, payload, options),
  restart() {
    client?.terminate();
    client = null;
  },
};
