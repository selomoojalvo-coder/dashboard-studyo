// Wizard shell: stepper, step panel and back/next navigation.
// Each step is a placeholder ("Yakında") until its roadmap step is built.

const STEP_INFO = {
  upload: {
    title: 'Veri dosyanı yükle',
    text: 'CSV, TSV, TXT, XLSX, XLS veya JSON dosyanı sürükleyip bırakabilecek ya da seçebileceksin.',
  },
  analyze: {
    title: 'Kolonları analiz et',
    text: 'Her kolonun tipini (metin, sayı, tarih, yüzde, para, mantıksal) ve rolünü (boyut, ölçü, tarih, kimlik) göreceksin ve değiştirebileceksin.',
  },
  clean: {
    title: 'Veriyi temizle',
    text: 'Bulunan sorunlar ve öneriler listelenecek. Onayladıkların temiz veriye uygulanacak; ham veri hiç değişmeyecek.',
  },
  template: {
    title: 'Şablon seç',
    text: 'Verine uygun dashboard şablonlarını kendi verinle canlı önizleme olarak göreceksin.',
  },
  dashboard: {
    title: 'Dashboard ve özelleştirme',
    text: 'KPI kartları, filtreler, grafikler, detay tablosu ve Türkçe yorumlu özetlerle dashboard\'unu düzenleyeceksin.',
  },
};

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children);
  return node;
}

export function mountWizard({ store, router, stepperEl, panelEl }) {
  let lastStep = null;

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
          'aria-label': `Adım ${i + 1}: ${step.label} (${status})`,
          onclick: () => router.go(i),
        },
        [el('span', { class: 'num', 'aria-hidden': 'true', text: done ? '✓' : String(i + 1) }), el('span', { class: 'label', text: step.label })],
      );
      const li = el('li', {}, [btn]);
      return i === 0 ? [li] : [el('li', { class: 'step-sep', 'aria-hidden': 'true', text: '→' }), li];
    });
    stepperEl.replaceChildren(...items);
  }

  function renderPanel() {
    const i = router.current();
    const step = router.steps[i];
    const info = STEP_INFO[step.id];
    const done = router.isComplete(i);
    const isLast = i === router.steps.length - 1;

    const heading = el('h2', { id: 'step-title', tabindex: '-1' }, [
      `${i + 1}. ${info.title} `,
      el('span', { class: 'badge', text: 'Yakında' }),
    ]);

    const checkbox = el('input', {
      type: 'checkbox',
      id: 'step-done',
      checked: done,
      onchange: (e) => router.setComplete(i, e.target.checked),
    });

    const nextBtn = el('button', {
      type: 'button',
      class: 'btn btn-primary',
      disabled: isLast || !done,
      onclick: () => router.next(),
      text: 'İleri →',
    });
    const prevBtn = el('button', {
      type: 'button',
      class: 'btn',
      disabled: i === 0,
      onclick: () => router.prev(),
      text: '← Geri',
    });
    const why = el('span', {
      class: 'why',
      id: 'next-why',
      text: isLast ? 'Son adımdasın.' : done ? '' : 'İlerlemek için bu adımı tamamla.',
    });
    if (!done && !isLast) nextBtn.setAttribute('aria-describedby', 'next-why');

    panelEl.replaceChildren(
      el('section', { class: 'step-panel', 'aria-labelledby': 'step-title' }, [
        heading,
        el('p', { text: info.text }),
        el('p', { class: 'muted', text: 'Bu ekran henüz yapım aşamasında. Sihirbaz akışını denemek için adımı tamamlandı olarak işaretleyebilirsin.' }),
        el('label', { class: 'check', for: 'step-done' }, [checkbox, 'Bu adımı tamamlandı say (iskelet denemesi)']),
        el('nav', { class: 'wizard-nav', 'aria-label': 'Sihirbaz gezinmesi' }, [prevBtn, why, nextBtn]),
      ]),
    );

    // Move focus to the new step's heading when the step changes (not on first render).
    if (lastStep !== null && lastStep !== i) heading.focus();
    lastStep = i;
  }

  function render() {
    // Re-rendering replaces nodes; keep keyboard focus on the same control.
    const focusedId = document.activeElement?.id;
    renderStepper();
    renderPanel();
    if (focusedId && focusedId !== 'step-title' && document.activeElement === document.body) {
      document.getElementById(focusedId)?.focus();
    }
  }

  store.subscribe('ui', render);
  render();
}
