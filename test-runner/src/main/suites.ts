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
}

// Jest needs --experimental-vm-modules: NestJS 12 and friends are ESM-only (see CLAUDE.md).
const JEST = ['--experimental-vm-modules', './node_modules/jest/bin/jest.js'];
const E2E = ['--config', './test/jest-e2e.config.js', '--runInBand'];

export function isSuiteId(value: unknown): value is SuiteId {
  return typeof value === 'string' && SUITES.some((s) => s.id === value);
}

export function suiteInfo(id: SuiteId): SuiteInfo {
  const info = SUITES.find((s) => s.id === id);
  if (!info) throw new Error(`Unknown suite: ${id}`);
  return info;
}

/** The command for one suite; `report` is the JSON file it writes. */
export function suiteCommand(id: SuiteId, repoRoot: string, report: string): SuiteCommand {
  const cwd = join(repoRoot, suiteInfo(id).cwd);
  const jestJson = ['--json', `--outputFile=${report}`];
  switch (id) {
    case 'backend-unit':
      return { cwd, args: [...JEST, ...jestJson] };
    case 'backend-e2e':
      return { cwd, args: [...JEST, ...E2E, '--testPathIgnorePatterns', 'security', ...jestJson] };
    case 'backend-security':
      return { cwd, args: [...JEST, ...E2E, 'test/security', ...jestJson] };
    case 'frontend-unit':
      return {
        cwd,
        args: ['./node_modules/vitest/vitest.mjs', 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${report}`],
      };
  }
}
