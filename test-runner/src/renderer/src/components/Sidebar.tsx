import { useEffect, useState } from 'react';
import { describeDatabase } from '@shared/database';
import type { AppSettings, DatabaseInfo, ProgressEvent, SuiteId, SuiteInfo, SuiteResult, SuiteStatus } from '@shared/types';
import { clock, duration, number } from '../format';
import { useChartTheme } from '../theme';
import { ProgressBar } from './LiveProgress';
import { StatusBadge } from './StatusBadge';

interface Props {
  suites: SuiteInfo[];
  selected: Set<SuiteId>;
  statuses: Partial<Record<SuiteId, SuiteStatus>>;
  results: Partial<Record<SuiteId, SuiteResult>>;
  progress: Partial<Record<SuiteId, ProgressEvent>>;
  running: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
  theme: AppSettings['theme'];
  database: DatabaseInfo | null;
  onOpenSettings(): void;
  onToggleTheme(): void;
  onToggle(id: SuiteId): void;
  onStart(): void;
  onCancel(): void;
}

export function Sidebar(p: Props) {
  const theme = useChartTheme();
  const now = useNow(p.running);
  const elapsed = p.startedAt ? (p.finishedAt ?? now) - p.startedAt : null;

  return (
    <aside className="sidebar">
      <header className="brand">
        <span className="brand__text">
          <span className="brand__name">CampusSport</span>
          <span className="brand__sub">Test runner</span>
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={p.onToggleTheme}
          aria-label={p.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title={p.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <span aria-hidden>{p.theme === 'dark' ? '☀' : '☾'}</span>
        </button>
      </header>

      <h2 className="sidebar__title">Suites</h2>
      <ul className="suites">
        {p.suites.map((s) => {
          const result = p.results[s.id];
          return (
            <li key={s.id} className="suite">
              <label className="suite__row">
                <input
                  type="checkbox"
                  checked={p.selected.has(s.id)}
                  disabled={p.running}
                  onChange={() => p.onToggle(s.id)}
                />
                <span className="swatch" style={{ background: theme.suite[s.id] }} aria-hidden />
                <span className="suite__label">{s.label}</span>
                <StatusBadge status={p.statuses[s.id] ?? 'idle'} />
              </label>
              {p.statuses[s.id] === 'running' && (
                <div className="suite__progress">
                  <ProgressBar suite={s.id} event={p.progress[s.id]} status="running" thin />
                </div>
              )}
              <div className="suite__meta">
                <code>{s.cwd}/</code>
                {result && result.status !== 'error' && result.status !== 'cancelled' && (
                  <span>
                    {number(result.counts.passed)}/{number(result.counts.total)} passed · {duration(result.durationMs)}
                  </span>
                )}
              </div>
              {s.needs && <DatabaseNote info={p.database} onOpenSettings={p.onOpenSettings} />}
            </li>
          );
        })}
      </ul>

      <div className="actions">
        {p.running ? (
          <button className="button button--danger" onClick={p.onCancel}>
            Cancel
          </button>
        ) : (
          <button className="button button--primary" disabled={p.selected.size === 0} onClick={p.onStart}>
            Run {p.selected.size === 1 ? '1 suite' : `${p.selected.size} suites`}
          </button>
        )}
        {elapsed !== null && (
          <div className="elapsed" aria-live="polite">
            <span>{p.running ? 'Running for' : 'Last run took'}</span>
            <strong>{clock(elapsed)}</strong>
          </div>
        )}
        {p.error && (
          <p className="alert" role="alert">
            {p.error}
          </p>
        )}
      </div>

      <p className="sidebar__foot">Suites run one after another; e2e and security share the test database.</p>
    </aside>
  );
}

/** Which database the e2e suites will use, with a link to change it. */
function DatabaseNote({ info, onOpenSettings }: { info: DatabaseInfo | null; onOpenSettings(): void }) {
  const where = info ? (info.effective ? describeDatabase(info.effective) : 'Testcontainers (Docker)') : '…';
  return (
    <p className={`suite__needs${info?.error ? ' suite__needs--error' : ''}`}>
      Uses PostgreSQL <strong>{where}</strong>
      {info && (info.usingCustom ? ' (set in Settings)' : ' (from backend/.env)')}.{' '}
      {info?.error && <span>{info.error} </span>}
      <button type="button" className="link" onClick={onOpenSettings}>
        Change
      </button>
    </p>
  );
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
