// Saves a Blob as a file (desktop browsers, iPhone / iPad Safari 13+).
import { el } from './dom.js?v=10.0';

export function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  // Safari needs the URL a little longer than the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const downloadText = (name, text, type) => downloadBlob(name, new Blob([text], { type }));

// Reads a chosen file as text (JSON configuration).
export function pickFile({ accept = '', onFile }) {
  const input = el('input', { type: 'file', accept, class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.remove();
    if (file) onFile(file);
  });
  document.body.append(input);
  input.click();
}
