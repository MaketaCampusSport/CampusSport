import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { client } from '@/api/client';
import CheckInPage, { shortCode } from '@/features/admin/checkin/CheckInPage';
import { PasswordLoginForm } from '@/features/auth/PasswordForms';
import WaitlistPage from '@/features/user/waitlist/WaitlistPage';
import { db } from '@/mocks/db';
import { resetMocks, useMockServer } from './msw';
import { renderWithProviders } from './render';
import { signInAs } from './session';

useMockServer();
beforeEach(() => resetMocks());

describe('Corecturi de utilizare (13.8)', () => {
  it('codul scurt: 8 caractere, cu sau fără #', () => {
    expect(shortCode(' #BB935233 ')).toBe('BB935233');
    expect(shortCode('bb935233')).toBe('bb935233');
    expect(shortCode('bb9352')).toBeNull();
    expect(shortCode('a.b.c')).toBeNull();
  });

  it('check-in cu codul scurt: arată numele titularului', async () => {
    await signInAs('admin');
    const booking = db.bookings.find((b) => b.status === 'active' && !b.checked_in_at)!;
    booking.id = 'bb935233-0000-4000-8000-000000000001';
    booking.start = new Date(Date.now() + 5 * 60_000).toISOString();
    booking.end = new Date(Date.now() + 65 * 60_000).toISOString();
    renderWithProviders(<CheckInPage />);
    const input = screen.getByLabelText('Codul rezervării');
    await userEvent.type(input, 'xyz');
    await userEvent.click(screen.getByRole('button', { name: 'Verifică' }));
    expect(await screen.findByText(/Codul nu are forma corectă/)).toBeInTheDocument();
    await userEvent.clear(input);
    await userEvent.type(input, '#BB935233');
    await userEvent.click(screen.getByRole('button', { name: 'Verifică' }));
    expect(await screen.findByText('Acces permis')).toBeInTheDocument();
    expect(screen.getByText(booking.holder_name)).toBeInTheDocument();
  });

  it('parola se poate afișa și ascunde', async () => {
    renderWithProviders(<PasswordLoginForm onSignedIn={() => {}} />);
    const input = screen.getByLabelText('Parolă');
    const toggle = screen.getByRole('button', { name: 'Arată parola' });
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'text');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(toggle);
    expect(input).toHaveAttribute('type', 'password');
  });

  it('termenele urmează Regulile, iar lista de așteptare goală trimite spre rezervare', async () => {
    db.settings.waitlist_offer_minutes = 25;
    await signInAs('teacher');
    expect((await client.me.quota()).terms).toMatchObject({ booking_window_hours: 336, waitlist_offer_minutes: 25 });
    renderWithProviders(<WaitlistPage />);
    expect(await screen.findByText(/valabilă 25 min/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Caută un loc liber' })).toBeInTheDocument();
  });
});
