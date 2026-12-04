import type { ProgressEvent, SuiteId, SuiteInfo, SuiteStatus } from '@shared/types';
import { useChartTheme } from '../theme';
import { StatusBadge } from './StatusBadge';

interface Props {
  suites: SuiteInfo[];
  statuses: Partial<Record<SuiteId, SuiteStatus>>;
  progress: Partial<Record<SuiteId, ProgressEvent>>;
}

/** Files finished per suite while a run is going on, counted from the live output. */
export function LiveProgress({ suites, statuses, progress }: Props) {
  const theme = useChartTheme();
  const inRun = suites.filter((s) => statuses[s.id] && statuses[s.id] !== 'idle');
  if (!inRun.length) return null;
  return (
    <div className="card">
      <div className="card__head">
        <h3>Live progress</h3>
        <span className="muted">Test files finished, from the output</span>
      </div>
      <ul className="progress-list">
        {inRun.map((s) => (
          <li key={s.id}>
            <span className="progress-list__name">
              <span className="swatch" style={{ background: theme.suite[s.id] }} aria-hidden />
              {s.label}
            </span>
            <ProgressBar suite={s.id} event={progress[s.id]} status={statuses[s.id]!} />
            <StatusBadge status={statuses[s.id]!} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A meter: suite colour for passed files, the critical colour for failed ones, a light track for the rest. */
export function ProgressBar({ suite, event, status, thin }: { suite: SuiteId; event?: ProgressEvent; status: SuiteStatus; thin?: boolean }) {
  const theme = useChartTheme();
  const done = event?.done ?? 0;
  const failed = event?.failed ?? 0;
  const finished = status !== 'queued' && status !== 'running';
  // When the total is unknown (first run) or this run has more files, grow with what we've seen.
  const expected = finished ? Math.max(done, 1) : Math.max(event?.expected ?? 0, done) || null;
  const pct = (n: number) => (expected ? Math.min(100, (n / expected) * 100) : 0);
  const text =
    status === 'queued'
      ? 'Waiting'
      : expected && !finished
        ? `${done} / ${expected} files${failed ? ` · ✕ ${failed} failed` : ''}`
        : `${done} file${done === 1 ? '' : 's'}${failed ? ` · ✕ ${failed} failed` : ''}`;
  return (
    <span className={`progress${thin ? ' progress--thin' : ''}`}>
      <span
        className={`progress__track${!expected && status === 'running' ? ' progress__track--busy' : ''}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={expected ?? undefined}
        aria-valuenow={expected ? done : undefined}
        aria-label={text}
      >
        <span className="progress__fill" style={{ width: `${pct(done - failed)}%`, background: theme.suite[suite] }} />
        {failed > 0 && <span className="progress__fill" style={{ width: `${pct(failed)}%`, background: theme.failed }} />}
      </span>
      {!thin && <span className="progress__text num">{text}</span>}
    </span>
  );
}
