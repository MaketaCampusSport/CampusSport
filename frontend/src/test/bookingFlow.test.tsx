import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http as mswHttp, HttpResponse } from 'msw';
import { Route } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { client } from '@/api/client';
import { API_BASE } from '@/api/config';
import type { Booking, Slot } from '@/api/generated';
import ConfirmPage from '@/features/user/booking/ConfirmPage';
import SearchPage from '@/features/user/booking/SearchPage';
import { fmtDayTitle } from '@/features/user/lib';
import MyBookingsPage from '@/features/user/bookings/MyBookingsPage';
import { dayKey, fmtTime } from '@/features/user/lib';
import { db } from '@/mocks/db';
import { server } from '@/mocks/node';
import { useToastStore } from '@/stores/toastStore';
import { resetMocks, useMockServer } from './msw';
import { currentLocation, renderWithProviders } from './render';
import { signInAs } from './session';

useMockServer();

beforeEach(() => {
  resetMocks();
  useToastStore.setState({ toasts: [] });
});

/** Un slot liber și rezervabil de poimâine (după fereastra de anulare gratuită), din grila serverului simulat. */
async function freeSlot(matches: (s: Slot) => boolean = () => true) {
  const [sport] = await client.catalog.sports();
  // Programul diferă pe zile (în weekend e mai scurt), deci căutăm prima zi care are un slot potrivit.
  for (let day = 2; day <= 6; day++) {
    const date = dayKey(new Date(Date.now() + day * 86_400_000));
    const grid = await client.availability.get({ sport: sport!.id, date });
    const found = grid.resources.flatMap((r) => r.slots.map((s) => ({ r, s }))).find(({ s }) => s.bookable && matches(s));
    if (found) return { sport: sport!, date, resourceId: found.r.resource_id, resourceName: found.r.resource_name, slot: found.s };
  }
  throw new Error('Niciun slot potrivit în următoarele zile');
}

const confirmRoute = <Route path="/user/book/:resourceId" element={<ConfirmPage />} />;
function openConfirm(resourceId: string, start: string, end: string, sport?: string) {
  const q = new URLSearchParams({ start, end, ...(sport ? { sport } : {}) });
  return renderWithProviders(null, { path: `/user/book/${resourceId}?${q}`, routes: confirmRoute });
}

describe('Confirmarea rezervării (FR-11)', () => {
  it('fără interval în URL se întoarce la căutare', async () => {
    await signInAs('student');
    renderWithProviders(null, { path: '/user/book/r-1?start=2026-11-12T16:00:00Z', routes: confirmRoute });
    await waitFor(() => expect(currentLocation()?.path).toBe('/user/search'));
  });

  it('un student vede cota rămasă, confirmă și primește codul QR', async () => {
    await signInAs('student');
    const { sport, resourceId, resourceName, slot } = await freeSlot();
    const quota = await client.me.quota(dayKey(slot.start));
    openConfirm(resourceId, slot.start, slot.end, sport.id);

    expect(await screen.findByText(`${quota.remaining! - 1} din ${quota.limit} rămân`)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: resourceName })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmă rezervarea' }));

    expect(await screen.findByText('GATA!')).toBeInTheDocument();
    expect(screen.getByLabelText(/cod/i, { selector: 'svg' })).toBeInTheDocument();
    expect(screen.getAllByText(fmtTime(slot.start), { exact: false }).length).toBeGreaterThan(0);
    expect((await client.me.quota(dayKey(slot.start))).remaining).toBe(quota.remaining! - 1);
  });

  it('pentru o rezervare din altă lună se arată cota acelei luni', async () => {
    const { user } = await signInAs('student');
    const template = db.bookings.find((b) => b.user_id === user.id)!;
    db.bookings = db.bookings.filter((b) => b.user_id !== user.id);
    // Două rezervări în februarie; în celelalte luni, niciuna.
    for (const d of ['02', '03']) db.bookings.push({ ...template, id: `feb-${d}`, status: 'completed', start: `2030-02-${d}T10:00:00Z`, end: `2030-02-${d}T11:00:00Z` });
    openConfirm(db.resources[0]!.id, '2030-02-05T10:00:00Z', '2030-02-05T11:00:00Z');
    expect(await screen.findByText('Folosești 1 intrare din cota pe februarie')).toBeInTheDocument();
    expect(screen.getByText('4 din 7 rămân')).toBeInTheDocument();
  });

  it('arată poza sălii; dacă nu se încarcă, poza sportului', async () => {
    await signInAs('student');
    const { sport, resourceId, slot } = await freeSlot();
    db.resources.find((r) => r.id === resourceId)!.photo_url = 'https://exemplu.test/sala.jpg';
    openConfirm(resourceId, slot.start, slot.end, sport.id);
    const image = () => document.querySelector('main img');
    await waitFor(() => expect(image()).toHaveAttribute('src', 'https://exemplu.test/sala.jpg'));
    fireEvent.error(image()!);
    expect(image()).not.toHaveAttribute('src', 'https://exemplu.test/sala.jpg');
  });

  it('un profesor nu are cotă lunară afișată', async () => {
    await signInAs('teacher');
    const { resourceId, resourceName, slot } = await freeSlot();
    openConfirm(resourceId, slot.start, slot.end);
    expect(await screen.findByRole('heading', { name: resourceName })).toBeInTheDocument();
    expect(screen.queryByText(/Folosești 1 intrare/)).not.toBeInTheDocument();
  });

  it('alegi durata: rezervarea ține mai multe ore la rând și folosește o singură intrare', async () => {
    await signInAs('student');
    const { resourceId, slot } = await freeSlot((s) => (s.max_slots ?? 1) >= 3);
    const quota = await client.me.quota(dayKey(slot.start));
    openConfirm(resourceId, slot.start, slot.end);

    const durations = await screen.findByRole('group', { name: 'Alege durata' });
    expect(within(durations).getAllByRole('button').map((b) => b.textContent)).toEqual(['1 h', '2 h', '3 h']);
    const end = new Date(Date.parse(slot.start) + 3 * 3_600_000).toISOString();
    await userEvent.click(within(durations).getByRole('button', { name: '3 h' }));
    expect(screen.getByText(`${fmtTime(slot.start)} – ${fmtTime(end)}`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirmă rezervarea' }));

    expect(await screen.findByText('GATA!')).toBeInTheDocument();
    expect(screen.getByText(`${fmtTime(slot.start)} – ${fmtTime(end)}`)).toBeInTheDocument();
    expect((await client.me.quota(dayKey(slot.start))).remaining).toBe(quota.remaining! - 1);
  });

  it('un profesor poate alege până la 6 ore', async () => {
    await signInAs('teacher');
    const { resourceId, slot } = await freeSlot((s) => (s.max_slots ?? 1) >= 4);
    openConfirm(resourceId, slot.start, slot.end);
    const durations = await screen.findByRole('group', { name: 'Alege durata' });
    expect(within(durations).getAllByRole('button')).toHaveLength(slot.max_slots!);
    expect(slot.max_slots).toBeLessThanOrEqual(6);
  });

  it('un interval ocupat între timp oferă lista de așteptare, iar înscrierea reușește', async () => {
    await signInAs('student');
    const { resourceId, slot } = await freeSlot();
    // Altcineva rezervă primul.
    const other = await client.bookings.create({ resource_id: resourceId, start: slot.start });
    db.bookings.find((b) => b.id === other.id)!.user_id = 'altcineva';
    openConfirm(resourceId, slot.start, slot.end);

    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Confirmă rezervarea' }));
    // Figma 1.5: fereastra „Slot ocupat” urcă de jos, peste ecranul de confirmare.
    const sheet = await screen.findByRole('dialog');
    expect(sheet).toHaveTextContent('Slot ocupat');
    expect(sheet).toHaveTextContent('Cota ta nu a fost consumată');
    expect(within(sheet).getByRole('button', { name: 'Alege alt slot' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmă rezervarea', hidden: true })).toBeDisabled();

    await user.click(within(sheet).getByRole('button', { name: 'Intră pe lista de așteptare' }));
    expect(await within(sheet).findByText('Ești pe lista de așteptare')).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Înapoi la ore' })).toBeInTheDocument();
    expect(await client.me.waitlist()).toEqual([expect.objectContaining({ resource_id: resourceId, start: slot.start })]);
  });

  it('cota epuizată blochează confirmarea', async () => {
    await signInAs('student');
    const { resourceId, slot } = await freeSlot();
    server.use(
      mswHttp.post(`${API_BASE}/bookings`, () =>
        HttpResponse.json({ code: 'QUOTA_EXHAUSTED', message_ro: 'Cota e epuizată.', message_en: 'Quota used up.' }, { status: 422 }),
      ),
    );
    openConfirm(resourceId, slot.start, slot.end);
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmă rezervarea' }));
    expect(await screen.findByText('Cota lunară a fost epuizată')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmă rezervarea' })).toBeDisabled();
  });

  it('orice altă eroare își afișează mesajul și permite o nouă încercare', async () => {
    await signInAs('student');
    const { resourceId, slot } = await freeSlot();
    server.use(
      mswHttp.post(`${API_BASE}/bookings`, () =>
        HttpResponse.json({ code: 'OUTSIDE_BOOKING_WINDOW', message_ro: 'Prea departe în viitor.', message_en: 'Too far ahead.' }, { status: 422 }),
      ),
    );
    openConfirm(resourceId, slot.start, slot.end);
    await userEvent.click(await screen.findByRole('button', { name: 'Confirmă rezervarea' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Prea departe în viitor.');
    expect(screen.getByRole('button', { name: 'Confirmă rezervarea' })).toBeEnabled();
  });
});

describe('Căutarea (pasul 1)', () => {
  it('alegerea unei ore libere duce la confirmare cu intervalul exact al slotului', async () => {
    await signInAs('student');
    const { sport, date, resourceId, resourceName, slot } = await freeSlot();
    renderWithProviders(null, {
      path: `/user/search?sport=${sport.id}&date=${date}`,
      routes: <Route path="/user/search" element={<SearchPage />} />,
    });
    const user = userEvent.setup();
    const continueButton = await screen.findByRole('button', { name: 'Continuă' });
    expect(continueButton).toBeDisabled();

    const group = await screen.findByRole('group', { name: `Sloturi orare pentru ${resourceName}` });
    await user.click(within(group).getByRole('button', { name: new RegExp(`^${fmtTime(slot.start)}`) }));
    await user.click(continueButton);

    await waitFor(() => expect(currentLocation()?.path).toMatch(new RegExp(`^/user/book/${resourceId}\\?`)));
    const params = new URLSearchParams(currentLocation()!.path.split('?')[1]);
    expect(Object.fromEntries(params)).toEqual({ start: slot.start, end: slot.end, sport: sport.id });
  });
});

describe('Rezervările mele', () => {
  const booking = (id: string, start: string, over: Partial<Booking> = {}): Booking =>
    ({
      id,
      resource_id: 'r-1',
      resource_name: `Teren ${id}`,
      user_id: 'u-student-1',
      start,
      end: new Date(Date.parse(start) + 3_600_000).toISOString(),
      status: 'active',
      checked_in_at: null,
      participants_count: 1,
      qr_token: `${id}.n.s`,
      ...over,
    }) as Booking;

  const page = () => renderWithProviders(<MyBookingsPage />, { path: '/user/bookings' });

  it('viitoarele, de la cea mai apropiată', async () => {
    await signInAs('student');
    const soon = new Date(Date.now() + 86_400_000).toISOString();
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
    server.use(
      mswHttp.get(`${API_BASE}/me/bookings`, () =>
        HttpResponse.json({ page: 1, page_size: 50, total: 2, items: [booking('bbbbbbbb', later), booking('aaaaaaaa', soon)] }),
      ),
    );
    page();
    const names = await screen.findAllByText(/^Teren /);
    expect(names.map((n) => n.textContent)).toEqual(['Teren aaaaaaaa', 'Teren bbbbbbbb']);
  });

  it('fără rezervări: mesaj gol', async () => {
    await signInAs('teacher');
    server.use(
      mswHttp.get(`${API_BASE}/me/bookings`, () => HttpResponse.json({ page: 1, page_size: 50, total: 0, items: [] })),
    );
    page();
    expect(await screen.findByText('Nu ai rezervări viitoare')).toBeInTheDocument();
  });

  it('anularea la timp restituie intrarea și spune asta', async () => {
    await signInAs('student');
    const { resourceId, slot } = await freeSlot();
    const created = await client.bookings.create({ resource_id: resourceId, start: slot.start });
    page();
    const user = userEvent.setup();
    const row = (await screen.findByText(`#${created.id.slice(0, 8).toUpperCase()}`)).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Anulează' }));
    const dialog = await screen.findByRole('dialog');
    // Cu două rezervări pe același teren, ziua spune pe care o anulezi.
    expect(dialog).toHaveTextContent(fmtDayTitle(slot.start, 'ro'));
    await user.click(within(dialog).getByRole('button', { name: 'Da, anulează' }));

    await waitFor(() =>
      expect(useToastStore.getState().toasts.map((t) => t.title)).toContain('Rezervare anulată. Intrarea a fost restituită.'),
    );
    // Rezervarea trece în istoric; cea primită din datele demo rămâne.
    await waitFor(() => expect(row).not.toBeInTheDocument());
    expect((await client.me.bookings({ scope: 'history' })).items.find((b) => b.id === created.id)?.status).toBe('cancelled');
  });
});
