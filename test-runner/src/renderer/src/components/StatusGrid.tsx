import type { RunSummary, SuiteInfo, SuiteStatus } from '@shared/types';
import { dateTime, duration, number } from '../format';
import { useChartTheme, type ChartTheme } from '../theme';

const RUNS = 40;
const ICON: Partial<Record<SuiteStatus, string>> = { passed: '✓', failed: '✕', error: '!', cancelled: '■' };
const WORD: Partial<Record<SuiteStatus, string>> = { passed: 'Passed', failed: 'Failed', error: 'Error', cancelled: 'Cancelled' };

function cellColours(theme: ChartTheme, status: SuiteStatus): { background: string; color: string } {
  switch (status) {
    case 'passed':
      return { background: theme.passed, color: theme.onFill.passed };
    case 'failed':
      return { background: theme.failed, color: theme.onFill.failed };
    case 'error':
      return { background: theme.error, color: theme.onStatus.error };
    default:
      return { background: theme.cancelled, color: theme.onStatus.cancelled };
  }
}

/** One row per suite, one column per run (the last 40), oldest on the left. */
export function StatusGrid({ suites, history }: { suites: SuiteInfo[]; history: RunSummary[] }) {
  const theme = useChartTheme();
  const offset = Math.max(0, history.length - RUNS);
  const runs = history.slice(offset);
  const rows = suites.filter((s) => runs.some((h) => h.suites.some((x) => x.suite === s.id)));
  const legend = (['passed', 'failed', 'error', 'cancelled'] as const).filter((st) => runs.some((h) => h.suites.some((x) => x.status === st)));

  return (
    <div className="status-grid">
      <table>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <th scope="row">
                <span className="swatch" style={{ background: theme.suite[s.id] }} aria-hidden />
                {s.label}
              </th>
              {runs.map((h, i) => {
                const r = h.suites.find((x) => x.suite === s.id);
                const n = offset + i + 1;
                if (!r) return <td key={h.id} className="status-grid__cell status-grid__cell--none" title={`Run #${n}: not run`} />;
                const tip = [
                  `Run #${n} · ${dateTime(h.finishedAt)}${h.commit ? ` · ${h.commit}` : ''}`,
                  `${s.label}: ${WORD[r.status] ?? r.status}`,
                  r.counts.total > 0
                    ? `${number(r.counts.passed)}/${number(r.counts.total)} passed${r.counts.failed ? `, ${number(r.counts.failed)} failed` : ''} · ${duration(r.durationMs)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join('\n');
                return (
                  <td key={h.id}>
                    <span className="status-grid__cell" style={cellColours(theme, r.status)} title={tip} aria-label={tip} tabIndex={0} role="img">
                      {ICON[r.status] ?? '?'}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th />
            {runs.map((h, i) => {
              const n = offset + i + 1;
              const show = i === 0 || i === runs.length - 1 || n % 5 === 0;
              return (
                <td key={h.id} className="status-grid__run">
                  {show ? `#${n}` : ''}
                </td>
              );
            })}
          </tr>
        </tfoot>
      </table>
      <ul className="legend status-grid__legend">
        {legend.map((st) => (
          <li key={st}>
            <span className="status-grid__key" style={cellColours(theme, st)} aria-hidden>
              {ICON[st]}
            </span>
            {WORD[st]}
          </li>
        ))}
        {history.length > RUNS && <li className="muted">Last {RUNS} of {history.length} runs</li>}
      </ul>
    </div>
  );
}
