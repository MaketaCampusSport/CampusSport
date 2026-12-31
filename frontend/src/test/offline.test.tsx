import { screen, waitFor } from '@testing-library/react';
import { http as mswHttp, HttpResponse } from 'msw';
import { Route } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { API_BASE } from '@/api/config';
import { setAccessToken, setReachabilityListener } from '@/api/http';
import { useSession } from '@/auth/sessionStore';
import MyBookingsPage from '@/features/user/bookings/MyBookingsPage';
import QrPage from '@/features/user/bookings/QrPage';
import { MemberLayout } from '@/features/user/MemberLayout';
import { readSaved, useOffline } from '@/lib/offline';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { filesToCache } from '../../pwa/plugin';
import { resetMocks, useMockServer } from './msw';
import { renderWithProviders } from './render';
import { signInAs } from './session';

useMockServer();
beforeEach(() => {
  resetMocks();
  localStorage.clear();
  setReachabilityListener((reachable) => useOffline.setState({ offline: !reachable }));
});
afterEach(() => {
  setReachabilityListener(null);
  useOffline.setState({ offline: false });
});

const routes = (
    <Route path="/user" element={<MemberLayout />}>
      <Route path="bookings" element={<MyBookingsPage />} />
      <Route path="bookings/:bookingId/qr" element={<QrPage />} />
    </Route>
);
const goOffline = () => {
  server.use(mswHttp.all(`${API_BASE}/*`, () => HttpResponse.error()));
  // Aplicația redeschisă: fără token, starea sesiunii necunoscută.
  setAccessToken(null);
  useSession.setState({ status: 'unknown', user: null });
};

/** Studentul are o rezervare viitoare și a deschis aplicația cu internet; întoarce rezervarea păstrată. */
async function openedOnline() {
  const { user } = await signInAs('student');
  const booking = db.bookings.find((b) => b.user_id === user.id && b.status === 'active' && new Date(b.end) > new Date())!;
  const view = renderWithProviders(null, { routes, path: '/user/bookings' });
  await waitFor(() => expect(readSaved(`booking:${booking.id}`)?.data).toHaveProperty('qr_token'));
  view.unmount();
  return booking;
}

describe('Fără internet (UI-09)', () => {
  it('la redeschidere rămân sesiunea, rezervările și codul QR, cu ora datelor', async () => {
    const booking = await openedOnline();
    goOffline();
    await expect(useSession.getState().ensure()).resolves.toMatchObject({ role: 'student' });

    const list = renderWithProviders(null, { routes, path: '/user/bookings' });
    expect((await screen.findAllByText(booking.resource_name)).length).toBeGreaterThan(0);
    expect(await screen.findByText(/Fără internet · date de la/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Anulează' })[0]).toBeDisabled();
    list.unmount();

    renderWithProviders(null, { routes, path: `/user/bookings/${booking.id}/qr` });
    expect(await screen.findByLabelText(/QR/)).toBeInTheDocument();
  });

  it('cu serverul suprasolicitat (429) la redeschidere rămâi autentificat', async () => {
    await openedOnline();
    setAccessToken(null);
    useSession.setState({ status: 'unknown', user: null });
    server.use(mswHttp.post(`${API_BASE}/auth/refresh`, () => HttpResponse.json({ code: 'RATE_LIMITED' }, { status: 429 })));
    await expect(useSession.getState().ensure()).resolves.toMatchObject({ role: 'student' });
  });

  it('la deconectare nu rămâne nimic, deci nici intrarea fără internet', async () => {
    await openedOnline();
    useSession.getState().clear();
    expect(Object.keys(localStorage).filter((k) => k.startsWith('cs-offline:'))).toEqual([]);
    goOffline();
    await expect(useSession.getState().ensure()).resolves.toBeNull();
  });

  it('administratorul nu lasă date pe dispozitiv', async () => {
    await signInAs('admin');
    expect(readSaved('user')).toBeNull();
  });
});

describe('Fișierele păstrate la instalare', () => {
  it('ecranele utilizatorilor cu tot ce importă, fără panoul de administrare', () => {
    const chunk = (fileName: string, facadeModuleId: string | null, imports: string[] = []) => ({ type: 'chunk' as const, fileName, facadeModuleId, imports });
    const files = filesToCache({
      'main.js': { ...chunk('main.js', '/x/index.html', ['react.js']), isEntry: true, viteMetadata: { importedCss: new Set(['main.css']) } },
      'react.js': chunk('react.js', null),
      'Qr.js': chunk('Qr.js', '/x/src/features/user/bookings/QrPage.tsx', ['qr.js', 'main.js']),
      'qr.js': chunk('qr.js', null),
      'Reports.js': chunk('Reports.js', '/x/src/features/admin/reports/ReportsPage.tsx', ['charts.js']),
      'charts.js': chunk('charts.js', null),
      'a.woff2': { type: 'asset', fileName: 'a.woff2' },
      'a.woff': { type: 'asset', fileName: 'a.woff' },
    });
    expect(files).toEqual(['Qr.js', 'a.woff2', 'main.css', 'main.js', 'qr.js', 'react.js']);
  });
});
