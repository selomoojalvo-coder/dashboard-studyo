// Touch-friendly drag and drop (step 8). Owns the SortableJS import.
import { LIBS, moduleExport } from '../core/cdn.js?v=7.1';

export async function loadSortable() {
  return moduleExport(await import(LIBS.sortable.url));
}

// TODO(step 8): widget reordering with a keyboard alternative.
