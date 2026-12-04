import type { SuiteId } from '@shared/types';
import { durationBuckets, type SuiteFile } from '../analysis';
import { StackedColumns } from './StackedColumns';

/** How many test files take how long, stacked by suite. */
export function DurationSpread({ files, suites, label }: { files: SuiteFile[]; suites: SuiteId[]; label(id: SuiteId): string }) {
  if (!files.length) return <p className="muted pad">No file timings in the report.</p>;
  const data = durationBuckets(files).map((b) => ({ ...b, x: b.label }));
  return <StackedColumns data={data} suites={suites} label={label} unit="files" title={(d) => `Files taking ${d.x}`} height={276} />;
}
