// Message protocol shared by the main thread and the analysis worker.
//   request:  { id, type, payload }
//   progress: { id, progress }            (0..1)
//   reply:    { id, type: 'result', payload } or { id, type: 'error', payload: { message } }
// Pure module: used by workers/analysis.worker.js and by Node tests.

export function createDispatcher(handlers) {
  return async function dispatch(message, post) {
    const { id, type, payload } = message ?? {};
    const handler = Object.hasOwn(handlers, type) ? handlers[type] : null;
    if (!handler) {
      post({ id, type: 'error', payload: { message: `Unknown message type: ${String(type)}` } });
      return;
    }
    const progress = (value) => post({ id, progress: Math.max(0, Math.min(1, Number(value) || 0)) });
    try {
      const result = await handler(payload, { progress });
      post({ id, type: 'result', payload: result });
    } catch (err) {
      post({ id, type: 'error', payload: { message: err?.message ?? String(err) } });
    }
  };
}

// Handlers available in the worker. Heavy work (parse, profile, clean,
// analysis) is added here in later steps.
export const handlers = {
  ping(payload) {
    return { pong: true, echo: payload ?? null };
  },
};
