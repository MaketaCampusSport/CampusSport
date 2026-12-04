import { describe, expect, it } from 'vitest';
import type { RunSummary, SuiteResult } from '@shared/types';
import { byModule, durationBuckets, flakyTests, moduleOf, splitTestId, type SuiteFile } from './analysis';

const file = (path: string, durationMs: number, over: Partial<SuiteFile> = {}): SuiteFile => ({
  path,
  durationMs,
  status: 'passed',
  tests: 2,
  failed: 0,
  suite: 'backend-unit',
  ...over,
});

describe('moduleOf', () => {
  it.each([
    ['src/modules/auth/x.spec.ts', 'modules/auth'],
    ['src/modules/auth/deep/y.spec.ts', 'modules/auth'],
    ['src/common/c.spec.ts', 'common'],
    ['test/app.e2e-spec.ts', 'test'],
    ['src/features/user/lib.test.ts', 'features/user'],
    ['src/a.spec.ts', '(root)'],
    ['a.spec.ts', '(root)'],
  ])('%s → %s', (path, module) => expect(moduleOf(path)).toBe(module));
});

describe('byModule', () => {
  it('sums per suite and module, heaviest first', () => {
    const rows = byModule([
      file('src/modules/auth/a.spec.ts', 300, { failed: 1, status: 'failed' }),
      file('src/modules/auth/b.spec.ts', 200),
      file('src/common/c.spec.ts', 600),
      file('src/modules/auth/x.test.ts', 100, { suite: 'frontend-unit' }),
    ]);
    expect(rows).toEqual([
      { suite: 'backend-unit', module: 'common', durationMs: 600, files: 1, tests: 2, failed: 0 },
      { suite: 'backend-unit', module: 'modules/auth', durationMs: 500, files: 2, tests: 4, failed: 1 },
      { suite: 'frontend-unit', module: 'modules/auth', durationMs: 100, files: 1, tests: 2, failed: 0 },
    ]);
  });

  it('breaks ties by name', () => {
    expect(byModule([file('src/b/x.ts', 5), file('src/a/x.ts', 5)]).map((m) => m.module)).toEqual(['a', 'b']);
  });
});

describe('durationBuckets', () => {
  it('puts each file in the bucket below its upper bound, by suite', () => {
    const b = durationBuckets([
      file('a', 0),
      file('b', 249),
      file('c', 250),
      file('d', 999, { suite: 'frontend-unit' }),
      file('e', 1000),
      file('f', 3999),
      file('g', 4000),
      file('h', 60_000, { suite: 'frontend-unit' }),
    ]);
    expect(b.map((x) => x.label)).toEqual(['< 0.25 s', '0.25–0.5 s', '0.5–1 s', '1–2 s', '2–4 s', '≥ 4 s']);
    expect(b.map((x) => x.total)).toEqual([2, 1, 1, 1, 1, 2]);
    expect(b[2]).toEqual({ label: '0.5–1 s', total: 1, 'frontend-unit': 1 });
    expect(b[5]).toEqual({ label: '≥ 4 s', total: 2, 'backend-unit': 1, 'frontend-unit': 1 });
  });

  it('returns empty buckets for no files', () => {
    expect(durationBuckets([]).every((x) => x.total === 0)).toBe(true);
  });
});

describe('flakyTests', () => {
  let n = 0;
  const run = (suites: { status?: SuiteResult['status']; failed?: string[]; suite?: 'backend-unit' | 'frontend-unit' }[]): RunSummary => ({
    id: String(++n),
    startedAt: '2026-12-01T10:00:00Z',
    finishedAt: '2026-12-01T10:01:00Z',
    branch: 'main',
    commit: 'abc1234',
    suites: suites.map((s) => ({
      suite: s.suite ?? 'backend-unit',
      status: s.status ?? (s.failed?.length ? 'failed' : 'passed'),
      counts: { total: 10, passed: 10 - (s.failed?.length ?? 0), failed: s.failed?.length ?? 0, skipped: 0 },
      durationMs: 1000,
      ...(s.failed ? { failedTests: s.failed } : {}),
    })),
  });

  it('separates flaky from always-failing tests and ranks by rate, then recency', () => {
    const history = [
      run([{ failed: ['a › x', 'c › z'] }]),
      run([{ failed: ['c › z'] }]),
      run([{ failed: ['b › y', 'c › z'] }]),
      run([{ failed: ['c › z'] }]),
    ];
    const { flaky, alwaysFailing, recordedRuns } = flakyTests(history);
    expect(recordedRuns).toBe(4);
    expect(flaky.map((t) => [t.id, t.failures, t.runs, t.lastFailedRun])).toEqual([
      ['b › y', 1, 4, 3],
      ['a › x', 1, 4, 1],
    ]);
    expect(flaky[1]!.outcomes).toEqual(['failed', 'passed', 'passed', 'passed']);
    expect(alwaysFailing.map((t) => [t.id, t.failures, t.runs])).toEqual([['c › z', 4, 4]]);
  });

  it('skips old entries without failedTests and runs that errored or were cancelled', () => {
    const history = [
      run([{}]), // old entry: no failedTests
      run([{ failed: ['a › x'] }]),
      run([{ status: 'error', failed: [] }]),
      run([{ status: 'cancelled', failed: [] }]),
      run([{ failed: [] }]),
    ];
    const { flaky, recordedRuns } = flakyTests(history);
    expect(recordedRuns).toBe(2);
    expect(flaky).toHaveLength(1);
    expect(flaky[0]).toMatchObject({ id: 'a › x', failures: 1, runs: 2, outcomes: ['unknown', 'failed', 'unknown', 'unknown', 'passed'] });
  });

  it('keeps suites apart and treats a suite missing from a run as unknown', () => {
    const history = [
      run([{ failed: ['a › x'] }, { suite: 'frontend-unit', failed: ['a › x'] }]),
      run([{ failed: [] }]),
    ];
    const { flaky, alwaysFailing } = flakyTests(history);
    expect(flaky.map((t) => t.suite)).toEqual(['backend-unit']);
    expect(alwaysFailing).toMatchObject([{ suite: 'frontend-unit', failures: 1, runs: 1, outcomes: ['failed', 'unknown'] }]);
  });

  it('counts a repeated id once per run', () => {
    const { alwaysFailing } = flakyTests([run([{ failed: ['a › x', 'a › x'] }])]);
    expect(alwaysFailing[0]).toMatchObject({ failures: 1, runs: 1 });
  });
});

describe('splitTestId', () => {
  it('splits the file from the test name', () => {
    expect(splitTestId('src/a.spec.ts › A › works')).toEqual({ file: 'src/a.spec.ts', name: 'A › works' });
    expect(splitTestId('lonely')).toEqual({ file: 'lonely', name: 'lonely' });
  });
});
