import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SuiteId, SuiteInfo } from '@shared/types';
import { LOG_LIMIT, type LogStore } from '../logStore';
import { useChartTheme } from '../theme';

const LINE = 18;
const OVERSCAN = 20;

interface Props {
  store: LogStore;
  /** Changes whenever lines are appended. */
  version: number;
  suites: SuiteInfo[];
  running: boolean;
}

/** The live log, windowed: only the visible lines are in the DOM, so 20,000 lines stay smooth. */
export function LogsView({ store, version, suites, running }: Props) {
  const theme = useChartTheme();
  const [suite, setSuite] = useState<SuiteId | 'all'>('all');
  const [search, setSearch] = useState('');
  const [stderrOnly, setStderrOnly] = useState(false);
  const [follow, setFollow] = useState(true);
  const [copied, setCopied] = useState(false);
  const query = useDeferredValue(search.trim().toLowerCase());

  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(400);

  const lines = useMemo(
    () =>
      store.lines.filter(
        (l) =>
          (suite === 'all' || l.suite === suite) &&
          (!stderrOnly || l.stream === 'stderr') &&
          (!query || l.text.toLowerCase().includes(query)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, version, suite, stderrOnly, query],
  );

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keep following the end while the reader hasn't scrolled up.
  useLayoutEffect(() => {
    const el = box.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [lines, follow, height]);

  const onScroll = () => {
    const el = box.current!;
    setScrollTop(el.scrollTop);
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < LINE * 2;
    if (atEnd !== follow) setFollow(atEnd);
  };

  const first = Math.max(0, Math.floor(scrollTop / LINE) - OVERSCAN);
  const last = Math.min(lines.length, Math.ceil((scrollTop + height) / LINE) + OVERSCAN);
  const visible = lines.slice(first, last);

  const copy = async () => {
    await navigator.clipboard.writeText(lines.map((l) => l.text).join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="logs">
      <div className="filters">
        <label>
          Suite{' '}
          <select value={suite} onChange={(e) => setSuite(e.target.value as SuiteId | 'all')}>
            <option value="all">All suites</option>
            {suites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <input
          type="search"
          className="search"
          placeholder="Search the log"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label className="check">
          <input type="checkbox" checked={stderrOnly} onChange={(e) => setStderrOnly(e.target.checked)} /> stderr only
        </label>
        <span className="spacer" />
        <span className="muted">
          {lines.length.toLocaleString('en-US')} lines
          {store.lines.length >= LOG_LIMIT && ` (last ${LOG_LIMIT.toLocaleString('en-US')} kept)`}
        </span>
        <button className="button" onClick={() => void copy()} disabled={!lines.length}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        {!follow && (
          <button className="button" onClick={() => setFollow(true)}>
            ↓ Follow
          </button>
        )}
      </div>

      <div className={`log ansi ansi--${theme.mode}`} ref={box} onScroll={onScroll} tabIndex={0} aria-label="Test output">
        {lines.length === 0 ? (
          <p className="muted pad">{running ? 'Waiting for output…' : store.lines.length ? 'No line matches the filters.' : 'Press Run to see the output here.'}</p>
        ) : (
          <div style={{ height: lines.length * LINE, position: 'relative' }}>
            <div style={{ transform: `translateY(${first * LINE}px)` }}>
              {visible.map((l) => (
                <div key={l.id} className={`log__line log__line--${l.stream}`}>
                  <span className="log__suite" style={{ borderColor: theme.suite[l.suite] }}>
                    {l.suite}
                  </span>
                  {/* ansi_up escapes the text; it only adds colour spans. */}
                  <span dangerouslySetInnerHTML={{ __html: l.html || ' ' }} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
