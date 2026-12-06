// Wizard shell: stepper, step panel and back/next navigation.
// Every step has its screen since step 7 (customisation comes in step 8).
import { el } from './dom.js?v=11.0';
import { createUploadView } from './upload.js?v=11.0';
import { createAnalyzeView } from './analyze.js?v=11.0';
import { createCleanView } from './clean.js?v=11.0';
import { createTemplateView } from './templates.js?v=11.0';
import { createDashboardView } from './dashboard.js?v=11.0';

const STEP_INFO = {
  upload: {
    title: 'Veri dosyanı yükle',
    text: 'CSV, TSV, TXT, XLSX, XLS veya JSON dosyanı sürükleyip bırak ya da seç.',
  },
  analyze: {
    title: 'Kolonları analiz et',
    text: 'Her kolonun tipini ve rolünü tespit ettik. Yanlış bulduğun tipi veya rolü açılır listeden değiştirebilirsin; istatistikler yeniden hesaplanır. Ham veri değişmez.',
  },
  clean: {
    title: 'Veriyi temizle',
    text: 'Bulunan sorunlar önem sırasına göre listelenir. Onayladığın öneriler temiz veriye uygulanır; ham veri hiç değişmez. Seçimlerini istediğin zaman değiştirebilirsin, temiz veri yeniden üretilir.',
  },
  template: {
    title: 'Şablon seç',
    text: 'Şablonlar senin verinle canlı önizleme olarak çizildi. Verine en uygun olan “Önerilen” rozetini taşır; verinin karşılamadığı şablonlar gri ve gerekçesiyle gösterilir.',
  },
  dashboard: {
    title: 'Dashboard ve özelleştirme',
    text: 'Üstteki filtreler tüm widget’ları birlikte günceller. Bir grafikte kategoriye veya tablo satırına dokununca diğer widget’lar ona göre süzülür; etkin filtreler rozet olarak görünür ve tek dokunuşla kalkar.',
  },
};

// Steps whose screen is built; the others show the skeleton checkbox.
const BUILT = new Set(['upload', 'analyze', 'clean', 'template', 'dashboard']);

export function mountWizard({ store, router, worker, stepperEl, panelEl }) {
  const views = {
    upload: createUploadView({ store, router, worker }),
    analyze: createAnalyzeView({ store, router }),
    clean: createCleanView({ store, router }),
    template: createTemplateView({ store, router }),
    dashboard: createDashboardView({ store, router }),
  };

  let lastStep = null;
  let navEl = null;
  let checkboxEl = null;

  function renderStepper() {
    const current = router.current();
    const items = router.steps.flatMap((step, i) => {
      const reachable = router.canEnter(i);
      const done = router.isComplete(i);
      const status = done ? 'tamamlandı' : reachable ? 'açık' : 'kilitli';
      const btn = el(
        'button',
        {
          type: 'button',
          class: `step-btn${done ? ' done' : ''}`,
          'aria-current': i === current ? 'step' : false,
          disabled: !reachable,
          onclick: () => router.go(i),
        },
        // The accessible name ("Adım 1: Yükle (kilitli)") contains the visible
        // label word for word, so voice control can find the button by it.
        [
          el('span', { class: 'num', 'aria-hidden': 'true', text: done ? '✓' : String(i + 1) }),
          el('span', { class: 'visually-hidden', text: `Adım ${i + 1}: ` }),
          el('span', { class: 'label', text: step.label }),
          el('span', { class: 'visually-hidden', text: ` (${status})` }),
        ],
      );
      const li = el('li', {}, [btn]);
      return i === 0 ? [li] : [el('li', { class: 'step-sep', 'aria-hidden': 'true', text: '→' }), li];
    });
    stepperEl.replaceChildren(...items);
  }

  function buildPanel(i) {
    const step = router.steps[i];
    // The previous screen releases its charts before the panel is replaced.
    if (lastStep !== null && lastStep !== i) views[router.steps[lastStep].id]?.hide?.();
    const info = STEP_INFO[step.id];
    const built = BUILT.has(step.id);

    const heading = el('h2', { id: 'step-title', tabindex: '-1' }, [
      `${i + 1}. ${info.title} `,
      built ? null : el('span', { class: 'badge', text: 'Yakında' }),
    ]);

    const body = [];
    if (views[step.id]) {
      body.push(el('p', { text: info.text }), views[step.id].el);
      views[step.id].show?.();
    } else {
      checkboxEl = el('input', {
        type: 'checkbox',
        id: 'step-done',
        onchange: (e) => router.setComplete(i, e.target.checked),
      });
      body.push(
        el('p', { text: info.text }),
        el('p', { class: 'muted', text: 'Bu ekran henüz yapım aşamasında. Sihirbaz akışını denemek için adımı tamamlandı olarak işaretleyebilirsin.' }),
        el('label', { class: 'check', for: 'step-done' }, [checkboxEl, 'Bu adımı tamamlandı say (iskelet denemesi)']),
      );
    }

    navEl = el('nav', { class: 'wizard-nav', 'aria-label': 'Sihirbaz gezinmesi' });
    panelEl.replaceChildren(el('section', { class: `step-panel step-${step.id}`, 'aria-labelledby': 'step-title' }, [heading, ...body, navEl]));
    return heading;
  }

  function renderNav(i) {
    const step = router.steps[i];
    const done = router.isComplete(i);
    const isLast = i === router.steps.length - 1;
    if (checkboxEl && !views[step.id]) checkboxEl.checked = done;

    const focusedId = document.activeElement?.id;
    const nextBtn = el('button', {
      type: 'button',
      id: 'wizard-next',
      class: 'btn btn-primary',
      disabled: isLast || !done,
      onclick: () => router.next(),
      text: 'İleri →',
    });
    const prevBtn = el('button', {
      type: 'button',
      id: 'wizard-prev',
      class: 'btn',
      disabled: i === 0,
      onclick: () => router.prev(),
      text: '← Geri',
    });
    const waitText = step.id === 'upload' ? 'Devam etmek için bir dosya yükle.' : step.id === 'analyze' ? 'Analiz bitince ilerleyebilirsin.' : step.id === 'clean' ? 'İlerlemek için temizliği uygula (veri temizse adımı atla).' : step.id === 'template' ? 'İlerlemek için bir şablon seç.' : 'İlerlemek için bu adımı tamamla.';
    const why = el('span', { class: 'why', id: 'next-why', text: isLast ? 'Son adımdasın.' : done ? '' : waitText });
    if (!done && !isLast) nextBtn.setAttribute('aria-describedby', 'next-why');
    navEl.replaceChildren(prevBtn, why, nextBtn);
    if (focusedId === 'wizard-next' || focusedId === 'wizard-prev') document.getElementById(focusedId)?.focus();
  }

  function render() {
    const i = router.current();
    renderStepper();
    if (lastStep !== i) {
      const heading = buildPanel(i);
      // Move focus to the new step's heading when the step changes (not on first render).
      if (lastStep !== null) heading.focus();
      lastStep = i;
    }
    renderNav(i);
  }

  store.subscribe('ui', render);
  render();
}
