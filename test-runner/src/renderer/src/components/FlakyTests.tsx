import type { RunSummary, SuiteId } from '@shared/types';
import { flakyTests, splitTestId, type FlakyTest } from '../analysis';
import { useChartTheme } from '../theme';

const TOP = 20;
/** The strip shows at most this many recent runs. */
const STRIP = 30;

/** Tests that both failed and passed across recorded runs, then those that failed every time. */
export function FlakyTests({ history, label }: { history: RunSummary[]; label(id: SuiteId): string }) {
  const { flaky, alwaysFailing, recordedRuns } = flakyTests(history);
  if (recordedRuns < 2) {
    return (
      <p className="muted pad">
        Flaky tests show up once at least two runs have recorded their failing tests ({recordedRuns} so far). Runs from before this
        version of the app didn't record them.
      </p>
    );
  }
  return (
    <div className="flaky">
      {flaky.length ? (
        <List tests={flaky.slice(0, TOP)} label={label} />
      ) : (
        <p className="muted pad">No flaky tests: no test both failed and passed in the last {recordedRuns} recorded runs.</p>
      )}
      {flaky.length > TOP && <p className="muted chart-note">Top {TOP} of {flaky.length} flaky tests.</p>}
      {alwaysFailing.length > 0 && (
        <>
          <h4 className="flaky__section">✕ Failing in every recorded run ({alwaysFailing.length})</h4>
          <List tests={alwaysFailing.slice(0, TOP)} label={label} />
        </>
      )}
    </div>
  );
}

function List({ tests, label }: { tests: FlakyTest[]; label(id: SuiteId): string }) {
  const theme = useChartTheme();
  return (
    <ul className="flaky__list">
      {tests.map((t) => {
        const { file, name } = splitTestId(t.id);
        const strip = t.outcomes.map((o, i) => ({ o, run: i + 1 })).filter((x) => x.o !== 'unknown').slice(-STRIP);
        return (
          <li key={`${t.suite}:${t.id}`}>
            <span className="swatch" style={{ background: theme.suite[t.suite] }} title={label(t.suite)} aria-hidden />
            <span className="flaky__name">
              <span>{name}</span>
              <span className="muted">
                {label(t.suite)} · <code>{file}</code>
              </span>
            </span>
            <span className="flaky__rate num">
              failed <strong>{t.failures}</strong> of {t.runs} runs
            </span>
            <span className="flaky__strip" role="img" aria-label={strip.map((x) => `run ${x.run} ${x.o}`).join(', ')}>
              {strip.map((x) => (
                <span
                  key={x.run}
                  className="flaky__cell"
                  title={`Run #${x.run}: ${x.o}`}
                  style={{
                    background: x.o === 'failed' ? theme.failed : theme.passed,
                    color: x.o === 'failed' ? theme.onFill.failed : theme.onFill.passed,
                  }}
                >
                  {x.o === 'failed' ? '✕' : '✓'}
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
