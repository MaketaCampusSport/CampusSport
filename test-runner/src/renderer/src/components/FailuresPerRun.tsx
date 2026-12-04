import type { RunSummary, SuiteId } from '@shared/types';
import { dateTime } from '../format';
import { StackedColumns, type ColumnDatum } from './StackedColumns';

const RUNS = 40;

/** Failed tests per run, stacked by suite. */
export function FailuresPerRun({ history, suites, label }: { history: RunSummary[]; suites: SuiteId[]; label(id: SuiteId): string }) {
  const offset = Math.max(0, history.length - RUNS);
  const meta = new Map<string, RunSummary>();
  const data: ColumnDatum[] = history.slice(offset).map((h, i) => {
    const x = `#${offset + i + 1}`;
    meta.set(x, h);
    const d: ColumnDatum = { x, total: 0 };
    for (const s of h.suites) {
      if (!suites.includes(s.suite)) continue;
      d[s.suite] = s.counts.failed;
      d.total += s.counts.failed;
    }
    return d;
  });
  if (!data.some((d) => d.total > 0)) return <p className="muted pad">No failed tests in the recorded runs.</p>;
  return (
    <StackedColumns
      data={data}
      suites={suites}
      label={label}
      unit="failed"
      height={260}
      capLabels={data.length <= 20}
      title={(d) => {
        const h = meta.get(d.x);
        return `Run ${d.x}${h ? ` · ${dateTime(h.finishedAt)}${h.commit ? ` · ${h.commit}` : ''}` : ''}`;
      }}
    />
  );
}
