import { describe, expect, it } from 'vitest';
import { safeReturnTo } from './sso';

describe('safeReturnTo (redirecționare deschisă)', () => {
  it.each(['/user', '/user/bookings?tab=history', '/admin/users#top', '/'])('acceptă calea internă %s', (path) => {
    expect(safeReturnTo(path, '/fallback')).toBe(path);
  });

  it.each([
    ['//evil.example', 'protocol-relative'],
    ['https://evil.example/user', 'URL absolut'],
    ['javascript:alert(1)', 'schemă'],
    ['/\\evil.example', 'backslash (unele browsere îl citesc ca //)'],
    ['user', 'fără / la început'],
    ['', 'gol'],
  ])('respinge %s (%s)', (value) => {
    expect(safeReturnTo(value, '/fallback')).toBe('/fallback');
  });

  it.each([undefined, null, 42, { path: '/user' }, ['/user']])('respinge o valoare care nu e text: %j', (value) => {
    expect(safeReturnTo(value, '/fallback')).toBe('/fallback');
  });
});
