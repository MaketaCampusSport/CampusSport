import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/i18n';
import { API_BASE } from '@/api/config';
import type { PushSubscriptionInput } from '@/api/generated';
import { PushInvite } from '@/features/user/booking/PushInvite';
import { MemberLayout } from '@/features/user/MemberLayout';
import ProfilePage from '@/features/user/profile/ProfilePage';
import { server } from '@/mocks/node';
import { useToastStore } from '@/stores/toastStore';
import { resetMocks, useMockServer } from './msw';
import { renderWithProviders } from './render';
import { signInAs } from './session';

const KEY = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';
const DEVICE_ID = '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9';

/** Un browser cu push: permisiunea pe care o dă utilizatorul și abonamentul făcut cu cheia serverului. */
function browser(answer: NotificationPermission, script = '/sw.js') {
  let current: { endpoint: string; options: { applicationServerKey: ArrayBuffer } } | null = null;
  const notification = { permission: 'default' as NotificationPermission, requestPermission: vi.fn(async () => (notification.permission = answer)) };
  const pushManager = {
    getSubscription: async () => current,
    subscribe: vi.fn(async ({ applicationServerKey }: { applicationServerKey: Uint8Array<ArrayBuffer> }) => {
      const endpoint = `https://push.example/${pushManager.subscribe.mock.calls.length}`;
      return (current = {
        endpoint,
        options: { applicationServerKey: applicationServerKey.buffer },
        toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      } as never);
    }),
  };
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ active: { scriptURL: `http://localhost${script}` }, pushManager }) },
  });
  return { notification, pushManager, subscribed: () => current !== null };
}

/** Serverul are cheia dată și ține minte dispozitivele înregistrate. */
function pushServer(publicKey: string | null = KEY) {
  const calls = { registered: [] as string[], deleted: [] as string[], key: publicKey };
  server.use(
    mswHttp.get(`${API_BASE}/me/push-subscriptions/key`, () => HttpResponse.json({ public_key: calls.key })),
    mswHttp.post(`${API_BASE}/me/push-subscriptions`, async ({ request }) => {
      const body = (await request.json()) as PushSubscriptionInput;
      calls.registered.push(body.endpoint);
      return HttpResponse.json({ ...body, id: DEVICE_ID, created_at: '2026-12-28T10:00:00+02:00' }, { status: 201 });
    }),
    mswHttp.delete(`${API_BASE}/me/push-subscriptions/:id`, ({ params }) => {
      calls.deleted.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

useMockServer();
beforeEach(async () => {
  resetMocks();
  localStorage.clear();
  await signInAs('student');
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});
const pushSwitch = () => screen.findByRole('switch', { name: 'Notificări push' });

describe('Notificări push în Profil (FR-34)', () => {
  it('pornirea cere permisiunea și înregistrează dispozitivul, oprirea îl șterge', async () => {
    const device = browser('granted');
    const calls = pushServer();
    renderWithProviders(<ProfilePage />);
    expect(await screen.findByText('Dezactivate pe acest dispozitiv')).toBeInTheDocument();
    await userEvent.click(await pushSwitch());
    expect(await screen.findByText('Activate pe acest dispozitiv')).toBeInTheDocument();
    expect(calls.registered).toEqual(['https://push.example/1']);

    await userEvent.click(await pushSwitch());
    expect(await screen.findByText('Dezactivate pe acest dispozitiv')).toBeInTheDocument();
    expect(calls.deleted).toEqual([DEVICE_ID]);
    expect(device.subscribed()).toBe(false);
  });

  it('după un refuz spune de unde se schimbă', async () => {
    browser('denied');
    const calls = pushServer();
    renderWithProviders(<ProfilePage />);
    await screen.findByText('Dezactivate pe acest dispozitiv');
    await userEvent.click(await pushSwitch());
    expect(await screen.findByText(/^Blocate\./)).toBeInTheDocument();
    expect(await pushSwitch()).toBeDisabled();
    expect(calls.registered).toEqual([]);
  });

  it('când refuză browserul, spune ce e de schimbat; în Brave, setarea exactă', async () => {
    const device = browser('granted');
    pushServer();
    device.pushManager.subscribe.mockRejectedValue(new DOMException('push service error', 'AbortError'));
    const view = renderWithProviders(<ProfilePage />);
    await screen.findByText('Dezactivate pe acest dispozitiv');
    await userEvent.click(await pushSwitch());
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toMatch(/fereastră normală/));
    view.unmount();

    Object.defineProperty(navigator, 'brave', { configurable: true, value: {} });
    renderWithProviders(<ProfilePage />);
    await screen.findByText('Dezactivate pe acest dispozitiv');
    await userEvent.click(await pushSwitch());
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.title).toMatch(/^Brave/));
    Reflect.deleteProperty(navigator, 'brave');
  });

  it('dacă serverul nu îl înregistrează, dispozitivul nu pare abonat', async () => {
    const device = browser('granted');
    pushServer();
    server.use(mswHttp.post(`${API_BASE}/me/push-subscriptions`, () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 })));
    renderWithProviders(<ProfilePage />);
    await screen.findByText('Dezactivate pe acest dispozitiv');
    await userEvent.click(await pushSwitch());
    await waitFor(() => expect(device.pushManager.subscribe).toHaveBeenCalled());
    await waitFor(() => expect(device.subscribed()).toBe(false));
    expect(await pushSwitch()).not.toBeChecked();
  });

  it('fără chei pe server sau fără service worker-ul aplicației, comutatorul e inactiv', async () => {
    browser('granted');
    pushServer(null);
    const view = renderWithProviders(<ProfilePage />);
    expect(await screen.findByText('Nu sunt disponibile momentan.')).toBeInTheDocument();
    view.unmount();

    browser('granted', '/mockServiceWorker.js');
    renderWithProviders(<ProfilePage />);
    expect(await screen.findByText(/^Nu sunt disponibile în acest browser/)).toBeInTheDocument();
    expect(await pushSwitch()).toBeDisabled();
  });

  it('deconectarea șterge dispozitivul; la reautentificare se înregistrează singur, cu cheia nouă', async () => {
    const device = browser('granted');
    const calls = pushServer();
    const view = renderWithProviders(<ProfilePage />);
    await screen.findByText('Dezactivate pe acest dispozitiv');
    await userEvent.click(await pushSwitch());
    await screen.findByText('Activate pe acest dispozitiv');
    await userEvent.click(screen.getByRole('button', { name: 'Deconectare' }));
    await waitFor(() => expect(device.subscribed()).toBe(false));
    expect(calls.deleted).toEqual([DEVICE_ID]);
    view.unmount();

    // Alt utilizator pe același telefon nu e abonat în locul lui.
    await signInAs('teacher');
    const other = renderWithProviders(<MemberLayout />);
    await new Promise((r) => setTimeout(r, 50));
    expect(device.subscribed()).toBe(false);
    other.unmount();

    calls.key = `${KEY.slice(0, -2)}k8`;
    await signInAs('student');
    renderWithProviders(<MemberLayout />);
    await waitFor(() => expect(calls.registered).toEqual(['https://push.example/1', 'https://push.example/2']));
  });
});

describe('Întrebarea de după rezervare', () => {
  it('„Da” activează notificările și nu mai întreabă', async () => {
    const device = browser('granted');
    const calls = pushServer();
    const view = renderWithProviders(<PushInvite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Da, anunță-mă' }));
    await waitFor(() => expect(screen.queryByText('Vrei să te anunțăm?')).not.toBeInTheDocument());
    expect(calls.registered).toHaveLength(1);
    expect(device.notification.requestPermission).toHaveBeenCalledOnce();
    view.unmount();
  });

  it('„Nu, mulțumesc” nu deschide întrebarea browserului și e reținut', async () => {
    const device = browser('granted');
    pushServer();
    const view = renderWithProviders(<PushInvite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nu, mulțumesc' }));
    expect(device.notification.requestPermission).not.toHaveBeenCalled();
    view.unmount();
    renderWithProviders(<PushInvite />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Vrei să te anunțăm?')).not.toBeInTheDocument();
  });
});
