// Side panel (desktop) / bottom sheet (phone) on a modal <dialog>: focus stays
// inside, Escape closes, focus returns to the opener. Used by the widget
// editor and the calculated columns panel (step 8).
import { el } from './dom.js?v=11.0';

let seq = 0;

// openSheet({ title, body: Node, footer: Node[], onClose, wide })
// Returns { dialog, body, setTitle(text), close() }.
export function openSheet({ title, body, footer = [], onClose = null, wide = false }) {
  const opener = document.activeElement;
  const titleId = `sheet-title-${++seq}`;
  const titleEl = el('h2', { id: titleId, text: title });
  const closeBtn = el('button', { type: 'button', class: 'btn sheet-close', 'aria-label': 'Kapat', text: '✕' });
  const bodyEl = el('div', { class: 'sheet-body' }, [body]);
  const foot = el('div', { class: 'sheet-foot' }, footer);
  const dialog = el('dialog', { class: `sheet${wide ? ' sheet-wide' : ''}`, 'aria-labelledby': titleId }, [
    el('div', { class: 'sheet-head' }, [titleEl, closeBtn]),
    bodyEl,
    foot,
  ]);
  document.body.append(dialog);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    document.documentElement.classList.remove('sheet-open');
    onClose?.();
    if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
  }
  closeBtn.addEventListener('click', close);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  // A tap on the backdrop (outside the panel box) closes it.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  document.documentElement.classList.add('sheet-open');
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  return {
    dialog,
    body: bodyEl,
    foot,
    setTitle: (text) => { titleEl.textContent = text; },
    close,
  };
}
