import type { FileResult, RunSummary, SuiteId } from '@shared/types';

export type SuiteFile = FileResult & { suite: SuiteId };

/** The folder a test file belongs to, without a leading src/, at most two levels deep. */
export function moduleOf(path: string): string {
  const dirs = path.split('/').slice(0, -1);
  if (dirs[0] === 'src') dirs.shift();
  return dirs.length ? dirs.slice(0, 2).join('/') : '(root)';
}

export interface ModuleTime {
  suite: SuiteId;
  module: string;
  durationMs: number;
  files: number;
  tests: number;
  failed: number;
}

/** Time, files, tests and failures per suite and module, heaviest first. */
export function byModule(files: readonly SuiteFile[]): ModuleTime[] {
  const map = new Map<string, ModuleTime>();
  for (const f of files) {
    const module = moduleOf(f.path);
    const key = `${f.suite}\u0000${module}`;
    const m = map.get(key) ?? { suite: f.suite, module, durationMs: 0, files: 0, tests: 0, failed: 0 };
    m.durationMs += f.durationMs;
    m.files++;
    m.tests += f.tests;
    m.failed += f.failed;
    map.set(key, m);
  }
  return [...map.values()].sort((a, b) => b.durationMs - a.durationMs || a.module.localeCompare(b.module));
}

/** Upper bounds in ms; the last bucket is open-ended. */
export const BUCKETS = [
  { label: '< 0.25 s', max: 250 },
  { label: '0.25–0.5 s', max: 500 },
  { label: '0.5–1 s', max: 1000 },
  { label: '1–2 s', max: 2000 },
  { label: '2–4 s', max: 4000 },
  { label: '≥ 4 s', max: Infinity },
] as const;

export type Bucket = { label: string; total: number } & Partial<Record<SuiteId, number>>;

/** How many files of each suite fall in each duration bucket. */
export function durationBuckets(files: readonly SuiteFile[]): Bucket[] {
  const buckets: Bucket[] = BUCKETS.map((b) => ({ label: b.label, total: 0 }));
  for (const f of files) {
    const i = BUCKETS.findIndex((b) => f.durationMs < b.max);
    const bucket = buckets[i]!;
    bucket[f.suite] = (bucket[f.suite] ?? 0) + 1;
    bucket.total++;
  }
  return buckets;
}

export type Outcome = 'passed' | 'failed' | 'unknown';

export interface FlakyTest {
  id: string;
  suite: SuiteId;
  /** Runs where it failed / runs where its suite finished with recorded failures. */
  failures: number;
  runs: number;
  /** 1-based run number in the history. */
  lastFailedRun: number;
  /** One entry per history run, oldest first: unknown where the suite didn't run or wasn't recorded. */
  outcomes: Outcome[];
}

/**
 * Tests that failed in some runs and passed in others. Only runs that recorded failing test names and
 * whose suite finished (passed or failed) count; a test missing from such a run's failures passed there.
 */
export function flakyTests(history: readonly RunSummary[]): { flaky: FlakyTest[]; alwaysFailing: FlakyTest[]; recordedRuns: number } {
  const tests = new Map<string, FlakyTest>();
  let recordedRuns = 0;
  history.forEach((run, i) => {
    let recorded = false;
    for (const s of run.suites) {
      if (!s.failedTests || (s.status !== 'passed' && s.status !== 'failed')) continue;
      recorded = true;
      for (const id of new Set(s.failedTests)) {
        const key = `${s.suite}\u0000${id}`;
        const t = tests.get(key) ?? { id, suite: s.suite, failures: 0, runs: 0, lastFailedRun: 0, outcomes: [] };
        t.failures++;
        t.lastFailedRun = i + 1;
        tests.set(key, t);
      }
    }
    if (recorded) recordedRuns++;
  });

  for (const t of tests.values()) {
    t.outcomes = history.map((run) => {
      const s = run.suites.find((x) => x.suite === t.suite);
      if (!s?.failedTests || (s.status !== 'passed' && s.status !== 'failed')) return 'unknown';
      return s.failedTests.includes(t.id) ? 'failed' : 'passed';
    });
    t.runs = t.outcomes.filter((o) => o !== 'unknown').length;
  }

  const all = [...tests.values()];
  const rank = (a: FlakyTest, b: FlakyTest) => b.failures / b.runs - a.failures / a.runs || b.lastFailedRun - a.lastFailedRun || a.id.localeCompare(b.id);
  return {
    flaky: all.filter((t) => t.failures < t.runs).sort(rank),
    alwaysFailing: all.filter((t) => t.failures === t.runs).sort(rank),
    recordedRuns,
  };
}

/** "file › describe › title" → its parts, for display. */
export function splitTestId(id: string): { file: string; name: string } {
  const [file, ...rest] = id.split(' › ');
  return { file: file ?? id, name: rest.join(' › ') || id };
}
