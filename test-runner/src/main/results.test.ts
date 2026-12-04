import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseReport, suiteStatus } from './results';

// Real reports from `backend` (Jest) and `frontend` (Vitest), trimmed, with the checkout path replaced by
// /repo. In the Jest one a test was turned into a failure, one into a skip, and a file that failed to load
// was added; the Vitest failure is the real time-dependent check-in test.
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(__dirname, '__fixtures__', name), 'utf8'));

describe('parseReport – Jest', () => {
  const report = parseReport(fixture('jest-report.json'), 'backend-unit', '/repo/backend');

  it('counts passed, failed and skipped tests, and a file that failed to load as one failure', () => {
    expect(report.counts).toEqual({ total: 7, passed: 4, failed: 2, skipped: 1 });
  });

  it('lists files with paths relative to the package, sorted', () => {
    expect(report.files.map((f) => [f.path, f.status, f.tests, f.failed])).toEqual([
      ['src/modules/broken/broken.spec.ts', 'failed', 0, 1],
      ['src/modules/quota/quota.service.spec.ts', 'failed', 3, 1],
      ['src/modules/settings/settings.service.spec.ts', 'passed', 3, 0],
    ]);
  });

  it('takes each file duration from its start and end time', () => {
    const quota = report.files.find((f) => f.path.includes('quota'))!;
    expect(quota.durationMs).toBe(433);
    expect(report.files[0]!.durationMs).toBe(40);
  });

  it('keeps the failing test with its describe blocks and message', () => {
    expect(report.failures[0]).toMatchObject({
      file: 'src/modules/quota/quota.service.spec.ts',
      ancestors: ['QuotaService (BR-01, BR-02, FR-27)'],
      title: 'counters return the stored row',
    });
    expect(report.failures[0]!.messages[0]).toContain('toEqual');
    expect(report.failures[1]).toMatchObject({
      file: 'src/modules/broken/broken.spec.ts',
      title: '(the test file failed to run)',
      messages: [expect.stringContaining("Cannot find module './missing'")],
    });
  });
});

describe('parseReport – Vitest', () => {
  const report = parseReport(fixture('vitest-report.json'), 'frontend-unit', '/repo/frontend');

  it('reads the same shape as Jest', () => {
    expect(report.counts).toEqual({ total: 5, passed: 3, failed: 1, skipped: 1 });
    expect(report.files.map((f) => f.path)).toEqual(['src/lib/format.test.ts', 'src/test/emergencyBlock.test.tsx']);
    expect(report.failures).toHaveLength(1);
    expect(report.failures[0]!.title).toMatch(/check-in/);
  });

  it('rounds fractional durations', () => {
    expect(report.files.every((f) => Number.isInteger(f.durationMs))).toBe(true);
  });
});

describe('parseReport – edge cases', () => {
  it('rejects something that is not a report', () => {
    expect(() => parseReport({}, 'backend-unit', '/repo/backend')).toThrow(/no testResults/);
    expect(() => parseReport(null, 'backend-unit', '/repo/backend')).toThrow(/no testResults/);
  });

  it('sums test durations when the file has no timestamps', () => {
    const report = parseReport(
      {
        testResults: [
          {
            name: '/repo/backend/a.spec.ts',
            status: 'passed',
            assertionResults: [
              { title: 'a', status: 'passed', duration: 12 },
              { title: 'b', status: 'todo', duration: null },
              { title: 'c', status: 'passed', duration: 30 },
            ],
          },
        ],
      },
      'backend-unit',
      '/repo/backend',
    );
    expect(report.files[0]).toMatchObject({ path: 'a.spec.ts', durationMs: 42, tests: 3 });
    expect(report.counts).toEqual({ total: 3, passed: 2, failed: 0, skipped: 1 });
  });

  it('an empty report has zero counts', () => {
    expect(parseReport({ testResults: [] }, 'frontend-unit', '/x')).toEqual({
      counts: { total: 0, passed: 0, failed: 0, skipped: 0 },
      files: [],
      failures: [],
    });
  });
});

describe('suiteStatus', () => {
  const ok = { total: 2, passed: 2, failed: 0, skipped: 0 };
  it('passes only with exit 0 and no failures', () => {
    expect(suiteStatus(0, ok)).toBe('passed');
    expect(suiteStatus(1, ok)).toBe('failed');
    expect(suiteStatus(null, ok)).toBe('failed');
    expect(suiteStatus(0, { ...ok, failed: 1 })).toBe('failed');
  });
});
