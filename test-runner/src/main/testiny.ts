import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { LogLine, StartResult, SuiteId, SuiteResult, TestinyStatus, TestinySuiteUpload } from '@shared/types';
import { Batcher, LineSplitter, Tail } from './lines';
import type { TestinyCredentials } from './testiny-config';

/** Arguments for npx, as upload() in scripts/testiny.mjs: one automation source per suite. */
export function uploadArgs(project: string, suite: SuiteId, junit: string): string[] {
  return ['--yes', '@testiny/cli', 'automation', '--project', project, '--source', suite, '--junit', junit];
}

/** Suites of a run that can be uploaded: finished (passed or failed) with a JUnit file. */
export function uploadable(results: readonly SuiteResult[]): {
  upload: (SuiteResult & { junit: string })[];
  skipped: { suite: SuiteId; reason: string }[];
} {
  const upload: (SuiteResult & { junit: string })[] = [];
  const skipped: { suite: SuiteId; reason: string }[] = [];
  for (const r of results) {
    if (r.status !== 'passed' && r.status !== 'failed') skipped.push({ suite: r.suite, reason: `the suite ended with "${r.status}"` });
    else if (!r.junit || !existsSync(r.junit)) skipped.push({ suite: r.suite, reason: 'no JUnit file was written' });
    else upload.push({ ...r, junit: r.junit });
  }
  return { upload, skipped };
}

/** How the Testiny CLI is started: npx next to node, or a stub script for scripted checks. */
export interface CliCommand {
  cmd: string;
  /** Put before uploadArgs(). */
  prefix: string[];
  /** npx is a .cmd on Windows, which needs a shell. */
  shell: boolean;
}

export function findCli(nodePath: string | null, stub = process.env.TEST_RUNNER_TESTINY_CLI): CliCommand | null {
  if (!nodePath) return null;
  if (stub) return { cmd: nodePath, prefix: [stub], shell: false };
  const win = process.platform === 'win32';
  const npx = join(dirname(nodePath), win ? 'npx.cmd' : 'npx');
  return existsSync(npx) ? { cmd: npx, prefix: [], shell: win } : null;
}

export interface UploaderOptions {
  repoRoot: string;
  cli: CliCommand | null;
  credentials(): TestinyCredentials;
  log(lines: LogLine[]): void;
  status(status: TestinyStatus): void;
  logIntervalMs?: number;
  /** Per suite; the CLI downloads itself on first use, so this is generous. */
  timeoutMs?: number;
}

const IDLE: TestinyStatus = { state: 'idle', project: null, current: null, suites: [], finishedAt: null };

/** Uploads JUnit files with the Testiny CLI, one suite after another, streaming its output to the log. */
export class TestinyUploader {
  private state: TestinyStatus = IDLE;
  private readonly logs: Batcher<LogLine>;

  constructor(private readonly options: UploaderOptions) {
    this.logs = new Batcher(options.log, options.logIntervalMs ?? 50);
  }

  get status(): TestinyStatus {
    return this.state;
  }

  get isUploading(): boolean {
    return this.state.state === 'uploading';
  }

  upload(results: readonly SuiteResult[]): StartResult {
    if (this.isUploading) return { ok: false, error: 'An upload is already in progress.' };
    const { project, key } = this.options.credentials();
    if (!project || !key) return { ok: false, error: 'Set the Testiny project and API key in Settings first.' };
    if (!this.options.cli) return { ok: false, error: 'npx was not found next to node. Install Node.js 24+ with npm.' };
    const { upload, skipped } = uploadable(results);
    if (!upload.length) {
      return { ok: false, error: results.length ? 'No suite of the last run finished with results to upload.' : 'Run some suites first.' };
    }
    for (const s of skipped) this.log(s.suite, 'system', `Testiny: not uploading ${s.suite}: ${s.reason}.`);
    this.setStatus({ state: 'uploading', project, current: upload[0]!.suite, suites: [], finishedAt: null });
    void this.uploadAll(upload, project, key);
    return { ok: true };
  }

  private async uploadAll(results: (SuiteResult & { junit: string })[], project: string, key: string): Promise<void> {
    const done: TestinySuiteUpload[] = [];
    for (const r of results) {
      this.setStatus({ ...this.state, current: r.suite, suites: [...done] });
      done.push(await this.uploadOne(r.suite, r.junit, project, key));
    }
    this.logs.flush();
    this.setStatus({
      state: done.every((d) => d.ok) ? 'done' : 'failed',
      project,
      current: null,
      suites: done,
      finishedAt: new Date().toISOString(),
    });
  }

  private uploadOne(suite: SuiteId, junit: string, project: string, key: string): Promise<TestinySuiteUpload> {
    const cli = this.options.cli!;
    const args = [...cli.prefix, ...uploadArgs(project, suite, junit)];
    this.log(suite, 'system', `Testiny: uploading ${suite} to project ${project} (npx @testiny/cli automation …)`);
    const tail = new Tail<string>(5);

    return new Promise((resolve) => {
      // The key goes only into the child's environment, never into its arguments or the log.
      const child = spawn(cli.cmd, args, {
        cwd: this.options.repoRoot,
        env: { ...process.env, TESTINY_API_KEY: key, FORCE_COLOR: '1' },
        shell: cli.shell,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const timer = setTimeout(() => child.kill('SIGTERM'), this.options.timeoutMs ?? 5 * 60_000);
      for (const stream of ['stdout', 'stderr'] as const) {
        const splitter = new LineSplitter();
        child[stream]!.setEncoding('utf8');
        child[stream]!.on('data', (chunk: string) => {
          for (const text of splitter.push(chunk)) {
            tail.push(text);
            this.log(suite, stream, text);
          }
        });
        child[stream]!.on('end', () => splitter.flush().forEach((text) => this.log(suite, stream, text)));
      }
      let settled = false;
      const finish = (result: TestinySuiteUpload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.log(suite, 'system', `Testiny: ${suite} ${result.ok ? 'uploaded' : `not uploaded: ${result.message}`}`);
        resolve(result);
      };
      child.on('error', (err) => finish({ suite, ok: false, message: `could not start the Testiny CLI: ${err.message}` }));
      child.on('close', (code, signal) => {
        if (code === 0) finish({ suite, ok: true, message: 'uploaded' });
        else {
          const last = tail.values().map((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter(Boolean).pop();
          const why = signal ? `stopped (${signal}), the upload took too long` : `exit ${code}`;
          finish({ suite, ok: false, message: last ? `${why}: ${last}` : why });
        }
      });
    });
  }

  private setStatus(status: TestinyStatus): void {
    this.state = status;
    this.options.status(status);
  }

  private log(suite: SuiteId, stream: LogLine['stream'], text: string): void {
    this.logs.push({ suite, stream, text });
  }
}
