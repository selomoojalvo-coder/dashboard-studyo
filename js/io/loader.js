// File loading (step 3). Owns the PapaParse and SheetJS imports on the main thread.
import { LIBS, moduleExport } from '../core/cdn.js';

// Load the parsing libraries from the pinned CDN URLs.
export async function loadPapaParse() {
  return moduleExport(await import(LIBS.papaparse.url));
}

export async function loadSheetJS() {
  return import(LIBS.sheetjs.url);
}

// TODO(step 3): drag-and-drop / file picker, CSV/TSV/TXT/XLSX/XLS/JSON parsing in the worker.
