import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SuiteId } from '@shared/types';
import { duration } from '../format';
import { useChartTheme } from '../theme';
import { ChartTooltip, type TipRow } from './ChartTooltip';

export interface HBarRow {
  key: string;
  /** Axis label (shortened by the caller). */
  label: string;
  suite: SuiteId;
  durationMs: number;
  /** Tooltip title and extra rows after the duration. */
  title: string;
  details: { name: string; value: string }[];
}

const ROW = 30;

/** Horizontal duration bars, one colour per suite, value at the tip. Used by slowest files and modules. */
export function HBarChart({ rows, suiteLabel, labelWidth = 300 }: { rows: HBarRow[]; suiteLabel(id: SuiteId): string; labelWidth?: number }) {
  const theme = useChartTheme();
  const data = rows.map((r) => ({ ...r, seconds: r.durationMs / 1000 }));
  const tick = { fill: theme.ink2, fontSize: 12 };
  return (
    <div style={{ height: data.length * ROW + 40 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 72, bottom: 4, left: 8 }} barCategoryGap={4}>
          <CartesianGrid horizontal={false} stroke={theme.grid} />
          <XAxis type="number" dataKey="seconds" tick={tick} tickLine={false} axisLine={{ stroke: theme.axis }} tickFormatter={(v: number) => `${v} s`} />
          <YAxis
            type="category"
            dataKey="key"
            width={labelWidth}
            tick={tick}
            tickLine={false}
            axisLine={{ stroke: theme.axis }}
            tickFormatter={(key: string) => data.find((d) => d.key === key)?.label ?? key}
          />
          <Tooltip
            cursor={{ fill: theme.grid, opacity: 0.5 }}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
              if (!row) return null;
              const rows: TipRow[] = [
                { key: 'time', color: theme.suite[row.suite], value: duration(row.durationMs), name: suiteLabel(row.suite) },
                ...row.details.map((d) => ({ key: d.name, color: 'transparent', value: d.value, name: d.name })),
              ];
              return <ChartTooltip title={row.title} rows={rows} />;
            }}
          />
          <Bar dataKey="seconds" barSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.key} fill={theme.suite[d.suite]} />
            ))}
            <LabelList dataKey="durationMs" position="right" fill={theme.ink} fontSize={12} formatter={(v: unknown) => duration(Number(v))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
