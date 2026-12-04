import { describe, expect, it } from 'vitest';
import { isSuiteId, suiteCommand, suiteInfo, SUITES } from './suites';

describe('suites', () => {
  it('every suite maps to a command in its package folder that writes the report', () => {
    for (const s of SUITES) {
      const cmd = suiteCommand(s.id, '/repo', '/tmp/r.json');
      expect(cmd.cwd).toBe(`/repo/${s.cwd}`);
      expect(cmd.args.join(' ')).toContain('/tmp/r.json');
    }
  });

  it('runs Jest with ESM support (plain jest fails on the ESM-only packages)', () => {
    const { args } = suiteCommand('backend-unit', '/repo', '/tmp/r.json');
    expect(args.slice(0, 2)).toEqual(['--experimental-vm-modules', './node_modules/jest/bin/jest.js']);
    expect(args).toContain('--json');
  });

  it('e2e leaves out the security tests, security runs only them; both in band', () => {
    const e2e = suiteCommand('backend-e2e', '/repo', '/r.json').args;
    const sec = suiteCommand('backend-security', '/repo', '/r.json').args;
    expect(e2e).toEqual(expect.arrayContaining(['--config', './test/jest-e2e.config.js', '--runInBand', '--testPathIgnorePatterns', 'security']));
    expect(sec).toEqual(expect.arrayContaining(['--runInBand', 'test/security']));
    expect(sec).not.toContain('--testPathIgnorePatterns');
  });

  it('the frontend suite uses the Vitest JSON reporter next to the default one', () => {
    const { cwd, args } = suiteCommand('frontend-unit', '/repo', '/r.json');
    expect(cwd).toBe('/repo/frontend');
    expect(args).toEqual(['./node_modules/vitest/vitest.mjs', 'run', '--reporter=default', '--reporter=json', '--outputFile.json=/r.json']);
  });

  it('accepts only known ids', () => {
    expect(SUITES.every((s) => isSuiteId(s.id))).toBe(true);
    for (const bad of ['', 'rm -rf /', 'backend', 1, null, undefined, {}]) expect(isSuiteId(bad)).toBe(false);
    expect(() => suiteInfo('nope' as never)).toThrow(/Unknown suite/);
  });

  it('only the unit suites are selected by default; the database ones say what they need', () => {
    expect(SUITES.filter((s) => s.defaultSelected).map((s) => s.id)).toEqual(['backend-unit', 'frontend-unit']);
    expect(SUITES.filter((s) => s.needs).map((s) => s.id)).toEqual(['backend-e2e', 'backend-security']);
  });
});
