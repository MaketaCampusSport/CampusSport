import { screen, waitFor } from '@testing-library/react';
import { Route } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { setSessionListener } from '@/api/http';
import { MOCK_USERS, setCurrentUser } from '@/mocks/session';
import { resetMocks, useMockServer } from '@/test/msw';
import { currentLocation, renderWithProviders } from '@/test/render';
import { HomeRedirect, RequireAdmin, RequireMember } from './guards';
import { useSession } from './sessionStore';

useMockServer();

const byRole = (role: string) => MOCK_USERS.find((u) => u.role === role)!;

beforeEach(() => {
  resetMocks();
  setSessionListener((s) => {
    if (s) useSession.getState().signIn(s);
  });
});
afterEach(() => setSessionListener(null));

const routes = (
  <>
    <Route element={<RequireAdmin />}>
      <Route path="/admin/users" element={<p>Pagina admin</p>} />
    </Route>
    <Route element={<RequireMember />}>
      <Route path="/user/bookings" element={<p>Pagina membru</p>} />
    </Route>
  </>
);

const show = (path: string) => renderWithProviders(null, { path, routes });

describe('RequireAdmin / RequireMember (SDD 2.3)', () => {
  it('arată un indicator cât timp sesiunea se reface', async () => {
    setCurrentUser(byRole('admin'));
    show('/admin/users');
    expect(screen.getByLabelText('Se încarcă…')).toBeInTheDocument();
    expect(await screen.findByText('Pagina admin')).toBeInTheDocument();
  });

  it('fără sesiune: la autentificarea potrivită, cu adresa de întoarcere (inclusiv query)', async () => {
    show('/admin/users?status=suspended');
    await waitFor(() => expect(currentLocation()?.path).toBe('/admin/login'));
    expect(currentLocation()?.state).toEqual({ from: '/admin/users?status=suspended', expired: false });
  });

  it('un membru fără sesiune ajunge la /login, iar expirarea e transmisă', async () => {
    useSession.setState({ status: 'anonymous', expired: true });
    show('/user/bookings');
    await waitFor(() => expect(currentLocation()?.path).toBe('/login'));
    expect(currentLocation()?.state).toEqual({ from: '/user/bookings', expired: true });
  });

  it('după deconectare, administratorul ajunge la pagina comună /login', async () => {
    useSession.setState({ status: 'anonymous', user: null, signedOut: true });
    show('/admin/users');
    await waitFor(() => expect(currentLocation()?.path).toBe('/login'));
  });

  it('un membru pe o rută de admin e trimis în aplicația lui', async () => {
    setCurrentUser(byRole('student'));
    show('/admin/users');
    await waitFor(() => expect(currentLocation()?.path).toBe('/user'));
    expect(screen.queryByText('Pagina admin')).not.toBeInTheDocument();
  });

  it('un administrator pe o rută de membru e trimis în panou', async () => {
    setCurrentUser(byRole('admin'));
    show('/user/bookings');
    await waitFor(() => expect(currentLocation()?.path).toBe('/admin'));
  });

  it.each(['student', 'teacher', 'external'])('un %s vede paginile de membru', async (role) => {
    setCurrentUser(byRole(role));
    show('/user/bookings');
    expect(await screen.findByText('Pagina membru')).toBeInTheDocument();
  });
});

describe('HomeRedirect', () => {
  const home = () => renderWithProviders(null, { path: '/', routes: <Route path="/" element={<HomeRedirect />} /> });

  it.each([
    [null, '/login'],
    ['admin', '/admin'],
    ['student', '/user'],
  ])('%s → %s', async (role, target) => {
    if (role) setCurrentUser(byRole(role));
    home();
    await waitFor(() => expect(currentLocation()?.path).toBe(target));
  });
});
