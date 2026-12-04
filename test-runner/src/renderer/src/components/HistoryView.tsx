import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { RunSummary, SuiteId, SuiteInfo } from '@shared/types';
import { dateTime, duration, number } from '../format';
import { useChartTheme } from '../theme';
import { ChartTooltip } from './ChartTooltip';
import { FailuresPerRun } from './FailuresPerRun';
import { FlakyTests } from './FlakyTests';
import { Legend } from './ResultsView';
import { StatusBadge } from './StatusBadge';
import { StatusGrid } from './StatusGrid';

interface Props {
  suites: SuiteInfo[];
  history: RunSummary[];
  onClear(): void;
}

type Point = { run: number; when: string; commit: string | null } & Partial<Record<SuiteId, number>>;
type SuiteRun = RunSummary['suites'][number];

/** One point per run; a suite with no tests in a run leaves a gap. */
function series(history: RunSummary[], metric: (s: SuiteRun) => number): Point[] {
  return history.map((h, i) => {
    const p: Point = { run: i + 1, when: h.finishedAt, commit: h.commit };
    for (const s of h.suites) if (s.counts.total > 0) p[s.suite] = metric(s);
    return p;
  });
}

/** Pass rate and duration per run, one line per suite. Two charts, never two y-axes. */
export function HistoryView({ suites, history, onClear }: Props) {
  const theme = useChartTheme();
  if (!history.length) {
    return (
      <div className="empty">
        <p className="empty__title">No runs recorded yet</p>
        <p>Each finished run adds a point here.</p>
      </div>
    );
  }

  const present = suites.filter((s) => history.some((h) => h.suites.some((x) => x.suite === s.id && x.counts.total > 0)));
  const rate = series(history, (s) => Math.round((s.counts.passed / s.counts.total) * 1000) / 10);
  const time = series(history, (s) => Math.round(s.durationMs / 100) / 10);
  const count = series(history, (s) => s.counts.total);

  const label = (id: SuiteId) => suites.find((s) => s.id === id)?.label ?? id;
  const legend = present.map((s) => ({ color: theme.suite[s.id], label: s.label }));

  return (
    <div className="history">
      <div className="filters">
        <span className="muted">
          {history.length} run{history.length === 1 ? '' : 's'} stored on this computer (the last 100 are kept).
        </span>
        <span className="spacer" />
        <button className="button" onClick={onClear}>
          Clear history
        </button>
      </div>

      <div className="card">
        <div className="card__head">
          <h3>Status by run</h3>
        </div>
        <StatusGrid suites={suites} history={history} />
      </div>

      <div className="grid2">
        <div className="card">
          <div className="card__head">
            <h3>Pass rate</h3>
            {legend.length > 1 && <Legend items={legend} line />}
          </div>
          <Trend data={rate} suites={present} unit="%" domain={[0, 100]} format={(v) => `${v}%`} label={label} />
        </div>
        <div className="card">
          <div className="card__head">
            <h3>Duration</h3>
            {legend.length > 1 && <Legend items={legend} line />}
          </div>
          <Trend data={time} suites={present} unit="s" format={(v) => duration(v * 1000)} label={label} />
        </div>
        <div className="card">
          <div className="card__head">
            <h3>Test count</h3>
            {legend.length > 1 && <Legend items={legend} line />}
          </div>
          <Trend data={count} suites={present} unit="" format={(v) => `${number(v)} tests`} label={label} />
        </div>
        <div className="card">
          <div className="card__head">
            <h3>Failed tests per run</h3>
            {legend.length > 1 && <Legend items={legend} />}
          </div>
          <FailuresPerRun history={history} suites={present.map((s) => s.id)} label={label} />
        </div>
      </div>

      <div className="card">
        <div className="card__head">
          <h3>Flaky tests</h3>
          <span className="muted">From the failing tests each run recorded</span>
        </div>
        <FlakyTests history={history} label={label} />
      </div>

      <div className="card">
        <div className="card__head">
          <h3>Runs</h3>
        </div>
        <div className="table-wrap">
          <table className="runs">
            <thead>
              <tr>
                <th>#</th>
                <th>Finished</th>
                <th>Commit</th>
                {present.map((s) => (
                  <th key={s.id}>{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...history].reverse().map((h, i) => (
                <tr key={h.id}>
                  <td className="num">{history.length - i}</td>
                  <td>{dateTime(h.finishedAt)}</td>
                  <td>
                    <code>{h.commit ?? '–'}</code> <span className="muted">{h.branch ?? ''}</span>
                  </td>
                  {present.map((s) => {
                    const r = h.suites.find((x) => x.suite === s.id);
                    return (
                      <td key={s.id}>
                        {r ? (
                          <span className="run-cell">
                            <StatusBadge status={r.status} />
                            {r.counts.total > 0 && (
                              <span className="num">
                                {number(r.counts.passed)}/{number(r.counts.total)} · {duration(r.durationMs)}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface TrendProps {
  data: Point[];
  suites: SuiteInfo[];
  unit: string;
  domain?: [number, number];
  format(v: number): string;
  label(id: SuiteId): string;
}

function Trend({ data, suites, unit, domain, format, label }: TrendProps) {
  const theme = useChartTheme();
  const tick = { fill: theme.ink2, fontSize: 12 };
  return (
    <div style={{ height: 260 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke={theme.grid} />
          <XAxis dataKey="run" tick={tick} tickLine={false} axisLine={{ stroke: theme.axis }} tickFormatter={(v: number) => `#${v}`} />
          <YAxis
            tick={tick}
            tickLine={false}
            axisLine={false}
            width={48}
            domain={domain ?? [0, 'auto']}
            allowDecimals={unit !== ''}
            tickFormatter={(v: number) => (unit === '%' ? `${v}%` : unit ? `${v} ${unit}` : number(v))}
          />
          <Tooltip
            cursor={{ stroke: theme.axis, strokeWidth: 1 }}
            content={({ active, payload }) => {
              const point = active ? (payload?.[0]?.payload as Point | undefined) : undefined;
              if (!point) return null;
              return (
                <ChartTooltip
                  title={`Run #${point.run} · ${dateTime(point.when)}${point.commit ? ` · ${point.commit}` : ''}`}
                  rows={suites
                    .filter((s) => point[s.id] !== undefined)
                    .map((s) => ({ key: s.id, color: theme.suite[s.id], name: label(s.id), value: format(point[s.id]!) }))}
                />
              );
            }}
          />
          {suites.map((s) => (
            <Line
              key={s.id}
              type="monotone"
              dataKey={s.id}
              name={s.label}
              stroke={theme.suite[s.id]}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              dot={{ r: 4, fill: theme.suite[s.id], stroke: theme.surface, strokeWidth: 2 }}
              activeDot={{ r: 5, fill: theme.suite[s.id], stroke: theme.surface, strokeWidth: 2 }}
              connectNulls
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
