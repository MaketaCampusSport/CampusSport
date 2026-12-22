import { roleForEmail } from './email-role';

describe('roleForEmail', () => {
  it.each([
    ['ion.popescu@student.usv.ro', 'student'],
    [' Ion.Popescu@STUDENT.USV.RO ', 'student'],
    ['maria.ionescu@usm.ro', 'teacher'],
    ['ana@gmail.com', 'external'],
    ['ana@yahoo.com', 'external'],
    ['secretariat@usv.ro', 'external'],
    ['profesor@atlas.usv.ro', 'external'],
  ])('%s -> %s', (email, role) => {
    expect(roleForEmail(email)).toBe(role);
  });

  it.each([
    'ion@student.usv.ro.evil.com',
    'ion@xstudent.usv.ro',
    'ion@a.student.usv.ro',
    'ion@evilusm.ro',
    'ion@mail.usm.ro',
    '"ion@usm.ro"@evil.com',
    'usm.ro@evil.com',
  ])('a look-alike address gives no member role: %s', (email) => {
    expect(roleForEmail(email)).toBe('external');
  });
});
