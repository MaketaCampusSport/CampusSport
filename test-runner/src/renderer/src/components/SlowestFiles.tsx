import type { SuiteId } from '@shared/types';
import type { SuiteFile } from '../analysis';
import { shortPath } from '../format';
import { HBarChart } from './HBarChart';

const TOP = 15;

export function SlowestFiles({ files, label }: { files: SuiteFile[]; label(id: SuiteId): string }) {
  const rows = [...files]
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, TOP)
    .map((f) => ({
      key: `${f.suite}:${f.path}`,
      label: shortPath(f.path),
      suite: f.suite,
      durationMs: f.durationMs,
      title: f.path,
      details: [{ name: f.failed ? `tests, ${f.failed} failed` : 'tests', value: String(f.tests) }],
    }));
  if (!rows.length) return <p className="muted pad">No file timings in the report.</p>;
  return <HBarChart rows={rows} suiteLabel={label} />;
}
