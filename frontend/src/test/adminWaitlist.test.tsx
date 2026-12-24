import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { client, type AdminWaitlistEntry, type Resource } from '@/api/client';
import AdminBookingsPage from '@/features/admin/bookings/AdminBookingsPage';
import { waitingFor } from '@/features/admin/shared/waitlist';
import { toDateKey } from '@/lib/dates';
import { db } from '@/mocks/db';
import { resetMocks, useMockServer } from './msw';
import { renderWithProviders } from './render';
import { signInAs } from './session';

useMockServer();
beforeEach(() => resetMocks());

const DAY = '2026-12-28';
const hour = (h: number) => `${DAY}T${String(h).padStart(2, '0')}:00:00+02:00`;
const entry = (id: string, over: Partial<AdminWaitlistEntry> = {}): AdminWaitlistEntry => ({
  id,
  day: DAY,
  resource_id: 'court',
  sport_id: null,
  start: hour(18),
  end: hour(19),
  priority: 2,
  status: 'waiting',
  user_name: id,
  user_role: 'student',
  created_at: hour(8),
  ...over,
});

describe('Lista de așteptare la administrator (13.9)', () => {
  it('waitingFor: intervalul, culoarul și bazinul lui, abonările la zi și sport, ofertele', () => {
    const resources = [
      { id: 'court', sport_ids: ['basket'] },
      { id: 'lane', parent_id: 'pool', sport_ids: ['swim'] },
    ] as unknown as Resource[];
    const ids = (list: AdminWaitlistEntry[], resource: string, from: number, to: number) =>
      waitingFor(list, resources, resource, { start: hour(from), end: hour(to) }, DAY).map((e) => e.id);

    // O rezervare de mai multe ore adună pe toți cei care așteaptă una dintre ele.
    expect(ids([entry('a')], 'court', 17, 20)).toEqual(['a']);
    expect(ids([entry('a')], 'court', 19, 20)).toEqual([]);
    expect(ids([entry('p', { resource_id: 'pool' })], 'lane', 18, 19)).toEqual(['p']);
    const sub = { resource_id: null, start: null, end: null };
    expect(ids([entry('s', { ...sub, sport_id: 'basket' }), entry('x', { ...sub, sport_id: 'swim' })], 'court', 10, 11)).toEqual(['s']);
    expect(ids([entry('z', { ...sub, sport_id: 'basket', day: '2026-12-29' })], 'court', 10, 11)).toEqual([]);
    const offered = entry('o', { resource_id: 'pool', status: 'offered', offered_slot: { resource_id: 'lane', start: hour(18), end: hour(19) } });
    expect(ids([offered], 'lane', 18, 19)).toEqual(['o']);
    expect(ids([offered], 'court', 18, 19)).toEqual([]);
  });

  it('Rezervări arată câți așteaptă; la click, numele în ordinea ofertelor', async () => {
    const booking = db.bookings.find((b) => b.status === 'active' && Date.parse(b.start) > Date.now() + 86_400_000 && b.user_id !== 'u-student-1' && b.user_id !== 'u-teacher-1')!;
    const day = toDateKey(new Date(booking.start));
    const join = { day, resource_id: booking.resource_id, start: booking.start, end: booking.end };
    const student = await signInAs('student');
    await client.waitlist.join(join);
    await expect(client.admin.waitlist()).rejects.toMatchObject({ status: 403 });
    const teacher = await signInAs('teacher');
    await client.waitlist.join(join);
    await signInAs('admin');

    renderWithProviders(<AdminBookingsPage />);
    const date = screen.getByLabelText('Data');
    await userEvent.clear(date);
    await userEvent.type(date, day);
    // Doar terenul acela, ca rândul să fie pe prima pagină.
    await userEvent.selectOptions(screen.getByLabelText('Resursă'), await screen.findByRole('option', { name: booking.resource_name }));
    await userEvent.click(await screen.findByRole('button', { name: /Lista de așteptare: 2 persoane/ }));
    const names = within(await screen.findByRole('dialog')).getAllByRole('listitem').map((li) => li.textContent);
    // Profesorul s-a înscris al doilea, dar are prioritate.
    expect(names[0]).toContain(teacher.user.full_name);
    expect(names[1]).toContain(student.user.full_name);
  });
});
