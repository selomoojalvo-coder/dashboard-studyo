// Entry point: starts the store, router, worker and UI.
import { createStore } from './core/store.js?v=6.0';
import { createRouter, STEPS, indexFromSlug } from './core/router.js?v=6.0';
import { workerHost } from './core/worker-host.js?v=6.0';
import { LIBS } from './core/cdn.js?v=6.0';
import { loadPapaParse, loadSheetJS } from './io/loader.js?v=6.0';
import { loadECharts } from './charts/registry.js?v=6.0';
import { loadSortable } from './ui/dnd.js?v=6.0';
import { initTheme } from './ui/theme.js?v=6.0';
import { mountWizard } from './ui/wizard.js?v=6.0';

const TAG = '[Dashboard Stüdyosu]';

const store = createStore();
const router = createRouter(store);

// Theme
initTheme(document.getElementById('theme-select'));

// ?gallery=1 opens the temporary chart gallery instead of the wizard (step 6).
const galleryMode = new URLSearchParams(location.search).get('gallery') === '1';

if (galleryMode) {
  document.querySelector('.stepper-wrap').hidden = true;
  document.title = 'Grafik galerisi · Dashboard Stüdyosu';
  import('./ui/gallery.js?v=6.0')
    .then(({ mountGallery }) => mountGallery({ root: document.getElementById('step-root'), store }))
    .catch((err) => console.error(`${TAG} Galeri açılamadı:`, err));
} else {
  // Wizard
  mountWizard({
    store,
    router,
    worker: workerHost, // kept for wizard.js versions that still expect it
    stepperEl: document.getElementById('stepper'),
    panelEl: document.getElementById('step-root'),
  });

  // URL hash <-> active step (e.g. #/analiz). Unreachable steps fall back.
  const syncToHash = () => {
    const hash = `#/${STEPS[router.current()].slug}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  };
  const syncFromHash = () => {
    const index = indexFromSlug(location.hash.replace(/^#\/?/, ''));
    if (index >= 0 && !router.go(index)) router.go(router.maxReachable());
    syncToHash();
  };
  store.subscribe('ui', syncToHash);
  window.addEventListener('hashchange', syncFromHash);
  syncFromHash();
}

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
