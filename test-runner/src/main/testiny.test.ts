import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LogLine, SuiteResult, TestinyStatus } from '@shared/types';
import { findCli, TestinyUploader, uploadable, uploadArgs } from './testiny';

const result = (suite: SuiteResult['suite'], status: SuiteResult['status'], junit: string | null): SuiteResult => ({
  suite,
  status,
  junit,
  counts: { total: 1, passed: 1, failed: 0, skipped: 0 },
  durationMs: 1,
  files: [],
  failures: [],
  exitCode: 0,
});

// Records its arguments and TESTINY_API_KEY; fails for the "backend-e2e" source.
const STUB = `
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ args, key: process.env.TESTINY_API_KEY }) + '\\n');
const source = args[args.indexOf('--source') + 1];
console.log('uploading ' + source);
if (source === 'backend-e2e') { console.error('401 Unauthorized'); process.exit(1); }
setTimeout(() => {}, 150);
`;

describe('uploadArgs', () => {
  it('matches upload() in scripts/testiny.mjs and never carries the key', () => {
    expect(uploadArgs('CS', 'backend-unit', '/r/backend-unit.xml')).toEqual([
      '--yes',
      '@testiny/cli',
      'automation',
      '--project',
      'CS',
      '--source',
      'backend-unit',
      '--junit',
      '/r/backend-unit.xml',
    ]);
  });
});

describe('uploadable and findCli', () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'up-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('takes passed and failed suites with a JUnit file, and says why the rest are skipped', () => {
    const xml = join(dir, 'a.xml');
    writeFileSync(xml, '<testsuites/>');
    const { upload, skipped } = uploadable([
      result('backend-unit', 'passed', xml),
      result('frontend-unit', 'failed', xml),
      result('backend-e2e', 'error', null),
      result('backend-security', 'cancelled', null),
    ]);
    expect(upload.map((u) => u.suite)).toEqual(['backend-unit', 'frontend-unit']);
    expect(skipped).toEqual([
      { suite: 'backend-e2e', reason: 'the suite ended with "error"' },
      { suite: 'backend-security', reason: 'the suite ended with "cancelled"' },
    ]);
    expect(uploadable([result('backend-unit', 'passed', join(dir, 'gone.xml'))]).skipped[0]!.reason).toMatch(/no JUnit/);
  });

  it('uses the stub script when one is given, else npx next to node', () => {
    expect(findCli(null)).toBeNull();
    expect(findCli('/usr/bin/node', '/tmp/stub.js')).toEqual({ cmd: '/usr/bin/node', prefix: ['/tmp/stub.js'], shell: false });
    expect(findCli(join(dir, 'node'), '')).toBeNull(); // no npx there
  });
});

describe('TestinyUploader', () => {
  let dir: string;
  let logs: LogLine[];
  let statuses: TestinyStatus[];
  let xml: string;
  let creds: { project: string | null; key: string | null };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'uploader-'));
    writeFileSync(join(dir, 'stub.js'), STUB);
    xml = join(dir, 'r.xml');
    writeFileSync(xml, '<testsuites/>');
    logs = [];
    statuses = [];
    creds = { project: 'CS', key: 'secret-key' };
    process.env.STUB_LOG = join(dir, 'calls.jsonl');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const uploader = () =>
    new TestinyUploader({
      repoRoot: dir,
      cli: findCli(process.execPath, join(dir, 'stub.js')),
      credentials: () => creds,
      log: (lines) => logs.push(...lines),
      status: (s) => statuses.push(s),
      logIntervalMs: 5,
    });
  const finished = () =>
    new Promise<TestinyStatus>((resolve) => {
      const timer = setInterval(() => {
        const last = statuses.at(-1);
        if (last && last.state !== 'uploading') {
          clearInterval(timer);
          resolve(last);
        }
      }, 10);
    });
  const calls = () =>
    readFileSync(process.env.STUB_LOG!, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { args: string[]; key: string });

  it('uploads each suite with its own source, the key only in the environment', async () => {
    const u = uploader();
    expect(u.upload([result('backend-unit', 'passed', xml), result('frontend-unit', 'failed', xml), result('backend-e2e', 'error', null)])).toEqual({
      ok: true,
    });
    expect(u.isUploading).toBe(true);
    expect(u.upload([result('backend-unit', 'passed', xml)])).toEqual({ ok: false, error: 'An upload is already in progress.' });
    const end = await finished();

    expect(end).toMatchObject({
      state: 'done',
      project: 'CS',
      current: null,
      suites: [
        { suite: 'backend-unit', ok: true },
        { suite: 'frontend-unit', ok: true },
      ],
    });
    expect(calls().map((c) => [c.args.slice(2), c.key])).toEqual([
      [['automation', '--project', 'CS', '--source', 'backend-unit', '--junit', xml], 'secret-key'],
      [['automation', '--project', 'CS', '--source', 'frontend-unit', '--junit', xml], 'secret-key'],
    ]);
    const text = logs.map((l) => l.text);
    expect(text).toEqual(expect.arrayContaining(['uploading backend-unit', 'Testiny: backend-unit uploaded']));
    expect(text.some((t) => t.includes('not uploading backend-e2e'))).toBe(true);
    expect(text.join('\n')).not.toContain('secret-key');
  });

  it('reports a failed upload per suite with the CLI message', async () => {
    const u = uploader();
    u.upload([result('backend-e2e', 'passed', xml), result('backend-unit', 'passed', xml)]);
    const end = await finished();
    expect(end.state).toBe('failed');
    expect(end.suites).toEqual([
      { suite: 'backend-e2e', ok: false, message: 'exit 1: 401 Unauthorized' },
      { suite: 'backend-unit', ok: true, message: 'uploaded' },
    ]);
  });

  it('refuses without credentials, without a CLI, or with nothing to upload', () => {
    creds = { project: 'CS', key: null };
    expect(uploader().upload([result('backend-unit', 'passed', xml)]).error).toMatch(/Settings/);
    creds = { project: 'CS', key: 'k' };
    expect(uploader().upload([]).error).toMatch(/Run some suites/);
    expect(uploader().upload([result('backend-unit', 'error', null)]).error).toMatch(/No suite/);
    const noCli = new TestinyUploader({ repoRoot: dir, cli: null, credentials: () => creds, log: () => {}, status: () => {} });
    expect(noCli.upload([result('backend-unit', 'passed', xml)]).error).toMatch(/npx/);
  });
});
