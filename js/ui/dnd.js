// Touch-friendly drag and drop (step 8). Owns the SortableJS import.
import { LIBS, moduleExport } from '../core/cdn.js?v=10.1';

export async function loadSortable() {
  return moduleExport(await import(LIBS.sortable.url));
}

// Used by ui/dashboard.js in edit mode (handle drag, forceFallback for iPad);
// the keyboard alternative is the up / down buttons on each card.
