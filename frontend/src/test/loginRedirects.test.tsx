import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { setSessionListener } from '@/api/http';
import { useSession } from '@/auth/sessionStore';
import AdminLoginPage from '@/features/admin/auth/LoginPage';
import MemberLoginPage from '@/features/auth/MemberLoginPage';
import { MOCK_PASSWORD, MOCK_USERS, setCurrentUser } from '@/mocks/session';
import { resetMocks, useMockServer } from './msw';
import { currentLocation, renderWithProviders } from './render';

useMockServer();

const byRole = (role: string) => MOCK_USERS.find((u) => u.role === role)!;

beforeEach(() => {
  resetMocks();
  setSessionListener((s) => {
    if (s) useSession.getState().signIn(s);
  });
});
afterEach(() => setSessionListener(null));

async function signInWithPassword(email: string) {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Parolă'), MOCK_PASSWORD);
  await user.click(screen.getByRole('button', { name: 'Intră' }));
}

describe('Autentificare administratori – /admin/login', () => {
  const admin = (state?: unknown) =>
    renderWithProviders(null, {
      path: '/admin/login',
      state,
      routes: <Route path="/admin/login" element={<AdminLoginPage />} />,
    });

  it('după autentificare revine la pagina cerută din panou', async () => {
    admin({ from: '/admin/users?status=suspended' });
    await signInWithPassword(byRole('admin').email);
    await waitFor(() => expect(currentLocation()?.path).toBe('/admin/users?status=suspended'));
  });

  it.each(['/user/bookings', '//evil.example', 'https://evil.example/admin'])(
    'o adresă de întoarcere din afara panoului (%s) devine /admin',
    async (from) => {
      admin({ from });
      await signInWithPassword(byRole('admin').email);
      await waitFor(() => expect(currentLocation()?.path).toBe('/admin'));
    },
  );

  it('un administrator deja conectat trece direct mai departe', async () => {
    setCurrentUser(byRole('admin'));
    admin({ from: '/admin/blocks' });
    await waitFor(() => expect(currentLocation()?.path).toBe('/admin/blocks'));
  });

  it('un cont fără drepturi rămâne pe pagină și vede explicația', async () => {
    admin();
    await signInWithPassword(byRole('student').email);
    expect(await screen.findByText('Cont fără drepturi de administrator')).toBeInTheDocument();
    expect(currentLocation()).toBeNull();
  });

  it('arată că sesiunea a expirat, din store sau din state-ul redirecționării', async () => {
    useSession.setState({ status: 'anonymous', expired: true });
    const first = admin();
    expect(await screen.findByText('Sesiunea a expirat')).toBeInTheDocument();
    first.unmount();

    useSession.setState({ status: 'anonymous', expired: false });
    admin({ expired: true });
    expect(await screen.findByText('Sesiunea a expirat')).toBeInTheDocument();
  });
});

describe('Autentificare membri – /login', () => {
  const member = (path = '/login', state?: unknown) =>
    renderWithProviders(null, { path, state, routes: <Route path="/login" element={<MemberLoginPage />} /> });

  it('un administrator care se autentifică aici ajunge în panou', async () => {
    member('/login', { from: '/user/bookings' });
    await signInWithPassword(byRole('admin').email);
    await waitFor(() => expect(currentLocation()?.path).toBe('/admin'));
  });

  it('respectă ?return_to= doar pentru căile din aplicația membrilor', async () => {
    member('/login?return_to=%2Fuser%2Fsearch%3Fsport%3Dx');
    await signInWithPassword(byRole('student').email);
    await waitFor(() => expect(currentLocation()?.path).toBe('/user/search?sport=x'));
  });

  it('o adresă de întoarcere spre panou devine /user', async () => {
    member('/login', { from: '/admin/users' });
    await signInWithPassword(byRole('teacher').email);
    await waitFor(() => expect(currentLocation()?.path).toBe('/user'));
  });

  it('un membru deja conectat e trimis direct la pagina cerută', async () => {
    setCurrentUser(byRole('external'));
    member('/login', { from: '/user/profile' });
    await waitFor(() => expect(currentLocation()?.path).toBe('/user/profile'));
  });

  it('arată banda „sesiunea a expirat” după o redirecționare', async () => {
    member('/login', { from: '/user', expired: true });
    expect(await screen.findByText('Sesiunea a expirat')).toBeInTheDocument();
  });
});
