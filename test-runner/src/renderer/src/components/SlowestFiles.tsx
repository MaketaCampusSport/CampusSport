import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { FileResult, SuiteId } from '@shared/types';
import { duration, shortPath } from '../format';
import { useChartTheme } from '../theme';
import { ChartTooltip } from './ChartTooltip';

const TOP = 15;
const ROW = 30;

interface Props {
  files: (FileResult & { suite: SuiteId })[];
  label(id: SuiteId): string;
}

export function SlowestFiles({ files, label }: Props) {
  const theme = useChartTheme();
  const data = [...files]
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, TOP)
    .map((f) => ({ ...f, key: `${f.suite}:${f.path}`, seconds: f.durationMs / 1000 }));
  if (!data.length) return <p className="muted pad">No file timings in the report.</p>;

  const tick = { fill: theme.ink2, fontSize: 12 };
  return (
    <div style={{ height: data.length * ROW + 40 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 72, bottom: 4, left: 8 }} barCategoryGap={4}>
          <CartesianGrid horizontal={false} stroke={theme.grid} />
          <XAxis
            type="number"
            dataKey="seconds"
            tick={tick}
            tickLine={false}
            axisLine={{ stroke: theme.axis }}
            tickFormatter={(v: number) => `${v} s`}
          />
          <YAxis
            type="category"
            dataKey="key"
            width={300}
            tick={tick}
            tickLine={false}
            axisLine={{ stroke: theme.axis }}
            tickFormatter={(key: string) => shortPath(key.slice(key.indexOf(':') + 1))}
          />
          <Tooltip
            cursor={{ fill: theme.grid, opacity: 0.5 }}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
              if (!row) return null;
              return (
                <ChartTooltip
                  title={row.path}
                  rows={[
                    { key: 'time', color: theme.suite[row.suite], value: duration(row.durationMs), name: label(row.suite) },
                    { key: 'tests', color: 'transparent', value: String(row.tests), name: row.failed ? `tests, ${row.failed} failed` : 'tests' },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="seconds" barSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.key} fill={theme.suite[d.suite]} />
            ))}
            <LabelList
              dataKey="durationMs"
              position="right"
              fill={theme.ink}
              fontSize={12}
              formatter={(v: unknown) => duration(Number(v))}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
