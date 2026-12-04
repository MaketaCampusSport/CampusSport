import { join } from 'node:path';
import type { SuiteId, SuiteInfo } from '@shared/types';

/**
 * The suites the app can run. The commands match scripts/testiny.mjs (keep the two in step), except that
 * each one writes a Jest-compatible JSON report instead of JUnit. The renderer only ever sends an id from
 * this list; it never sends a command.
 */
export const SUITES: readonly SuiteInfo[] = [
  { id: 'backend-unit', label: 'Backend unit', cwd: 'backend', defaultSelected: true },
  { id: 'frontend-unit', label: 'Frontend unit', cwd: 'frontend', defaultSelected: true },
  {
    id: 'backend-e2e',
    label: 'Backend e2e',
    cwd: 'backend',
    needs: 'PostgreSQL with a *_test database (TEST_DATABASE_URL or <DB_NAME>_test)',
    defaultSelected: false,
  },
  {
    id: 'backend-security',
    label: 'Backend security',
    cwd: 'backend',
    needs: 'PostgreSQL with a *_test database (TEST_DATABASE_URL or <DB_NAME>_test)',
    defaultSelected: false,
  },
];

export interface SuiteCommand {
  /** Absolute path of the package folder. */
  cwd: string;
  /** Arguments for `node`. */
  args: string[];
  /** Extra environment (the jest-junit options). */
  env: Record<string, string>;
  /** The JUnit file the suite writes: reports/junit/<suite>.xml, as scripts/testiny.mjs does. */
  junit: string;
}

// Jest needs --experimental-vm-modules: NestJS 12 and friends are ESM-only (see CLAUDE.md).
const JEST = ['--experimental-vm-modules', './node_modules/jest/bin/jest.js', '--reporters=default', '--reporters=jest-junit'];
const E2E = ['--config', './test/jest-e2e.config.js', '--runInBand'];

/** reports/junit/<suite>.xml: the folder `npm run testiny:upload` reads. */
export function junitPath(repoRoot: string, id: SuiteId): string {
  return join(repoRoot, 'reports', 'junit', `${id}.xml`);
}

/** Same jest-junit options as jestEnv() in scripts/testiny.mjs, so Testiny gets the same test names. */
function jestJunitEnv(id: SuiteId, file: string): Record<string, string> {
  return {
    JEST_JUNIT_OUTPUT_FILE: file,
    JEST_JUNIT_SUITE_NAME: id,
    JEST_JUNIT_CLASSNAME: '{classname}',
    JEST_JUNIT_TITLE: '{title}',
    JEST_JUNIT_ANCESTOR_SEPARATOR: ' > ',
  };
}

export function isSuiteId(value: unknown): value is SuiteId {
  return typeof value === 'string' && SUITES.some((s) => s.id === value);
}

export function suiteInfo(id: SuiteId): SuiteInfo {
  const info = SUITES.find((s) => s.id === id);
  if (!info) throw new Error(`Unknown suite: ${id}`);
  return info;
}

/** The command for one suite; `report` is the JSON file it writes (the JUnit file goes to reports/junit/). */
export function suiteCommand(id: SuiteId, repoRoot: string, report: string): SuiteCommand {
  const cwd = join(repoRoot, suiteInfo(id).cwd);
  const junit = junitPath(repoRoot, id);
  const jestJson = ['--json', `--outputFile=${report}`];
  const jest = (args: string[]) => ({ cwd, junit, env: jestJunitEnv(id, junit), args: [...JEST, ...args, ...jestJson] });
  switch (id) {
    case 'backend-unit':
      return jest([]);
    case 'backend-e2e':
      return jest([...E2E, '--testPathIgnorePatterns', 'security']);
    case 'backend-security':
      return jest([...E2E, 'test/security']);
    case 'frontend-unit':
      return {
        cwd,
        junit,
        env: {},
        args: [
          './node_modules/vitest/vitest.mjs',
          'run',
          '--reporter=default',
          '--reporter=json',
          '--reporter=junit',
          `--outputFile.json=${report}`,
          `--outputFile.junit=${junit}`,
        ],
      };
  }
}
