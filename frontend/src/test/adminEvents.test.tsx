import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { client } from '@/api/client';
import EventsPage from '@/features/admin/events/EventsPage';
import { addDays, fmtTime, toDateKey } from '@/lib/dates';
import { db } from '@/mocks/db';
import { blocksOverlapping } from '@/mocks/occupancy';
import { useToastStore } from '@/stores/toastStore';
import { resetMocks, useMockServer } from './msw';
import { renderWithProviders } from './render';
import { signInAs } from './session';

useMockServer();
beforeEach(async () => {
  resetMocks();
  await signInAs('admin');
});

const eventBlocks = (reason: string) => db.blocks.filter((b) => b.kind === 'event' && b.reason === reason);
const nameOf = (id: string) => db.resources.find((r) => r.id === id)!.name;

describe('Evenimente (FR-21, FR-22)', () => {
  it('un eveniment pe două terenuri apare o dată și se anulează de pe amândouă', async () => {
    const user = userEvent.setup();
    renderWithProviders(<EventsPage />);
    const row = (await screen.findByText('Cupa Rectorului – fotbal')).closest('li')!;
    await waitFor(() => expect(row).toHaveTextContent(`${nameOf('r-football-1')}, ${nameOf('r-football-2')}`));
    expect(screen.getAllByText('Cupa Rectorului – fotbal')).toHaveLength(1);

    await user.click(within(row).getByRole('button', { name: /Anulează/ }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Anulezi evenimentul?' })).getByRole('button', { name: 'Anulează' }));
    await waitFor(() => expect(eventBlocks('Cupa Rectorului – fotbal')).toHaveLength(0));
    await waitFor(() => expect(screen.queryByText('Cupa Rectorului – fotbal')).not.toBeInTheDocument());
  });

  it('arată rezervările suprapuse și le anulează doar după confirmare', async () => {
    const user = userEvent.setup();
    const booking = db.bookings.find(
      (b) => b.status === 'active' && new Date(b.start) > addDays(new Date(), 1) && !blocksOverlapping(b.resource_id, new Date(b.start), new Date(b.end)).length,
    )!;
    renderWithProviders(<EventsPage />);
    await user.type(await screen.findByLabelText('Denumire'), 'Gala sportului');
    await user.click(await screen.findByRole('button', { name: nameOf(booking.resource_id) }));
    const fill = async (label: string, value: string) => {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), value);
    };
    await fill('Data', toDateKey(new Date(booking.start)));
    await fill('De la', fmtTime(booking.start));
    await fill('Până la', fmtTime(booking.end));
    await user.click(screen.getByRole('button', { name: 'Creează evenimentul' }));

    expect(await screen.findByText('1 rezervare în conflict')).toBeInTheDocument();
    expect(screen.getByText(booking.holder_name!)).toBeInTheDocument();
    expect(booking.status).toBe('active');
    expect(eventBlocks('Gala sportului')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Creează și anulează 1 rezervare' }));
    await waitFor(() => expect(eventBlocks('Gala sportului')).toHaveLength(1));
    expect(booking).toMatchObject({ status: 'cancelled', cancel_source: 'event' });
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Evenimentul „Gala sportului” a fost creat');
  });

  it('peste alt eveniment nu se creează nimic, pe nicio resursă', async () => {
    const taken = eventBlocks('Ziua porților deschise')[0]!;
    const input = { resource_ids: ['r-tennis', taken.resource_id], reason: 'Altul', start: taken.start, end: taken.end!, confirm_conflicts: true };
    await expect(client.admin.createEvent(input)).rejects.toMatchObject({ status: 409, code: 'BLOCK_CONFLICT' });
    expect(eventBlocks('Altul')).toHaveLength(0);
  });

  it('cere denumirea și resursele înainte de trimitere', async () => {
    const user = userEvent.setup();
    renderWithProviders(<EventsPage />);
    await user.click(await screen.findByRole('button', { name: 'Creează evenimentul' }));
    expect(screen.getByText('Introdu denumirea.')).toBeInTheDocument();
    expect(screen.getByText('Alege cel puțin o resursă.')).toBeInTheDocument();
  });
});
