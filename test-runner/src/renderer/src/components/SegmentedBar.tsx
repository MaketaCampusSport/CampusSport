import type { Counts } from '@shared/types';
import { number } from '../format';
import { useChartTheme } from '../theme';

const PARTS = ['passed', 'failed', 'skipped'] as const;
const NAMES = { passed: 'passed', failed: 'failed', skipped: 'skipped' };

/** A tall segmented bar: one whole (the suite's tests) split into passed, failed and skipped. */
export function SegmentedBar({ counts }: { counts: Counts }) {
  const theme = useChartTheme();
  const parts = PARTS.filter((k) => counts[k] > 0);
  const name = parts.map((k) => `${number(counts[k])} ${NAMES[k]}`).join(', ');
  return (
    <div className="segbar" role="img" aria-label={name}>
      {parts.map((k) => {
        const share = counts[k] / counts.total;
        // Print the count only where it fits (about 7 px per digit plus padding).
        const fits = share * 100 >= String(counts[k]).length * 1.6 + 2;
        return (
          <div
            key={k}
            className="segbar__part"
            title={`${number(counts[k])} ${NAMES[k]} (${(share * 100).toFixed(1)}%)`}
            style={{ flexGrow: counts[k], background: theme[k], color: theme.onFill[k] }}
          >
            {fits && number(counts[k])}
          </div>
        );
      })}
    </div>
  );
}
