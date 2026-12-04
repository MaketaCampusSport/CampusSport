import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { LogLine, ProgressEvent, RunSummary, StartResult, StatusEvent, SuiteId, SuiteResult } from '@shared/types';
import { Batcher, LineSplitter, Tail } from './lines';
import { fileOutcome, testId } from './progress';
import { parseReport, suiteStatus } from './results';
import { suiteCommand } from './suites';

export interface RunnerEvents {
  log(lines: LogLine[]): void;
  status(event: StatusEvent): void;
  suiteResult(result: SuiteResult): void;
  runFinished(summary: RunSummary): void;
  /** A test file finished (and once at the start of each suite). */
  progress?(event: ProgressEvent): void;
}

export interface RunnerOptions {
  repoRoot: string;
  /** Where the JSON reports are written while a suite runs. */
  tmpDir: string;
  /** Path of `node`, or null when it was not found (every run then fails with a clear message). */
  nodePath: string | null;
  events: RunnerEvents;
  /** Extra environment variables for one suite (e.g. TEST_DATABASE_URL), and a line to log about them. */
  suiteEnv?: (id: SuiteId) => { env: Record<string, string>; note?: string };
  /** How many test files a suite had last time, for the progress bar. */
  expectedFiles?: (id: SuiteId) => number | null;
  /** How often buffered log lines are sent to the window. */
  logIntervalMs?: number;
}

/** Runs suites one after another (e2e and security share the test database), streaming their output. */
export class Runner {
  private child: ChildProcess | null = null;
  private cancelled = false;
  private running = false;
  private readonly logs: Batcher<LogLine>;
  private results: SuiteResult[] = [];

  constructor(private readonly options: RunnerOptions) {
    this.logs = new Batcher((lines) => options.events.log(lines), options.logIntervalMs ?? 50);
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** The results of the last finished run (empty while a run is going on). */
  get lastResults(): readonly SuiteResult[] {
    return this.running ? [] : this.results;
  }

  start(ids: SuiteId[]): StartResult {
    if (this.running) return { ok: false, error: 'A run is already in progress.' };
    if (!ids.length) return { ok: false, error: 'Select at least one suite.' };
    if (!this.options.nodePath) {
      return { ok: false, error: 'Node.js was not found on PATH. Install Node 24+ or start the app from a terminal.' };
    }
    this.running = true;
    this.cancelled = false;
    void this.runAll([...new Set(ids)]);
    return { ok: true };
  }

  /** Stops the current suite (its whole process tree) and skips the rest. */
  cancel(): void {
    if (!this.running) return;
    this.cancelled = true;
    if (this.child) killTree(this.child);
  }

  private async runAll(ids: SuiteId[]): Promise<void> {
    const startedAt = new Date();
    const results: SuiteResult[] = [];
    this.results = results;
    for (const id of ids) this.options.events.status({ suite: id, status: 'queued' });
    for (const id of ids) {
      const result = this.cancelled ? cancelledResult(id, 'Skipped: the run was cancelled.') : await this.runSuite(id);
      results.push(result);
      this.options.events.status({ suite: id, status: result.status });
      this.options.events.suiteResult(result);
    }
    this.logs.flush();
    const git = gitInfo(this.options.repoRoot);
    const summary: RunSummary = {
      id: randomUUID(),
      startedAt: startedAt.toISOString(),
      finishedAt: new Date().toISOString(),
      branch: git.branch,
      commit: git.commit,
      suites: results.map((r) => {
        const finished = r.status === 'passed' || r.status === 'failed';
        return {
          suite: r.suite,
          status: r.status,
          counts: r.counts,
          durationMs: r.durationMs,
          ...(finished && {
            files: r.files.length,
            failedTests: r.failures.slice(0, 200).map((f) => testId(f.file, f.ancestors, f.title)),
          }),
        };
      }),
    };
    this.running = false;
    this.child = null;
    this.options.events.runFinished(summary);
  }

  private runSuite(id: SuiteId): Promise<SuiteResult> {
    const { repoRoot, tmpDir, nodePath } = this.options;
    mkdirSync(tmpDir, { recursive: true });
    const report = join(tmpDir, `${id}-${Date.now()}.json`);
    const { cwd, args, env, junit } = suiteCommand(id, repoRoot, report);
    // A stale JUnit file from an earlier run must never be uploaded as this run's result.
    mkdirSync(dirname(junit), { recursive: true });
    rmSync(junit, { force: true });
    const tail = new Tail<string>(40);
    const started = Date.now();

    this.options.events.status({ suite: id, status: 'running' });
    const extra = this.options.suiteEnv?.(id) ?? { env: {} };
    this.log({ suite: id, stream: 'system', text: `$ node ${args.join(' ')}   (in ${cwd})` });
    if (extra.note) this.log({ suite: id, stream: 'system', text: extra.note });

    if (!existsSync(join(cwd, 'node_modules'))) {
      const error = `${cwd}/node_modules is missing: run "npm install" there first.`;
      this.log({ suite: id, stream: 'system', text: error });
      return Promise.resolve(errorResult(id, error, null, 0));
    }

    const progress: ProgressEvent = { suite: id, done: 0, failed: 0, expected: this.options.expectedFiles?.(id) ?? null };
    this.options.events.progress?.({ ...progress });

    return new Promise((resolve) => {
      const child = spawn(nodePath!, args, {
        cwd,
        env: { ...process.env, ...env, ...extra.env, FORCE_COLOR: '1', CI: '1' },
        // Its own process group on POSIX, so Cancel can stop Jest/Vitest workers too.
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.child = child;

      for (const stream of ['stdout', 'stderr'] as const) {
        const splitter = new LineSplitter();
        const source = child[stream]!;
        source.setEncoding('utf8');
        source.on('data', (chunk: string) => {
          const lines = splitter.push(chunk);
          tail.push(...lines);
          for (const text of lines) {
            this.log({ suite: id, stream, text });
            const outcome = fileOutcome(text);
            if (outcome) {
              progress.done++;
              if (outcome === 'failed') progress.failed++;
              this.options.events.progress?.({ ...progress });
            }
          }
        });
        source.on('end', () => {
          for (const text of splitter.flush()) this.log({ suite: id, stream, text });
        });
      }

      let settled = false;
      const finish = (exitCode: number | null, spawnError?: Error) => {
        if (settled) return;
        settled = true;
        this.child = null;
        const durationMs = Date.now() - started;
        let result: SuiteResult;
        if (spawnError) {
          result = errorResult(id, `Could not start node: ${spawnError.message}`, null, durationMs);
        } else if (this.cancelled) {
          result = cancelledResult(id, 'Cancelled.', exitCode, durationMs);
        } else {
          result = this.readReport(id, report, cwd, exitCode, durationMs, tail.values());
        }
        // Only a run that finished (passed or failed) keeps its JUnit file; a partial one is removed.
        if (result.status === 'passed' || result.status === 'failed') result.junit = existsSync(junit) ? junit : null;
        else rmSync(junit, { force: true });
        rmSync(report, { force: true });
        this.log({ suite: id, stream: 'system', text: `${id}: ${result.status} in ${(durationMs / 1000).toFixed(1)} s (exit ${exitCode ?? '–'})` });
        resolve(result);
      };
      child.on('error', (err) => finish(null, err));
      child.on('close', (code) => finish(code));
    });
  }

  private readReport(
    id: SuiteId,
    report: string,
    cwd: string,
    exitCode: number | null,
    durationMs: number,
    tail: string[],
  ): SuiteResult {
    if (!existsSync(report)) {
      return errorResult(id, `No report was written (exit ${exitCode ?? '–'}). Last output:\n${tail.join('\n')}`, exitCode, durationMs);
    }
    try {
      // Jest and Vitest report real paths, so a symlinked checkout must be resolved too.
      const parsed = parseReport(JSON.parse(readFileSync(report, 'utf8')), id, realpathSync(cwd));
      return { suite: id, status: suiteStatus(exitCode, parsed.counts), durationMs, exitCode, junit: null, ...parsed };
    } catch (err) {
      return errorResult(id, `Could not read the report: ${(err as Error).message}`, exitCode, durationMs);
    }
  }

  private log(line: LogLine): void {
    this.logs.push(line);
  }
}

const EMPTY = { total: 0, passed: 0, failed: 0, skipped: 0 };

function errorResult(suite: SuiteId, error: string, exitCode: number | null, durationMs: number): SuiteResult {
  return { suite, status: 'error', counts: EMPTY, durationMs, files: [], failures: [], exitCode, junit: null, error };
}

function cancelledResult(suite: SuiteId, error: string, exitCode: number | null = null, durationMs = 0): SuiteResult {
  return { suite, status: 'cancelled', counts: EMPTY, durationMs, files: [], failures: [], exitCode, junit: null, error };
}

/** Stops a process and everything it started (Jest/Vitest worker processes). */
function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  const signal = (sig: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, sig);
    } catch {
      /* already gone */
    }
  };
  signal('SIGTERM');
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) signal('SIGKILL');
  }, 3000).unref();
}

function gitInfo(cwd: string): { branch: string | null; commit: string | null } {
  const git = (...args: string[]) => {
    const res = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 5000 });
    return res.status === 0 ? res.stdout.trim() || null : null;
  };
  return { branch: git('rev-parse', '--abbrev-ref', 'HEAD'), commit: git('rev-parse', '--short', 'HEAD') };
}
