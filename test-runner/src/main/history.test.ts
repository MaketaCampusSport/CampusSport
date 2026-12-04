import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RunSummary } from '@shared/types';
import { HISTORY_LIMIT, HistoryStore } from './history';

const run = (n: number): RunSummary => ({
  id: `run-${n}`,
  startedAt: new Date(2026, 11, 1, 10, n).toISOString(),
  finishedAt: new Date(2026, 11, 1, 10, n, 30).toISOString(),
  branch: 'main',
  commit: 'abc1234',
  suites: [{ suite: 'backend-unit', status: 'passed', counts: { total: 1, passed: 1, failed: 0, skipped: 0 }, durationMs: 1000 }],
});

describe('HistoryStore', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'history-'));
    file = join(dir, 'nested', 'history.json');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('is empty before the first run, and creates its folder on the first write', () => {
    const store = new HistoryStore(file);
    expect(store.list()).toEqual([]);
    store.add(run(1));
    expect(store.list().map((r) => r.id)).toEqual(['run-1']);
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it('keeps runs in order, newest last', () => {
    const store = new HistoryStore(file);
    store.add(run(1));
    store.add(run(2));
    expect(new HistoryStore(file).list().map((r) => r.id)).toEqual(['run-1', 'run-2']);
  });

  it(`keeps only the last ${HISTORY_LIMIT} runs`, () => {
    writeFileSync(join(dir, 'h.json'), JSON.stringify(Array.from({ length: HISTORY_LIMIT }, (_, i) => run(i))));
    const store = new HistoryStore(join(dir, 'h.json'));
    const runs = store.add(run(HISTORY_LIMIT));
    expect(runs).toHaveLength(HISTORY_LIMIT);
    expect(runs[0]!.id).toBe('run-1');
    expect(runs.at(-1)!.id).toBe(`run-${HISTORY_LIMIT}`);
  });

  it('respects a smaller limit', () => {
    const store = new HistoryStore(file, 2);
    [1, 2, 3].forEach((n) => store.add(run(n)));
    expect(store.list().map((r) => r.id)).toEqual(['run-2', 'run-3']);
  });

  it('survives a damaged file and starts over', () => {
    writeFileSync(join(dir, 'bad.json'), '{ not json');
    const store = new HistoryStore(join(dir, 'bad.json'));
    expect(store.list()).toEqual([]);
    store.add(run(1));
    expect(store.list()).toHaveLength(1);
  });

  it('treats a file that is not a list as empty', () => {
    writeFileSync(join(dir, 'obj.json'), '{"a":1}');
    expect(new HistoryStore(join(dir, 'obj.json')).list()).toEqual([]);
  });

  it('clear empties the file', () => {
    const store = new HistoryStore(file);
    store.add(run(1));
    store.clear();
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual([]);
  });
});
