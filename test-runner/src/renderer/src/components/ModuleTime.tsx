import type { SuiteId } from '@shared/types';
import { byModule, type SuiteFile } from '../analysis';
import { number, shortPath } from '../format';
import { HBarChart } from './HBarChart';

const TOP = 15;

/** Where the time goes: the heaviest folders (modules/auth, test, features/user, …). */
export function ModuleTime({ files, label }: { files: SuiteFile[]; label(id: SuiteId): string }) {
  const modules = byModule(files);
  if (!modules.length) return <p className="muted pad">No file timings in the report.</p>;
  const rows = modules.slice(0, TOP).map((m) => ({
    key: `${m.suite}:${m.module}`,
    // The bar colour and the legend say which suite; the tooltip names it.
    label: shortPath(m.module, 34),
    suite: m.suite,
    durationMs: m.durationMs,
    title: `${label(m.suite)} · ${m.module}`,
    details: [
      { name: 'files', value: number(m.files) },
      { name: m.failed ? `tests, ${m.failed} failed` : 'tests', value: number(m.tests) },
    ],
  }));
  return (
    <>
      <HBarChart rows={rows} suiteLabel={label} labelWidth={170} />
      {modules.length > TOP && <p className="muted chart-note">Top {TOP} of {modules.length} folders.</p>}
    </>
  );
}
