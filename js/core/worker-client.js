// The only way the main thread talks to the analysis worker.
// Takes any Worker-like object ({ postMessage, terminate, onmessage, onerror })
// so it can be tested in Node with a fake worker.

export function createWorkerClient(worker) {
  let nextId = 1;
  const pending = new Map(); // id -> { resolve, reject, onProgress }

  worker.onmessage = (event) => {
    const msg = event?.data ?? {};
    const entry = pending.get(msg.id);
    if (!entry) return;
    if ('progress' in msg && !('type' in msg)) {
      entry.onProgress?.(msg.progress);
      return;
    }
    pending.delete(msg.id);
    if (msg.type === 'error') entry.reject(new Error(msg.payload?.message ?? 'Worker error'));
    else entry.resolve(msg.payload);
  };

  worker.onerror = (event) => {
    const error = new Error(event?.message ?? 'Worker failed');
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
  };

  return {
    // transfer: optional list of ArrayBuffers to move (not copy) to the worker.
    request(type, payload, { onProgress, transfer } = {}) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, onProgress });
        if (transfer?.length) worker.postMessage({ id, type, payload }, transfer);
        else worker.postMessage({ id, type, payload });
      });
    },
    get pendingCount() {
      return pending.size;
    },
    terminate() {
      worker.terminate?.();
      const error = new Error('Worker terminated');
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
    },
  };
}
