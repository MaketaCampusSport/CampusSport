import { describe, expect, it } from 'vitest';
import { accountTypeFor, toE164 } from './emailRole';

describe('accountTypeFor', () => {
  it.each([
    ['ion.popescu@student.usv.ro', 'student'],
    [' Ion@STUDENT.usv.ro ', 'student'],
    ['maria@usm.ro', 'teacher'],
    ['ana@gmail.com', 'external'],
    ['ana@usv.ro', 'external'],
    ['ion@student.usv.ro.evil.com', 'external'],
    ['ion@evilusm.ro', 'external'],
  ])('%s → %s', (email, role) => expect(accountTypeFor(email)).toBe(role));

  it.each(['', 'ion', 'ion@', 'ion@gmail', 'ion@student.usv', 'ion@student.usv.r', 'maria@usm.r'])(
    'nu decide nimic pentru „%s”',
    (email) => expect(accountTypeFor(email)).toBeNull(),
  );
});

describe('toE164', () => {
  it.each([
    ['0740 000 001', '+40740000001'],
    ['+40 740-000-001', '+40740000001'],
    ['0040740000001', '+40740000001'],
    ['+37360000001', '+37360000001'],
  ])('%s → %s', (input, output) => expect(toE164(input)).toBe(output));

  it.each(['', '12345', '740000001', 'abc'])('respinge „%s”', (input) => expect(toE164(input)).toBeNull());
});
