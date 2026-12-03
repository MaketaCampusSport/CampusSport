#!/usr/bin/env node
// Runs the automated suites with JUnit output and uploads the reports to Testiny.
//
//   node scripts/testiny.mjs report [suite...]   run suites, write reports/junit/<suite>.xml
//   node scripts/testiny.mjs upload              send every report to Testiny (one automation source per suite)
//   node scripts/testiny.mjs all [suite...]      report, then upload (also when tests failed)
//
// Upload needs TESTINY_API_KEY and TESTINY_PROJECT (project key, id or name) in the environment.
// The guide is testing/testiny/README.md.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const backend = join(root, 'backend');
const frontend = join(root, 'frontend');
const outDir = join(root, 'reports', 'junit');
const report = (name) => join(outDir, `${name}.xml`);

const jest = ['--experimental-vm-modules', './node_modules/jest/bin/jest.js', '--reporters=default', '--reporters=jest-junit'];
const jestEnv = (name) => ({
  JEST_JUNIT_OUTPUT_FILE: report(name),
  JEST_JUNIT_SUITE_NAME: name,
  JEST_JUNIT_CLASSNAME: '{classname}',
  JEST_JUNIT_TITLE: '{title}',
  JEST_JUNIT_ANCESTOR_SEPARATOR: ' > ',
});
const e2e = ['--config', './test/jest-e2e.config.js', '--runInBand'];
const k6 = (script) => ({ cmd: 'k6', args: ['run', `k6/${script}.js`], cwd: backend });

/** suite name = Testiny automation source = report file name. A suite may have several steps (k6). */
const SUITES = {
  'backend-unit': [{ cmd: process.execPath, args: jest, cwd: backend, env: jestEnv('backend-unit') }],
  'backend-e2e': [
    {
      cmd: process.execPath,
      args: [...jest, ...e2e, '--testPathIgnorePatterns', 'security'],
      cwd: backend,
      env: jestEnv('backend-e2e'),
    },
  ],
  'backend-security': [
    { cmd: process.execPath, args: [...jest, ...e2e, 'test/security'], cwd: backend, env: jestEnv('backend-security') },
  ],
  'frontend-unit': [
    {
      cmd: process.execPath,
      args: ['./node_modules/vitest/vitest.mjs', 'run', '--reporter=default', '--reporter=junit', `--outputFile.junit=${report('frontend-unit')}`],
      cwd: frontend,
    },
  ],
  'browser-compat': [
    {
      cmd: process.execPath,
      args: ['./node_modules/@playwright/test/cli.js', 'test'],
      cwd: frontend,
      env: { JUNIT_FILE: report('browser-compat') },
    },
  ],
  // Needs k6 on PATH, a running app, and `npm --prefix backend run k6:prepare -- 100` (writes k6/tokens.json).
  'performance-k6': [
    { ...k6('page-load'), report: 'performance-k6.page-load' },
    { ...k6('availability-load'), report: 'performance-k6.availability', needs: 'k6/tokens.json' },
    { ...k6('booking-concurrency'), report: 'performance-k6.booking-concurrency', needs: 'k6/tokens.json' },
  ],
};

function run(step, name) {
  const env = { ...process.env, ...step.env };
  if (step.report) env.JUNIT_OUT = report(step.report);
  const res = spawnSync(step.cmd, step.args, { cwd: step.cwd, env, stdio: 'inherit' });
  if (res.error?.code === 'ENOENT') return `skipped (${step.cmd} is not installed)`;
  if (res.error) return `error: ${res.error.message}`;
  return res.status === 0 ? 'passed' : `failed (exit ${res.status})`;
}

function runReports(names) {
  const unknown = names.filter((n) => !SUITES[n]);
  if (unknown.length) {
    console.error(`Unknown suite: ${unknown.join(', ')}. Available: ${Object.keys(SUITES).join(', ')}`);
    process.exit(2);
  }
  // Without arguments: everything except the load tests, which need a running app.
  const selected = names.length ? names : Object.keys(SUITES).filter((n) => n !== 'performance-k6');
  mkdirSync(outDir, { recursive: true });
  const results = [];
  for (const name of selected) {
    for (const f of readdirSync(outDir)) if (f === `${name}.xml` || f.startsWith(`${name}.`)) rmSync(join(outDir, f));
    for (const step of SUITES[name]) {
      const label = step.report ?? name;
      if (step.needs && !existsSync(join(step.cwd, step.needs))) {
        results.push([label, `skipped (${step.needs} is missing: run k6:prepare)`]);
        continue;
      }
      console.log(`\n=== ${label} ===`);
      results.push([label, run(step, name)]);
    }
  }
  console.log('\nSuite results');
  for (const [label, status] of results) console.log(`  ${label.padEnd(38)} ${status}`);
  console.log(`Reports: ${outDir}`);
  return results.every(([, status]) => status === 'passed' || status.startsWith('skipped'));
}

function upload() {
  const { TESTINY_API_KEY, TESTINY_PROJECT } = process.env;
  if (!TESTINY_API_KEY || !TESTINY_PROJECT) {
    console.error('Set TESTINY_API_KEY and TESTINY_PROJECT first (see testing/testiny/README.md).');
    return false;
  }
  const files = existsSync(outDir) ? readdirSync(outDir).filter((f) => f.endsWith('.xml')).sort() : [];
  if (!files.length) {
    console.error(`No reports in ${outDir}. Run "npm run test:report" first.`);
    return false;
  }
  let ok = true;
  for (const file of files) {
    const source = file.split('.')[0]; // performance-k6.page-load.xml -> performance-k6
    console.log(`\n=== upload ${file} -> source "${source}" ===`);
    const args = ['--yes', '@testiny/cli', 'automation', '--project', TESTINY_PROJECT, '--source', source, '--junit', join(outDir, file)];
    // npx is a .cmd on Windows, which needs a shell.
    const res = spawnSync('npx', args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
    if (res.status !== 0) ok = false;
  }
  return ok;
}

const [command, ...names] = process.argv.slice(2);
let ok;
if (command === 'report') ok = runReports(names);
else if (command === 'upload') ok = upload();
else if (command === 'all') {
  const tests = runReports(names);
  ok = upload() && tests;
} else {
  console.error('Usage: node scripts/testiny.mjs <report|upload|all> [suite...]');
  console.error(`Suites: ${Object.keys(SUITES).join(', ')}`);
  process.exit(2);
}
process.exit(ok ? 0 : 1);
