import type { SuiteId, SuiteResult } from '@shared/types';
import { duration } from '../format';
import { useChartTheme } from '../theme';
import { Legend } from './ResultsView';

/** The run's total time as one bar, one block per suite. */
export function RunTimeBar({ results, label }: { results: SuiteResult[]; label(id: SuiteId): string }) {
  const theme = useChartTheme();
  const timed = results.filter((r) => r.durationMs > 0);
  const total = timed.reduce((n, r) => n + r.durationMs, 0);
  if (timed.length < 2 || total === 0) return null;
  return (
    <div className="runtime">
      <div className="runtime__head">
        <span className="runtime__title">Run time by suite</span>
        <span className="muted">{duration(total)} in total</span>
      </div>
      <div className="segbar" role="img" aria-label={timed.map((r) => `${label(r.suite)} ${duration(r.durationMs)}`).join(', ')}>
        {timed.map((r) => {
          const share = r.durationMs / total;
          const text = duration(r.durationMs);
          const fits = share * 100 >= text.length * 1.1 + 3;
          return (
            <div
              key={r.suite}
              className="segbar__part"
              title={`${label(r.suite)}: ${text} (${Math.round(share * 100)}%)`}
              style={{ flexGrow: r.durationMs, background: theme.suite[r.suite], color: theme.onSuite[r.suite] }}
            >
              {fits && text}
            </div>
          );
        })}
      </div>
      <Legend items={timed.map((r) => ({ color: theme.suite[r.suite], label: label(r.suite) }))} />
    </div>
  );
}
