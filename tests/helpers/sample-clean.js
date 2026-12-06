// Loads a sample file and runs it through the real pipeline (parse -> raw ->
// profile -> default cleaning plan -> clean table, re-profiled), the same way
// the app does. Shared by template and filter tests.
import { readFileSync } from 'node:fs';
import { parseFile, createRaw } from '../../js/io/loader.js';
import { profileTable } from '../../js/profile/profiler.js';
import { detectIssues, createPlan } from '../../js/clean/issues.js';
import { cleanTable } from '../../js/clean/cleaner.js';
import { fakePapa } from './fake-papa.js';

const cache = new Map();

export async function loadCleanSample(name = 'satis_ornek.csv') {
  if (cache.has(name)) return cache.get(name);
  const bytes = readFileSync(new URL(`../../sample-data/${name}`, import.meta.url));
  const parsed = await parseFile({ name, bytes }, { getPapa: async () => fakePapa });
  const raw = createRaw(parsed);
  const profile = profileTable(raw);
  const plan = createPlan(detectIssues(raw, profile));
  const clean = cleanTable(raw, profile, plan);
  const out = { raw, profile, plan, clean };
  cache.set(name, out);
  return out;
}
