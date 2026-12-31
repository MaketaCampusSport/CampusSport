import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { client } from '@/api/client';
import type { Slot } from '@/api/generated';
import { useSession } from '@/auth/sessionStore';
import { db, resetDb } from '@/mocks/db';
import { resetMemberMocks } from '@/mocks/memberHandlers';
import { server } from '@/mocks/node';
import { setCurrentUser } from '@/mocks/session';
import { signInAs } from '@/test/session';
import { slotView, upcomingSlots } from './booking/SearchPage';
import { placeLabel } from './lib';
import { bookableDays, checkInWindow, dayKey, DEFAULT_TERMS, fmtTime } from './lib';

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
beforeEach(() => {
  resetDb();
  resetMemberMocks();
  setCurrentUser(null);
  useSession.getState().clear();
});

const slot = (over: Partial<Slot>): Slot => ({
  start: '2026-11-05T16:00:00Z',
  end: '2026-11-05T17:00:00Z',
  status: 'free',
  bookable: true,
  ...over,
});

describe('grila de disponibilitate (FR-09)', () => {
  it('mapează stările slotului la ce poate face utilizatorul', () => {
    expect(slotView(slot({}))).toBe('free');
    expect(slotView(slot({ bookable: false }))).toBe('unavailable');
    expect(slotView(slot({ status: 'occupied', bookable: false, waitlist_available: true }))).toBe('waitlist');
    expect(slotView(slot({ status: 'occupied', bookable: false }))).toBe('occupied');
    expect(slotView(slot({ status: 'mine', bookable: false }))).toBe('mine');
    expect(slotView(slot({ status: 'blocked', bookable: false, block_kind: 'pe_class' }))).toBe('pe_class');
    expect(slotView(slot({ status: 'blocked', bookable: false, block_kind: 'emergency' }))).toBe('occupied');
    expect(slotView(slot({ status: 'blocked', bookable: false, block_kind: 'event' }))).toBe('event');
  });
});

describe('cardul resursei', () => {
  it('placeLabel ascunde coordonatele și păstrează textul scris de admin', () => {
    expect(placeLabel('47.0245,28.8322')).toBe('');
    expect(placeLabel(' -12.5 , 44 ')).toBe('');
    expect(placeLabel('Corp B, parter')).toBe('Corp B, parter');
    expect(placeLabel(undefined)).toBe('');
  });
});

describe('orele bazei (Europe/Bucharest, DST)', () => {
  it('afișează ora locală a bazei, nu ora UTC din ISO', () => {
    expect(fmtTime('2026-07-01T15:00:00Z')).toBe('18:00'); // EEST, +03:00
    expect(fmtTime('2026-11-05T16:00:00Z')).toBe('18:00'); // EET, +02:00
    expect(checkInWindow('2026-11-05T16:00:00Z', DEFAULT_TERMS)).toBe('17:50 – 18:15');
  });

  it('termenele vin din Reguli, nu din aplicație', () => {
    const terms = { ...DEFAULT_TERMS, checkin_minutes_before: 30, checkin_minutes_after: 5 };
    expect(checkInWindow('2026-11-05T16:00:00Z', terms)).toBe('17:30 – 18:05');
  });

  it('căutarea arată toate zilele în care rolul poate rezerva', () => {
    const days = (hours: number, now: string) => bookableDays({ ...DEFAULT_TERMS, booking_window_hours: hours }, new Date(now)).map((d) => d.key);
    const noon = '2026-12-24T10:00:00Z';
    expect(days(24, noon)).toEqual(['2026-12-24', '2026-12-25']);
    expect(days(7 * 24, noon)).toHaveLength(8);
    expect(days(14 * 24, noon).at(-1)).toBe('2027-01-07');
    expect(days(1, noon)).toEqual(['2026-12-24']);
  });

  it('orele trecute dispar; rezervarea mea în desfășurare rămâne', () => {
    const at = (h: number, over: Partial<Slot> = {}): Slot => ({
      start: `2026-12-24T${h}:00:00Z`,
      end: `2026-12-24T${h + 1}:00:00Z`,
      status: 'free',
      bookable: true,
      ...over,
    });
    const now = Date.parse('2026-12-24T12:30:00Z');
    expect(upcomingSlots([at(11), at(12), at(13)], now).map((s) => s.start.slice(11, 13))).toEqual(['13']);
    expect(upcomingSlots([at(11, { status: 'mine' }), at(12, { status: 'mine' })], now)).toHaveLength(1);
  });

  it('cheia zilei folosește fusul bazei', () => {
    expect(dayKey('2026-11-05T22:30:00Z')).toBe('2026-11-06');
  });
});

describe('fluxul de rezervare pe serverul simulat', () => {
  it('cere autentificare pentru rutele utilizatorului', async () => {
    await expect(client.me.bookings()).rejects.toMatchObject({ status: 401 });
  });

  it('rezervă, listează, anulează și restituie intrarea', async () => {
    await signInAs('student');
    // Un slot liber, rezervabil, de poimâine (după fereastra de anulare gratuită).
    const day = dayKey(new Date(Date.now() + 2 * 86_400_000));
    const before = await client.me.quota(day);
    const [sport] = await client.catalog.sports();
    const grid = await client.availability.get({ sport: sport!.id, date: day });
    const free = grid.resources.flatMap((r) => r.slots.map((s) => ({ r, s }))).find(({ s }) => s.bookable);
    expect(free).toBeDefined();
    const resource_id = free!.r.resource_id;
    const start = free!.s.start;

    const booking = await client.bookings.create({ resource_id, start });
    expect(booking.qr_token).toContain(booking.id);
    expect((await client.me.quota(day)).remaining).toBe(before.remaining! - 1);
    expect((await client.me.bookings({ scope: 'upcoming' })).items.map((b) => b.id)).toContain(booking.id);

    // O singură rezervare la un moment dat.
    await expect(client.bookings.create({ resource_id, start })).rejects.toMatchObject({ status: 422, code: 'BOOKING_OVERLAP' });

    // Același slot apare acum ca „al meu” în grilă și cu titularul în panoul adminului.
    const after = await client.availability.get({ sport: sport!.id, date: dayKey(start) });
    expect(after.resources.find((r) => r.resource_id === resource_id)?.slots.find((s) => s.start === start)?.status).toBe('mine');

    const result = await client.bookings.cancel(booking.id);
    expect(result.quota_refunded).toBe(true);
    expect((await client.me.quota(day)).remaining).toBe(before.remaining);
    expect((await client.me.bookings({ scope: 'history' })).items.find((b) => b.id === booking.id)?.status).toBe('cancelled');
  });

  it('un slot luat de altcineva dă 409 cu oferta listei de așteptare', async () => {
    await signInAs('student');
    const other = db.bookings.find((b) => b.status === 'active' && Date.parse(b.start) > Date.now() + 86_400_000 && b.user_id !== useSession.getState().user!.id)!;
    await expect(client.bookings.create({ resource_id: other.resource_id, start: other.start })).rejects.toMatchObject({
      status: 409,
      code: 'SLOT_TAKEN',
      body: { waitlist_offer: { resource_id: other.resource_id } },
    });
  });

  it('orele care se suprapun cu altă rezervare a ta nu se pot rezerva pe alte terenuri; profesorul poate', async () => {
    const date = dayKey(new Date(Date.now() + 2 * 86_400_000));
    const grids = async () => (await client.availability.get({ date, sport: (await client.catalog.sports())[0]!.id })).resources;
    await signInAs('student');
    const court = (await grids()).find((r) => r.slots.some((s) => s.bookable))!;
    const start = court.slots.find((s) => s.bookable)!.start;
    const mine = await client.bookings.create({ resource_id: court.resource_id, start });
    const sameTime = (slots: Slot[]) => slots.filter((s) => s.start < mine.end && s.end > mine.start && s.status === 'free');
    const others = (await grids()).filter((r) => r.resource_id !== court.resource_id).flatMap((r) => sameTime(r.slots));
    expect(others.every((s) => slotView(s) === 'overlap')).toBe(true);

    await signInAs('teacher');
    const all = (await grids()).flatMap((r) => r.slots);
    expect(all.some((s) => slotView(s) === 'overlap')).toBe(false);
  });

  it('lista de așteptare refuză dublurile', async () => {
    await signInAs('student');
    const entry = { day: '2026-11-05', resource_id: 'r-1', start: '2026-11-05T16:00:00Z', end: '2026-11-05T17:00:00Z' };
    await client.waitlist.join(entry);
    await expect(client.waitlist.join(entry)).rejects.toMatchObject({ code: 'ALREADY_ON_WAITLIST' });
    expect(await client.me.waitlist()).toHaveLength(1);
  });
});
