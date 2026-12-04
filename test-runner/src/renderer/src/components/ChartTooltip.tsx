export interface TipRow {
  key: string;
  color: string;
  name: string;
  value: string;
}

/** Values lead, names follow; each row keyed with a short line of the series colour. */
export function ChartTooltip({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="tip">
      <div className="tip__title">{title}</div>
      {rows.map((r) => (
        <div className="tip__row" key={r.key}>
          <span className="tip__key" style={{ background: r.color }} aria-hidden />
          <strong>{r.value}</strong>
          <span className="muted">{r.name}</span>
        </div>
      ))}
    </div>
  );
}
