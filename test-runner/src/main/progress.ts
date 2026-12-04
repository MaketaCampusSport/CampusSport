/** Recognizes "a test file finished" in Jest and Vitest output, for live progress. */

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]/g;
const FILE = String.raw`\S+\.[cm]?[jt]sx?`;
/** Jest's default reporter (coloured, its badge is " PASS "): "PASS src/a.spec.ts" or "FAIL test/app.e2e-spec.ts (12.3 s)". */
const JEST = new RegExp(String.raw`^\s?(PASS|FAIL)\s+${FILE}(?:\s|$)`);
/** Vitest's default reporter: " ✓ src/a.test.ts (10 tests) 12ms", " ❯ src/b.test.tsx (11 tests | 1 failed)". */
const VITEST = new RegExp(String.raw`^\s?([✓❯×])\s+${FILE}\s+\(\d+ tests?`);

export function fileOutcome(line: string): 'passed' | 'failed' | null {
  const text = line.replace(ANSI, '');
  const jest = JEST.exec(text);
  if (jest) return jest[1] === 'PASS' ? 'passed' : 'failed';
  const vitest = VITEST.exec(text);
  if (vitest) return vitest[1] === '✓' ? 'passed' : 'failed';
  return null;
}

/** The id a failing test has in the history: "file › describe › title". */
export function testId(file: string, ancestors: string[], title: string): string {
  return [file, ...ancestors, title].join(' › ');
}
