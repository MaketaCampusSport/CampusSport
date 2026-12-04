import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE } from '@/api/config';
import type { User } from '@/api/generated';
import { getAccessToken, setSessionListener } from '@/api/http';
import { server } from '@/mocks/node';
import { MOCK_USERS, setCurrentUser } from '@/mocks/session';
import { resetMocks, useMockServer } from '@/test/msw';
import { isAdmin, isMember, useSession } from './sessionStore';

useMockServer();

const student = MOCK_USERS.find((u) => u.role === 'student')!;
const admin = MOCK_USERS.find((u) => u.role === 'admin')!;
const sessionOf = (user: User, token = 'tok') => ({ access_token: token, token_type: 'Bearer' as const, expires_in: 900, user });

beforeEach(() => {
  resetMocks();
  // Ca în main.tsx: fiecare refresh reușit autentifică store-ul.
  setSessionListener((s) => {
    if (s) useSession.getState().signIn(s);
  });
});
afterEach(() => setSessionListener(null));

describe('useSession.ensure()', () => {
  it('reface sesiunea din cookie: unknown → loading → authenticated', async () => {
    setCurrentUser(student);
    const promise = useSession.getState().ensure();
    expect(useSession.getState().status).toBe('loading');
    await expect(promise).resolves.toMatchObject({ id: student.id });
    expect(useSession.getState()).toMatchObject({ status: 'authenticated', user: { id: student.id } });
    expect(getAccessToken()).toBe(`mock.${student.id}`);
  });

  it('fără cookie: anonymous', async () => {
    await expect(useSession.getState().ensure()).resolves.toBeNull();
    expect(useSession.getState()).toMatchObject({ status: 'anonymous', user: null });
  });

  it('apelurile simultane împart o singură cerere', async () => {
    let refreshes = 0;
    server.use(
      mswHttp.post(`${API_BASE}/auth/refresh`, () => {
        refreshes++;
        return HttpResponse.json(sessionOf(student));
      }),
    );
    const [a, b] = await Promise.all([useSession.getState().ensure(), useSession.getState().ensure()]);
    expect(a).toEqual(b);
    expect(refreshes).toBe(1);
  });

  it('o stare deja hotărâtă nu mai întreabă serverul', async () => {
    let refreshes = 0;
    server.use(
      mswHttp.post(`${API_BASE}/auth/refresh`, () => {
        refreshes++;
        return HttpResponse.json(sessionOf(student));
      }),
    );
    useSession.getState().signIn(sessionOf(admin));
    await expect(useSession.getState().ensure()).resolves.toMatchObject({ id: admin.id });
    useSession.getState().clear();
    await expect(useSession.getState().ensure()).resolves.toBeNull();
    expect(refreshes).toBe(0);
  });
});

describe('useSession – acțiuni', () => {
  it('signIn păstrează tokenul în memorie și șterge semnalul de expirare', () => {
    useSession.setState({ expired: true });
    useSession.getState().signIn(sessionOf(student, 'abc'));
    expect(getAccessToken()).toBe('abc');
    expect(useSession.getState()).toMatchObject({ status: 'authenticated', expired: false });
  });

  it('clear uită tokenul și utilizatorul, fără să marcheze expirarea', () => {
    useSession.getState().signIn(sessionOf(student));
    useSession.getState().clear();
    expect(getAccessToken()).toBeNull();
    expect(useSession.getState()).toMatchObject({ status: 'anonymous', user: null, expired: false });
  });

  it('markExpired face la fel, dar ține minte că sesiunea a expirat', () => {
    useSession.getState().signIn(sessionOf(admin));
    useSession.getState().markExpired();
    expect(getAccessToken()).toBeNull();
    expect(useSession.getState()).toMatchObject({ status: 'anonymous', user: null, expired: true });
  });

  it('setUser actualizează doar utilizatorul conectat, nu pe altul', () => {
    useSession.getState().signIn(sessionOf(student));
    useSession.getState().setUser({ ...student, full_name: 'Nume Nou' });
    expect(useSession.getState().user?.full_name).toBe('Nume Nou');
    useSession.getState().setUser({ ...admin, full_name: 'Intrus' });
    expect(useSession.getState().user?.id).toBe(student.id);
  });
});

describe('isAdmin / isMember', () => {
  it.each([
    [null, false, false],
    [undefined, false, false],
    [admin, true, false],
    [student, false, true],
    [MOCK_USERS.find((u) => u.role === 'external')!, false, true],
  ])('%#', (user, adminExpected, memberExpected) => {
    expect(isAdmin(user)).toBe(adminExpected);
    expect(isMember(user)).toBe(memberExpected);
  });
});
