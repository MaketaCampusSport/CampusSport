import { useMemo, useState, type ReactNode } from 'react';
import type { Counts, ProgressEvent, SuiteId, SuiteInfo, SuiteResult, SuiteStatus } from '@shared/types';
import type { SuiteFile } from '../analysis';
import { duration, number } from '../format';
import { useChartTheme } from '../theme';
import { DurationSpread } from './DurationSpread';
import { FailureList } from './FailureList';
import { LiveProgress } from './LiveProgress';
import { ModuleTime } from './ModuleTime';
import { RunTimeBar } from './RunTimeBar';
import { SegmentedBar } from './SegmentedBar';
import { SlowestFiles } from './SlowestFiles';
import { StatusBadge } from './StatusBadge';

interface Props {
  suites: SuiteInfo[];
  results: Partial<Record<SuiteId, SuiteResult>>;
  running: boolean;
  statuses: Partial<Record<SuiteId, SuiteStatus>>;
  progress: Partial<Record<SuiteId, ProgressEvent>>;
  /** The Testiny upload control, shown in the filter row. */
  testiny?: ReactNode;
}

const ZERO: Counts = { total: 0, passed: 0, failed: 0, skipped: 0 };

export function ResultsView({ suites, results, running, statuses, progress, testiny }: Props) {
  const theme = useChartTheme();
  const [filter, setFilter] = useState<SuiteId | 'all'>('all');
  const available = suites.filter((s) => results[s.id]);
  const shown = available.filter((s) => filter === 'all' || s.id === filter);
  const shownResults = shown.map((s) => results[s.id]!);

  const totals = useMemo(
    () =>
      shownResults.reduce(
        (acc, r) => ({
          total: acc.total + r.counts.total,
          passed: acc.passed + r.counts.passed,
          failed: acc.failed + r.counts.failed,
          skipped: acc.skipped + r.counts.skipped,
        }),
        ZERO,
      ),
    [shownResults],
  );
  const time = shownResults.reduce((n, r) => n + r.durationMs, 0);
  const files: SuiteFile[] = shownResults.flatMap((r) => r.files.map((f) => ({ ...f, suite: r.suite })));
  const live = running ? <LiveProgress suites={suites} statuses={statuses} progress={progress} /> : null;
  const failures = shownResults.flatMap((r) => r.failures.map((f) => ({ ...f, suite: r.suite })));

  if (!available.length && running) {
    return (
      <div className="results">
        {live}
        <p className="muted">Results appear here as each suite finishes. The Logs tab shows the output live.</p>
      </div>
    );
  }
  if (!available.length) {
    return (
      <div className="empty">
        <p className="empty__title">No results yet</p>
        <p>Choose suites on the left and press Run.</p>
      </div>
    );
  }

  const label = (id: SuiteId) => suites.find((s) => s.id === id)?.label ?? id;

  return (
    <div className="results">
      <div className="filters">
        <label>
          Suite{' '}
          <select value={filter} onChange={(e) => setFilter(e.target.value as SuiteId | 'all')}>
            <option value="all">All suites</option>
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {running && <span className="muted">A run is in progress; more suites will appear.</span>}
        <span className="spacer" />
        {testiny}
      </div>

      {live}

      <div className="tiles">
        <Tile label="Tests" value={number(totals.total)} />
        <Tile label="Passed" value={number(totals.passed)} />
        <Tile label="Failed" value={number(totals.failed)} tone={totals.failed > 0 ? 'failed' : undefined} />
        <Tile label="Skipped" value={number(totals.skipped)} />
        <Tile label="Test files" value={number(files.length)} />
        <Tile label="Duration" value={duration(time)} />
      </div>

      <div className="card">
        <div className="card__head">
          <h3>Pass / fail by suite</h3>
          <Legend
            items={[
              { color: theme.passed, label: '✓ Passed' },
              { color: theme.failed, label: '✕ Failed' },
              { color: theme.skipped, label: '– Skipped' },
            ]}
          />
        </div>
        <RunTimeBar results={shownResults} label={label} />
        <table className="summary">
          <tbody>
            {shownResults.map((r) => (
              <tr key={r.suite}>
                <th scope="row">
                  <span className="swatch" style={{ background: theme.suite[r.suite] }} aria-hidden />
                  {label(r.suite)}
                </th>
                <td className="summary__bar">
                  {r.counts.total > 0 ? (
                    <SegmentedBar counts={r.counts} />
                  ) : (
                    <p className="suite-error">{r.error ?? 'No tests ran.'}</p>
                  )}
                </td>
                <td className="summary__status">
                  <StatusBadge status={r.status} />
                </td>
                <td className="num">
                  {number(r.counts.passed)} / {number(r.counts.total)}
                </td>
                <td className="num">{duration(r.durationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="card__head">
          <h3>
            Failing tests <span className="muted">({failures.length})</span>
          </h3>
        </div>
        <FailureList failures={failures} label={label} />
      </div>

      <div className="grid2">
        <div className="card">
          <div className="card__head">
            <h3>Time by folder</h3>
            {shown.length > 1 && <Legend items={shown.map((s) => ({ color: theme.suite[s.id], label: s.label }))} />}
          </div>
          <ModuleTime files={files} label={label} />
        </div>
        <div className="card">
          <div className="card__head">
            <h3>File duration spread</h3>
            {shown.length > 1 && <Legend items={shown.map((s) => ({ color: theme.suite[s.id], label: s.label }))} />}
          </div>
          <DurationSpread files={files} suites={shown.map((s) => s.id)} label={label} />
        </div>
      </div>

      <div className="card">
        <div className="card__head">
          <h3>Slowest test files</h3>
          {shown.length > 1 && <Legend items={shown.map((s) => ({ color: theme.suite[s.id], label: s.label }))} />}
        </div>
        <SlowestFiles files={files} label={label} />
      </div>
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'failed' }) {
  return (
    <div className={`tile${tone ? ` tile--${tone}` : ''}`}>
      <span className="tile__label">{label}</span>
      <span className="tile__value">
        {tone === 'failed' && <span aria-hidden>✕ </span>}
        {value}
      </span>
    </div>
  );
}

export function Legend({ items, line }: { items: { color: string; label: string }[]; line?: boolean }) {
  return (
    <ul className="legend">
      {items.map((i) => (
        <li key={i.label}>
          <span className={line ? 'legend__line' : 'legend__rect'} style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
