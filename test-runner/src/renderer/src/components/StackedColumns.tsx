import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SuiteId } from '@shared/types';
import { useChartTheme } from '../theme';
import { ChartTooltip } from './ChartTooltip';

export type ColumnDatum = { x: string; total: number } & Partial<Record<SuiteId, number>>;

interface Props {
  data: ColumnDatum[];
  suites: SuiteId[];
  label(id: SuiteId): string;
  /** Tooltip title for a column. */
  title(d: ColumnDatum): string;
  /** Unit after counts in the tooltip, e.g. "files". */
  unit: string;
  height?: number;
  /** Print the total on each column's cap (skipped for zero). */
  capLabels?: boolean;
}

/** Path of a column with 4 px rounded top corners and a square base. */
function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/** Counts per category, stacked by suite with 2 px surface gaps; the top segment carries the rounded end. */
export function StackedColumns({ data, suites, label, title, unit, height = 240, capLabels = true }: Props) {
  const theme = useChartTheme();
  const tick = { fill: theme.ink2, fontSize: 12 };
  const topOf = (d: ColumnDatum) => [...suites].reverse().find((s) => (d[s] ?? 0) > 0);

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 20, right: 12, bottom: 4, left: 0 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke={theme.grid} />
          <XAxis dataKey="x" tick={tick} tickLine={false} axisLine={{ stroke: theme.axis }} interval="preserveStartEnd" />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: theme.grid, opacity: 0.5 }}
            content={({ active, payload }) => {
              const d = active ? (payload?.[0]?.payload as ColumnDatum | undefined) : undefined;
              if (!d) return null;
              return (
                <ChartTooltip
                  title={title(d)}
                  rows={[
                    ...suites
                      .filter((s) => (d[s] ?? 0) > 0)
                      .map((s) => ({ key: s, color: theme.suite[s], value: `${d[s]} ${unit}`, name: label(s) })),
                    ...(d.total === 0 ? [{ key: 'none', color: 'transparent', value: `0 ${unit}`, name: '' }] : []),
                  ]}
                />
              );
            }}
          />
          {suites.map((s) => (
            <Bar
              key={s}
              dataKey={s}
              stackId="all"
              fill={theme.suite[s]}
              maxBarSize={24}
              isAnimationActive={false}
              shape={(props: unknown) => {
                const { x, y, width, height: h, payload } = props as { x: number; y: number; width: number; height: number; payload: ColumnDatum };
                if (!h || h <= 0) return <g />;
                const top = topOf(payload) === s;
                // 2 px of surface between stacked segments: each segment leaves its top 2 px empty.
                const gap = top ? 0 : 2;
                return (
                  <g>
                    {top ? (
                      <path d={topRounded(x, y, width, h, 4)} fill={theme.suite[s]} />
                    ) : (
                      <rect x={x} y={y + gap} width={width} height={Math.max(0, h - gap)} fill={theme.suite[s]} />
                    )}
                    {top && capLabels && payload.total > 0 && (
                      <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={12} fill={theme.ink}>
                        {payload.total}
                      </text>
                    )}
                  </g>
                );
              }}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
