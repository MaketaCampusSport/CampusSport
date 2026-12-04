import { relative } from 'node:path';
import type { Counts, FailedTest, FileResult, SuiteId, SuiteResult } from '@shared/types';

/** The part of Jest's `--json` report we read. Vitest's JSON reporter writes the same shape. */
interface JestAssertion {
  ancestorTitles?: string[];
  title: string;
  status: string;
  duration?: number | null;
  failureMessages?: string[];
}

interface JestFile {
  name: string;
  status: string;
  startTime?: number;
  endTime?: number;
  message?: string;
  assertionResults?: JestAssertion[];
}

interface JestReport {
  testResults?: JestFile[];
}

const SKIPPED = new Set(['pending', 'skipped', 'todo', 'disabled']);

/**
 * Turns a Jest/Vitest JSON report into the app's result model. Paths become relative to `packageDir`.
 * A file that failed before running any test (syntax error, failed import) counts as one failure.
 */
export function parseReport(
  json: unknown,
  suite: SuiteId,
  packageDir: string,
): Pick<SuiteResult, 'counts' | 'files' | 'failures'> {
  const report = (json ?? {}) as JestReport;
  if (!Array.isArray(report.testResults)) throw new Error('not a Jest/Vitest JSON report (no testResults)');

  const counts: Counts = { total: 0, passed: 0, failed: 0, skipped: 0 };
  const files: FileResult[] = [];
  const failures: FailedTest[] = [];

  for (const file of report.testResults) {
    const path = relative(packageDir, file.name).split('\\').join('/');
    const tests = file.assertionResults ?? [];
    let failed = 0;
    for (const t of tests) {
      if (t.status === 'passed') counts.passed++;
      else if (SKIPPED.has(t.status)) counts.skipped++;
      else {
        counts.failed++;
        failed++;
        failures.push({ file: path, ancestors: t.ancestorTitles ?? [], title: t.title, messages: t.failureMessages ?? [] });
      }
    }
    counts.total += tests.length;

    // The whole file failed (e.g. a broken import): no assertions, but a message.
    if (file.status === 'failed' && failed === 0) {
      counts.total++;
      counts.failed++;
      failed = 1;
      failures.push({
        file: path,
        ancestors: [],
        title: '(the test file failed to run)',
        messages: file.message ? [file.message] : [],
      });
    }

    const durationMs =
      file.startTime && file.endTime && file.endTime >= file.startTime
        ? file.endTime - file.startTime
        : tests.reduce((sum, t) => sum + (t.duration ?? 0), 0);
    files.push({ path, status: failed ? 'failed' : 'passed', durationMs: Math.round(durationMs), tests: tests.length, failed });
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  return { counts, files, failures };
}

/** Status of a suite from its exit code and parsed counts. */
export function suiteStatus(exitCode: number | null, counts: Counts): 'passed' | 'failed' {
  return exitCode === 0 && counts.failed === 0 ? 'passed' : 'failed';
}
