// Entry point: starts the store, router, worker and UI.
import { createStore } from './core/store.js';
import { createRouter, STEPS, indexFromSlug } from './core/router.js';
import { createWorkerClient } from './core/worker-client.js';
import { LIBS } from './core/cdn.js';
import { loadPapaParse, loadSheetJS } from './io/loader.js';
import { loadECharts } from './charts/registry.js';
import { loadSortable } from './ui/dnd.js';
import { initTheme } from './ui/theme.js';
import { mountWizard } from './ui/wizard.js';

const TAG = '[Dashboard Stüdyosu]';

const store = createStore();
const router = createRouter(store);

// Theme
initTheme(document.getElementById('theme-select'));

// Analysis worker. Cancelling a parse terminates the worker; restart() starts
// a fresh one so later requests keep working.
const workerUrl = new URL('../workers/analysis.worker.js', import.meta.url);
const spawnWorker = () => createWorkerClient(new Worker(workerUrl, { type: 'module' }));
let worker = spawnWorker();
const workerHost = {
  request: (type, payload, options) => worker.request(type, payload, options),
  restart() {
    worker.terminate();
    worker = spawnWorker();
  },
};

// Wizard
mountWizard({
  store,
  router,
  worker: workerHost,
  stepperEl: document.getElementById('stepper'),
  panelEl: document.getElementById('step-root'),
});

// URL hash <-> active step (e.g. #/analiz). Unreachable steps fall back.
function syncFromHash() {
  const index = indexFromSlug(location.hash.replace(/^#\/?/, ''));
  if (index >= 0 && !router.go(index)) router.go(router.maxReachable());
  syncToHash();
}
function syncToHash() {
  const hash = `#/${STEPS[router.current()].slug}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}
store.subscribe('ui', syncToHash);
window.addEventListener('hashchange', syncFromHash);
syncFromHash();

// Worker ping/pong
workerHost
  .request('ping', { at: Date.now() })
  .then((reply) => console.info(`${TAG} Worker hazır (ping → pong: ${reply.pong})`))
  .catch((err) => console.error(`${TAG} Worker başlatılamadı:`, err));

// Verify that every pinned CDN library loads.
const statusEl = document.getElementById('lib-status');
const checks = [
  ['echarts', () => loadECharts().then((m) => m.version)],
  // PapaParse exposes no version number: check its API instead.
  ['papaparse', () => loadPapaParse().then((Papa) => (typeof Papa.parse === 'function' ? LIBS.papaparse.version : null))],
  ['sheetjs', () => loadSheetJS().then((XLSX) => XLSX.version)],
  ['sortable', () => loadSortable().then((S) => S.version)],
];

Promise.allSettled(checks.map(([, fn]) => fn())).then((results) => {
  let ok = 0;
  results.forEach((res, i) => {
    const lib = LIBS[checks[i][0]];
    if (res.status === 'fulfilled' && res.value) {
      ok++;
      const match = res.value === lib.version ? '' : ` (beklenen ${lib.version})`;
      console.info(`${TAG} ${lib.name} ${res.value} yüklendi${match}`);
    } else {
      console.error(`${TAG} ${lib.name} ${lib.version} yüklenemedi:`, res.reason ?? 'beklenen API bulunamadı');
    }
  });
  statusEl.textContent = `Kütüphaneler: ${ok}/${results.length} yüklendi`;
  statusEl.dataset.state = ok === results.length ? 'ok' : 'error';
});
