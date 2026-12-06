// Timing and diagnostic messages in the console only when the page is opened
// with ?debug (e.g. …/dashboard-studyo/?debug). Errors are always reported.
const ON = (() => {
  try {
    return typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');
  } catch {
    return false;
  }
})();

export function debugLog(...args) {
  if (ON) console.info('[Dashboard Stüdyosu]', ...args);
}
