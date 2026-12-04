import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LogLine, ProgressEvent, RunSummary, StatusEvent, SuiteResult } from '@shared/types';
import { Runner } from './runner';

/**
 * The runner against a fake checkout: backend/node_modules/jest/bin/jest.js and
 * frontend/node_modules/vitest/vitest.mjs are small scripts that print output and write a report.
 */
const JEST = `
const out = process.argv.find((a) => a.startsWith('--outputFile=')).slice('--outputFile='.length);
console.log('\\u001b[32mPASS\\u001b[39m src/a.spec.ts');
console.log('FAIL src/b.spec.ts (1.2 s)');
console.log('Tests:       1 failed, 1 passed, 2 total');
console.error('a warning');
process.stdout.write('no newline at the end');
if (process.env.JEST_JUNIT_OUTPUT_FILE) require('node:fs').writeFileSync(process.env.JEST_JUNIT_OUTPUT_FILE, '<testsuites/>');
require('node:fs').writeFileSync(out, JSON.stringify({ testResults: [
  { name: process.cwd() + '/src/a.spec.ts', status: 'failed', startTime: 1000, endTime: 1250, assertionResults: [
    { ancestorTitles: ['A'], title: 'works', status: 'passed', duration: 5 },
    { ancestorTitles: ['A'], title: 'breaks', status: 'failed', duration: 7, failureMessages: ['boom'] },
  ] },
] }));
process.exit(1);
`;

// Starts a grandchild (like a Vitest worker) and waits; both pids go to pids.txt.
const HANG = `
const { spawn } = require('node:child_process');
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
require('node:fs').writeFileSync(require('node:path').join(process.cwd(), 'pids.txt'), process.pid + ' ' + child.pid);
console.log('started');
setInterval(() => {}, 1000);
`;

// Exits without writing a report, like Jest when the database is down.
const CRASH = `console.error('connect ECONNREFUSED 127.0.0.1:5432'); process.exit(1);`;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('Runner', () => {
  let root: string;
  let logs: LogLine[];
  let statuses: StatusEvent[];
  let results: SuiteResult[];
  let progress: ProgressEvent[];
  let finished: Promise<RunSummary>;
  let runner: Runner;

  const write = (rel: string, body: string) => {
    const file = join(root, rel);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, body);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'runner-'));
    logs = [];
    statuses = [];
    results = [];
    progress = [];
    let done!: (s: RunSummary) => void;
    finished = new Promise((resolve) => (done = resolve));
    runner = new Runner({
      repoRoot: root,
      tmpDir: join(root, 'tmp'),
      nodePath: process.execPath,
      logIntervalMs: 5,
      expectedFiles: (id) => (id === 'backend-unit' ? 3 : null),
      events: {
        log: (lines) => logs.push(...lines),
        progress: (e) => progress.push(e),
        status: (e) => statuses.push(e),
        suiteResult: (r) => results.push(r),
        runFinished: done,
      },
    });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('runs a suite, streams its output line by line and parses the report', async () => {
    write('backend/node_modules/jest/bin/jest.js', JEST);
    expect(runner.start(['backend-unit'])).toEqual({ ok: true });
    expect(runner.isRunning).toBe(true);
    const summary = await finished;

    const out = logs.filter((l) => l.stream !== 'system').map((l) => [l.stream, l.text]);
    expect(out).toEqual(
      expect.arrayContaining([
        ['stdout', '\u001b[32mPASS\u001b[39m src/a.spec.ts'],
        ['stderr', 'a warning'],
        ['stdout', 'no newline at the end'],
      ]),
    );
    expect(statuses.map((s) => s.status)).toEqual(['queued', 'running', 'failed']);
    expect(results[0]).toMatchObject({
      suite: 'backend-unit',
      status: 'failed',
      exitCode: 1,
      counts: { total: 2, passed: 1, failed: 1, skipped: 0 },
      files: [{ path: 'src/a.spec.ts', durationMs: 250 }],
      failures: [{ title: 'breaks', messages: ['boom'] }],
    });
    expect(summary.suites).toEqual([
      {
        suite: 'backend-unit',
        status: 'failed',
        counts: results[0]!.counts,
        durationMs: results[0]!.durationMs,
        files: 1,
        failedTests: ['src/a.spec.ts › A › breaks'],
      },
    ]);
    // Finished files are counted from the PASS/FAIL lines, against the total from the last run.
    expect(progress).toEqual([
      { suite: 'backend-unit', done: 0, failed: 0, expected: 3 },
      { suite: 'backend-unit', done: 1, failed: 0, expected: 3 },
      { suite: 'backend-unit', done: 2, failed: 1, expected: 3 },
    ]);
    expect(runner.isRunning).toBe(false);
    expect(results[0]!.junit).toBe(join(root, 'reports', 'junit', 'backend-unit.xml'));
    expect(runner.lastResults).toEqual(results);
  });

  it('deletes an old JUnit file first, so a crashed suite has none', async () => {
    write('backend/node_modules/jest/bin/jest.js', CRASH);
    write('reports/junit/backend-e2e.xml', '<old/>');
    runner.start(['backend-e2e']);
    await finished;
    expect(results[0]).toMatchObject({ status: 'error', junit: null });
    const summary = await finished;
    // No report: nothing to count, so the history entry has no file total or failing tests.
    expect(summary.suites[0]).not.toHaveProperty('files');
    expect(summary.suites[0]).not.toHaveProperty('failedTests');
    expect(existsSync(join(root, 'reports', 'junit', 'backend-e2e.xml'))).toBe(false);
  });

  it('passes the extra environment for a suite and logs its note', async () => {
    write('backend/node_modules/jest/bin/jest.js', `console.log('DB=' + process.env.TEST_DATABASE_URL); process.exit(1);`);
    const withDb = new Runner({
      repoRoot: root,
      tmpDir: join(root, 'tmp'),
      nodePath: process.execPath,
      logIntervalMs: 5,
      suiteEnv: (id): { env: Record<string, string>; note?: string } => (id === 'backend-e2e' ? { env: { TEST_DATABASE_URL: 'postgres://u:p@h/x_test' }, note: 'Test database: x_test' } : { env: {} }),
      events: { log: (lines) => logs.push(...lines), status: () => {}, suiteResult: () => {}, runFinished: () => done() },
    });
    let done!: () => void;
    const finishedHere = new Promise<void>((resolve) => (done = resolve));
    withDb.start(['backend-e2e']);
    await finishedHere;
    expect(logs.map((l) => l.text)).toEqual(expect.arrayContaining(['Test database: x_test', 'DB=postgres://u:p@h/x_test']));
  });

  it('marks a suite that wrote no report as an error, with its last output', async () => {
    write('backend/node_modules/jest/bin/jest.js', CRASH);
    runner.start(['backend-e2e']);
    await finished;
    expect(results[0]).toMatchObject({ status: 'error', exitCode: 1 });
    expect(results[0]!.error).toContain('ECONNREFUSED');
  });

  it('reports missing node_modules without starting anything', async () => {
    runner.start(['frontend-unit']);
    await finished;
    expect(results[0]!.status).toBe('error');
    expect(results[0]!.error).toMatch(/node_modules is missing/);
  });

  it('refuses a second run, an empty selection, and a missing node', async () => {
    write('backend/node_modules/jest/bin/jest.js', JEST);
    expect(runner.start([])).toMatchObject({ ok: false });
    runner.start(['backend-unit']);
    expect(runner.start(['backend-unit'])).toEqual({ ok: false, error: 'A run is already in progress.' });
    await finished;
    const noNode = new Runner({ repoRoot: root, tmpDir: root, nodePath: null, events: {} as never });
    expect(noNode.start(['backend-unit'])).toMatchObject({ ok: false, error: expect.stringMatching(/Node\.js was not found/) });
  });

  it.skipIf(process.platform === 'win32')(
    'cancel stops the suite and its worker processes, and skips the suites after it',
    async () => {
      write('frontend/node_modules/vitest/vitest.mjs', HANG.replace(/require\(/g, 'process.getBuiltinModule('));
      write('backend/node_modules/jest/bin/jest.js', JEST);
      runner.start(['frontend-unit', 'backend-unit']);
      const pidsFile = join(root, 'frontend', 'pids.txt');
      await waitFor(() => {
        try {
          return readFileSync(pidsFile, 'utf8').includes(' ');
        } catch {
          return false;
        }
      });
      const [parent, worker] = readFileSync(pidsFile, 'utf8').split(' ').map(Number) as [number, number];
      expect(alive(worker)).toBe(true);

      runner.cancel();
      const summary = await finished;
      expect(summary.suites.map((s) => [s.suite, s.status])).toEqual([
        ['frontend-unit', 'cancelled'],
        ['backend-unit', 'cancelled'],
      ]);
      await waitFor(() => !alive(parent) && !alive(worker));
    },
    15_000,
  );
});

async function waitFor(check: () => boolean, timeoutMs = 8000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
