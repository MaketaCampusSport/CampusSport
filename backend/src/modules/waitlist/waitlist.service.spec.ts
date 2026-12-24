import { AppException } from '../../common/errors/app.exception';
import type { Resource, WaitlistEntry } from '../../database/entities';
import { EXAMPLE_RESOURCES, EXAMPLE_SPORTS, STANDARD_HOURS } from '../../database/seeds/example-data';
import { scriptedDb, updated } from '../../testing/scripted-db';
import type { SqlHandler } from '../../testing/scripted-db';
import { TEST_CONFIG, TEST_USERS } from '../../testing/test-app';
import { DEFAULT_RULES } from '../settings/settings.service';
import { toWaitlistResponse } from './dto/waitlist.dto';
import { WaitlistService } from './waitlist.service';

const NOW = new Date('2026-11-12T16:05:00+02:00'); // Thursday
const START = new Date('2026-11-12T18:00:00+02:00');
const END = new Date('2026-11-12T19:00:00+02:00');
const COURT = {
  id: EXAMPLE_RESOURCES.basketballCourt.id,
  name: 'Teren baschet 2',
  openingHours: STANDARD_HOURS,
  slotMinutes: 60,
  active: true,
  sports: [{ id: EXAMPLE_SPORTS.basketball.id }],
} as unknown as Resource;
const student = TEST_USERS.student;

function setup(
  opts: {
    handlers?: SqlHandler[];
    resource?: Resource | null;
    entry?: Partial<WaitlistEntry> | null;
    sportExists?: boolean;
  } = {},
) {
  const builderCalls: unknown[][] = [];
  const qb: Record<string, unknown> = {};
  for (const name of ['where', 'andWhere', 'orderBy', 'addOrderBy', 'innerJoinAndMapOne']) {
    qb[name] = (...args: unknown[]) => {
      builderCalls.push([name, ...args]);
      return qb;
    };
  }
  qb.getMany = async () => [];
  const entries = {
    findOneBy: jest.fn(async () => (opts.entry === undefined ? null : opts.entry)),
    delete: jest.fn(async () => undefined),
    create: jest.fn((e: Partial<WaitlistEntry>) => e),
    save: jest.fn(async (e: Partial<WaitlistEntry>) => ({
      id: 'w1',
      status: 'waiting',
      offeredAt: null,
      offerExpiresAt: null,
      ...e,
    })),
    createQueryBuilder: jest.fn(() => qb),
  };
  const resource = opts.resource === undefined ? COURT : opts.resource;
  const db = scriptedDb(opts.handlers ?? [], {
    Resource: { findOne: async () => resource, findOneBy: async () => resource },
    Sport: { existsBy: async () => opts.sportExists ?? true },
    WaitlistEntry: entries,
  });
  const bookings = { create: jest.fn() };
  const jobs = { notify: jest.fn(), offerExpires: jest.fn(), slotFreed: jest.fn() };
  const settings = { rules: jest.fn(async () => DEFAULT_RULES) };
  const waitlist = new WaitlistService(
    db.dataSource as never,
    bookings as never,
    settings as never,
    jobs as never,
    TEST_CONFIG,
  );
  return { waitlist, db, bookings, jobs, entries, builderCalls };
}

const offered = (overrides: Partial<WaitlistEntry> = {}): Partial<WaitlistEntry> => ({
  id: 'w1',
  userId: student.id,
  status: 'offered',
  offerExpiresAt: new Date(NOW.getTime() + 60_000),
  offeredResourceId: COURT.id,
  offeredPeriod: { start: START, end: END },
  ...overrides,
});

describe('WaitlistService.join, validation (FR-13, FR-30)', () => {
  const slotDto = {
    day: '2026-11-12',
    resource_id: COURT.id,
    start: START.toISOString(),
    end: END.toISOString(),
  };

  it('a suspended user cannot join', async () => {
    const { waitlist } = setup();
    await expect(waitlist.join(TEST_USERS.suspended, slotDto, NOW)).rejects.toMatchObject({
      code: 'ACCOUNT_SUSPENDED',
    });
  });

  it('a resource subscription needs start and end', async () => {
    const { waitlist } = setup();
    await expect(
      waitlist.join(student, { day: '2026-11-12', resource_id: COURT.id }, NOW),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      body: { details: { fields: { start: expect.any(Array), end: expect.any(Array) } } },
    });
  });

  it('a pool can be subscribed to as a whole at one time (any of its lanes will do)', async () => {
    const pool = { ...COURT, id: 'pool-id', name: 'Bazin' } as Resource;
    const { waitlist } = setup({ resource: pool });
    await expect(waitlist.join(student, { ...slotDto, resource_id: 'pool-id' }, NOW)).resolves.toMatchObject({
      resource_id: 'pool-id',
      status: 'waiting',
    });
  });

  it('an inactive or unknown resource is NOT_FOUND', async () => {
    await expect(
      setup({ resource: { ...COURT, active: false } as Resource }).waitlist.join(student, slotDto, NOW),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(setup({ resource: null }).waitlist.join(student, slotDto, NOW)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('the day must be the day of start', async () => {
    const { waitlist } = setup();
    await expect(waitlist.join(student, { ...slotDto, day: '2026-11-13' }, NOW)).rejects.toMatchObject({
      body: { details: { fields: { day: ['must be the day of start'] } } },
    });
  });

  it('a slot that already started cannot be waited for', async () => {
    const { waitlist } = setup();
    const later = new Date('2026-11-12T18:10:00+02:00');
    await expect(waitlist.join(student, slotDto, later)).rejects.toMatchObject({
      body: { details: { fields: { start: ['the slot has already started'] } } },
    });
  });

  it('a day + sport subscription needs a sport and no start/end', async () => {
    const { waitlist } = setup();
    await expect(waitlist.join(student, { day: '2026-11-12' }, NOW)).rejects.toMatchObject({
      body: { details: { fields: { sport_id: expect.any(Array) } } },
    });
    await expect(
      waitlist.join(
        student,
        { day: '2026-11-12', sport_id: EXAMPLE_SPORTS.basketball.id, start: START.toISOString() },
        NOW,
      ),
    ).rejects.toMatchObject({ body: { details: { fields: { resource_id: ['required with start/end'] } } } });
  });

  it('an unknown sport is NOT_FOUND and a past day is refused', async () => {
    await expect(
      setup({ sportExists: false }).waitlist.join(student, { day: '2026-11-12', sport_id: 'x' }, NOW),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      setup().waitlist.join(student, { day: '2026-11-11', sport_id: EXAMPLE_SPORTS.basketball.id }, NOW),
    ).rejects.toMatchObject({ body: { details: { fields: { day: ['must not be in the past'] } } } });
  });

  it('a day + sport subscription is stored without resource or period', async () => {
    const { waitlist, entries } = setup();
    await waitlist.join(
      TEST_USERS.teacher,
      { day: '2026-11-12', sport_id: EXAMPLE_SPORTS.basketball.id },
      NOW,
    );
    expect(entries.create).toHaveBeenCalledWith({
      userId: TEST_USERS.teacher.id,
      day: '2026-11-12',
      priority: 1,
      resourceId: null,
      sportId: EXAMPLE_SPORTS.basketball.id,
      period: null,
    });
  });

  it('other database errors are rethrown', async () => {
    const { waitlist, entries } = setup();
    const boom = new Error('boom');
    entries.save.mockRejectedValueOnce(boom);
    await expect(waitlist.join(student, slotDto, NOW)).rejects.toBe(boom);
  });
});

describe('WaitlistService.listForAdmin', () => {
  it('one day or from today on, in the order in which a freed slot is offered', async () => {
    const { waitlist, builderCalls } = setup();
    await waitlist.listForAdmin(undefined, NOW);
    expect(builderCalls).toContainEqual(['andWhere', 'w.day >= :day', { day: '2026-11-12' }]);
    expect(builderCalls.filter(([m]) => String(m).endsWith('rderBy')).map(([, column]) => column)).toEqual([
      'w.day',
      'w.priority',
      'w.created_at',
    ]);
    await waitlist.listForAdmin('2026-11-20', NOW);
    expect(builderCalls).toContainEqual(['andWhere', 'w.day = :day', { day: '2026-11-20' }]);
  });
});

describe('WaitlistService.listMine / leave', () => {
  it('lists the caller’s entries from today on, in the facility time zone', async () => {
    const { waitlist, builderCalls } = setup();
    // 23:30 UTC on 11 November is already 12 November in Chisinau.
    await waitlist.listMine(student, new Date('2026-11-11T23:30:00Z'));
    expect(builderCalls).toContainEqual(['where', 'w.user_id = :userId', { userId: student.id }]);
    expect(builderCalls).toContainEqual(['andWhere', 'w.day >= :today', { today: '2026-11-12' }]);
  });

  it('leave is NOT_FOUND for an entry of someone else', async () => {
    const { waitlist, entries } = setup({ entry: null });
    await expect(waitlist.leave(student, 'w1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(entries.delete).not.toHaveBeenCalled();
  });

  it('leaving a waiting entry does not free anything', async () => {
    const { waitlist, entries, jobs } = setup({ entry: { id: 'w1', status: 'waiting' } });
    await waitlist.leave(student, 'w1');
    expect(entries.delete).toHaveBeenCalledWith({ id: 'w1' });
    expect(jobs.slotFreed).not.toHaveBeenCalled();
  });
});

describe('WaitlistService.accept, inside the booking transaction (FR-32)', () => {
  /** Runs the `inTransaction` hook that accept() hands to BookingsService.create. */
  async function runHook(updateResult: unknown) {
    const s = setup({ entry: offered() });
    const em = {
      query: jest.fn(async (sql: string) => (/status = 'accepted'/.test(sql) ? updateResult : [])),
    };
    s.bookings.create.mockImplementationOnce(
      async (_u, _dto, options: { inTransaction: (e: unknown) => Promise<void> }) => {
        await options.inTransaction(em);
        return { id: 'booking' };
      },
    );
    return { ...s, em, result: s.waitlist.accept(student, 'w1', NOW) };
  }

  it('marks the entry accepted and sends simultaneous offers for the slot back to waiting', async () => {
    const { result, em } = await runHook(updated([1]));
    await expect(result).resolves.toEqual({ id: 'booking' });
    const [accept, reset] = em.query.mock.calls as unknown as [string, unknown[]][];
    expect(accept[1]).toEqual(['w1']);
    expect(reset[0]).toContain("SET status = 'waiting'");
    expect(reset[1]).toEqual(['w1', COURT.id, START, END]);
  });

  it('OFFER_TAKEN when the entry is no longer offered at commit time', async () => {
    const { result, em } = await runHook(updated([]));
    await expect(result).rejects.toMatchObject({ code: 'OFFER_TAKEN' });
    expect(em.query).toHaveBeenCalledTimes(1);
  });

  it('a lost slot resets this offer to waiting', async () => {
    const { waitlist, bookings, db } = setup({ entry: offered() });
    bookings.create.mockRejectedValueOnce(new AppException('SLOT_BLOCKED'));
    await expect(waitlist.accept(student, 'w1', NOW)).rejects.toMatchObject({ code: 'OFFER_TAKEN' });
    expect(db.sql(/SET status = 'waiting'/)[0].params).toEqual(['w1']);
  });

  it('other booking errors (e.g. quota) are passed through unchanged', async () => {
    const { waitlist, bookings, db } = setup({ entry: offered() });
    bookings.create.mockRejectedValueOnce(new AppException('QUOTA_EXHAUSTED'));
    await expect(waitlist.accept(student, 'w1', NOW)).rejects.toMatchObject({ code: 'QUOTA_EXHAUSTED' });
    expect(db.calls).toHaveLength(0);
  });

  it('an entry that is still waiting has nothing to accept', async () => {
    const { waitlist } = setup({
      entry: offered({ status: 'waiting', offeredResourceId: null, offeredPeriod: null }),
    });
    await expect(waitlist.accept(student, 'w1', NOW)).rejects.toMatchObject({ code: 'OFFER_TAKEN' });
  });

  it('a simultaneous offer (no deadline) can be accepted', async () => {
    const { waitlist, bookings } = setup({ entry: offered({ offerExpiresAt: null }) });
    bookings.create.mockResolvedValueOnce({ id: 'booking' });
    await expect(waitlist.accept(student, 'w1', NOW)).resolves.toEqual({ id: 'booking' });
  });
});

describe('WaitlistService worker side (SDD 7.2)', () => {
  it('an inactive resource offers nothing', async () => {
    const { waitlist, db } = setup({ resource: { ...COURT, active: false } as Resource });
    await expect(waitlist.offerFreedPeriod(COURT.id, { start: START, end: END }, NOW)).resolves.toEqual([]);
    expect(db.calls).toHaveLength(0);
  });

  it('a freed lane is also offered to whoever waits for its whole pool at that time', async () => {
    const lane = {
      ...COURT,
      id: 'lane-2',
      name: 'Bazin · Culoar 2',
      parentId: 'pool-id',
      laneNumber: 2,
    } as Resource;
    const { waitlist, db } = setup({
      resource: lane,
      handlers: [[/FROM waitlist w JOIN users/, () => [{ id: 'w-pool', user_id: student.id }]]],
    });
    await waitlist.offerFreedPeriod(lane.id, { start: START, end: END }, NOW);
    const [candidates] = db.sql(/FROM waitlist w JOIN users/);
    expect(candidates.params[0]).toEqual(['lane-2', 'pool-id']);
    const [offer] = db.sql(/SET status = 'offered'/);
    expect(offer.params[0]).toEqual(['w-pool']);
    expect(offer.params[3]).toBe('lane-2'); // the offer is for the lane that freed up
  });

  it('an ordinary resource only serves its own waiting entries', async () => {
    const { waitlist, db } = setup();
    await waitlist.offerFreedPeriod(COURT.id, { start: START, end: END }, NOW);
    expect(db.sql(/FROM waitlist w JOIN users/)[0].params[0]).toEqual([COURT.id]);
  });

  it('slotsWithin keeps future grid slots inside the period, across days', () => {
    const { waitlist } = setup();
    const slots = waitlist.slotsWithin(
      COURT,
      { start: new Date('2026-11-12T21:00:00+02:00'), end: new Date('2026-11-13T09:00:00+02:00') },
      NOW,
    );
    expect(slots.map((s) => s.start.toISOString())).toEqual([
      '2026-11-12T19:00:00.000Z', // 21:00 Thursday
      '2026-11-13T05:00:00.000Z', // 07:00 Friday
      '2026-11-13T06:00:00.000Z', // 08:00 Friday
    ]);
  });

  it('slotsWithin drops slots that already started', () => {
    const { waitlist } = setup();
    const slots = waitlist.slotsWithin(
      COURT,
      { start: new Date('2026-11-12T15:00:00+02:00'), end: new Date('2026-11-12T18:00:00+02:00') },
      NOW,
    );
    expect(slots.map((s) => s.start.toISOString())).toEqual(['2026-11-12T15:00:00.000Z']);
  });

  it('expireOffer does nothing when the offer was answered meanwhile', async () => {
    const { waitlist, db } = setup({ handlers: [[/SET status = 'expired'/, () => updated([])]] });
    await waitlist.expireOffer('w1', NOW);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].params).toEqual(['w1', NOW]);
  });

  it('expireOffer passes the slot on to the next candidate', async () => {
    const { waitlist } = setup({
      handlers: [
        [
          /SET status = 'expired'/,
          () => updated([{ offered_resource_id: COURT.id, start: START, end: END }]),
        ],
      ],
    });
    const offer = jest.spyOn(waitlist, 'offerFreedPeriod').mockResolvedValueOnce([]);
    await waitlist.expireOffer('w1', NOW);
    expect(offer).toHaveBeenCalledWith(COURT.id, { start: START, end: END }, NOW);
  });
});

describe('toWaitlistResponse', () => {
  const base = {
    id: 'w1',
    userId: student.id,
    day: '2026-11-12',
    resourceId: COURT.id,
    sportId: null,
    period: { start: START, end: END },
    priority: 2,
    createdAt: NOW,
  } as unknown as WaitlistEntry;

  it('a waiting entry has no offered slot', () => {
    const r = toWaitlistResponse(
      { ...base, status: 'waiting', offeredAt: null, offerExpiresAt: null } as WaitlistEntry,
      TEST_CONFIG.facilityTimezone,
    );
    expect(r).toMatchObject({
      start: '2026-11-12T18:00:00+02:00',
      end: '2026-11-12T19:00:00+02:00',
      offered_at: null,
    });
    expect(r).not.toHaveProperty('offered_slot');
  });

  it('an offered entry carries the offered slot', () => {
    const r = toWaitlistResponse(
      {
        ...base,
        status: 'offered',
        offeredAt: NOW,
        offerExpiresAt: null,
        offeredResourceId: COURT.id,
        offeredPeriod: { start: START, end: END },
      } as WaitlistEntry,
      TEST_CONFIG.facilityTimezone,
    );
    expect(r.offered_slot).toEqual({
      resource_id: COURT.id,
      start: '2026-11-12T18:00:00+02:00',
      end: '2026-11-12T19:00:00+02:00',
    });
  });
});
