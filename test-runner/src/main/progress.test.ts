import { describe, expect, it } from 'vitest';
import { fileOutcome, testId } from './progress';

describe('fileOutcome', () => {
  it.each([
    ['PASS src/modules/auth/auth.service.spec.ts', 'passed'],
    ['FAIL test/app.e2e-spec.ts (12.345 s)', 'failed'],
    ['\u001b[0m\u001b[7m\u001b[1m\u001b[32m PASS \u001b[39m\u001b[22m\u001b[27m\u001b[0m \u001b[2msrc/\u001b[22m\u001b[1ma.spec.ts\u001b[22m', 'passed'],
    [' ✓ src/features/user/lib.test.ts (10 tests) 12ms', 'passed'],
    [' ✓ src/a.test.tsx (1 test) 3ms', 'passed'],
    [' ❯ src/test/checkIn.test.tsx (11 tests | 1 failed) 120ms', 'failed'],
    [' × src/b.test.ts (2 tests | 2 failed)', 'failed'],
    ['\u001b[32m ✓\u001b[39m src/c.test.ts \u001b[2m(\u001b[22m\u001b[2m4 tests\u001b[22m\u001b[2m)\u001b[22m', 'passed'],
  ])('%j → %s', (line, outcome) => {
    expect(fileOutcome(line)).toBe(outcome);
  });

  it.each([
    'Tests:       8 passed, 8 total',
    'Test Suites: 1 failed, 3 passed, 4 total',
    '   ✓ shows the slots (25 ms)',
    '   ✓ src/a.test.ts > works',
    '     ✓ works 3ms',
    '   × fails on purpose',
    ' ❯ src/a.test.ts:12:5',
    'PASSWORD reset email sent',
    '(node:123) Warning: something',
    '',
  ])('ignores %j', (line) => {
    expect(fileOutcome(line)).toBeNull();
  });
});

describe('testId', () => {
  it('joins file, describe blocks and title', () => {
    expect(testId('src/a.spec.ts', ['A', 'b'], 'works')).toBe('src/a.spec.ts › A › b › works');
    expect(testId('src/a.spec.ts', [], 'works')).toBe('src/a.spec.ts › works');
  });
});
