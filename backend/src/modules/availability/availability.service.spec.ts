import type { Resource } from '../../database/entities';
import { EXAMPLE_RESOURCES } from '../../database/seeds/example-data';
import { scriptedDb } from '../../testing/scripted-db';
import { TEST_CONFIG, TEST_USERS } from '../../testing/test-app';
import { DEFAULT_RULES } from '../settings/settings.service';
import { AvailabilityService } from './availability.service';
import { buildGrid } from './grid';

// The grid itself is covered by grid.spec.ts; here only what the service feeds into it matters.
jest.mock('./grid', () => ({ buildGrid: jest.fn(() => []) }));
const grid = buildGrid as jest.MockedFunction<typeof buildGrid>;

const COURT = { id: EXAMPLE_RESOURCES.basketballCourt.id, name: 'Teren baschet 2' } as Resource;
const HALL = { id: EXAMPLE_RESOURCES.sportsHall.id, name: 'Sala polivalentă' } as Resource;
const DATE = '2026-11-12';
const NOW = new Date('2026-11-12T10:00:00+02:00');
const OWN = {
  resource_name: 'Bazin',
  start: new Date('2026-11-12T18:00:00+02:00'),
  end: new Date('2026-11-12T19:00:00+02:00'),
};

function setup(rows: unknown[] = [], lanes: unknown[] = []) {
  const db = scriptedDb([[/FROM occupancy o/, () => rows]], {
    Resource: { find: jest.fn(async () => lanes) },
  });
  const catalog = {
    getResource: jest.fn(async () => COURT),
    getSport: jest.fn(async () => ({ id: 'sport' })),
    findResources: jest.fn(async () => [COURT, HALL]),
  };
  const quota = {
    counters: jest.fn(async () => ({ used: 2, refunded: 1 })),
    activeBookings: jest.fn(async () => 1),
    bookingsBetween: jest.fn(async () => [OWN]),
  };
  const settings = { rules: jest.fn(async () => DEFAULT_RULES) };
  const service = new AvailabilityService(
    db.dataSource as never,
    catalog as never,
    quota as never,
    settings as never,
    TEST_CONFIG,
  );
  return { service, db, catalog, quota };
}

beforeEach(() => grid.mockClear());

describe('AvailabilityService.getAvailability (FR-10, FR-11)', () => {
  it('neither resource nor sport is a 400 with a bilingual message', async () => {
    const { service } = setup();
    await expect(service.getAvailability({ date: DATE })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      body: { message_ro: 'Alege o resursă sau un sport.', message_en: 'Choose a resource or a sport.' },
    });
  });

  it('by resource: looks it up for the caller (inactive ones stay hidden)', async () => {
    const { service, catalog } = setup();
    const view = await service.getAvailability({ resource: COURT.id, date: DATE }, TEST_USERS.student, NOW);
    expect(catalog.getResource).toHaveBeenCalledWith(COURT.id, TEST_USERS.student);
    expect(view).toEqual({ date: DATE, resources: [] });
    expect(grid.mock.calls[0][0].resources).toEqual([COURT]);
  });

  it('by resource: a pool returns the grids of its lanes instead of its own', async () => {
    const { service } = setup([], [HALL, COURT]);
    await service.getAvailability({ resource: 'pool', date: DATE }, TEST_USERS.student, NOW);
    expect(grid.mock.calls[0][0].resources).toEqual([HALL, COURT]);
  });

  it('looks up the pool names of the lanes in the grid, and nothing when there are no lanes', async () => {
    const { service, db } = setup();
    await service.gridFor([COURT], DATE, TEST_USERS.student, NOW);
    expect(db.sql(/SELECT id, name FROM resources/)).toHaveLength(0);
    const lanes = setup();
    lanes.db.calls.length = 0;
    await lanes.service.gridFor(
      [{ ...COURT, parentId: 'pool-id', laneNumber: 1 }],
      DATE,
      TEST_USERS.student,
      NOW,
    );
    expect(lanes.db.sql(/SELECT id, name FROM resources/)[0].params).toEqual([['pool-id']]);
  });

  it('by sport: checks that the sport exists, then takes every compatible resource', async () => {
    const { service, catalog } = setup();
    await service.getAvailability({ sport: 'sport', date: DATE }, undefined, NOW);
    expect(catalog.getSport).toHaveBeenCalledWith('sport');
    expect(catalog.findResources).toHaveBeenCalledWith({ sportId: 'sport' });
    expect(grid.mock.calls[0][0].resources).toEqual([COURT, HALL]);
  });
});

describe('AvailabilityService.gridFor', () => {
  it('loads the occupancies of the facility day and maps the rows', async () => {
    const start = new Date('2026-11-12T18:00:00+02:00');
    const end = new Date('2026-11-12T19:00:00+02:00');
    const { service, db } = setup([
      {
        id: 'o1',
        resource_id: COURT.id,
        start,
        end,
        kind: 'booking',
        user_id: 'u1',
        full_name: 'Ion',
        role: 'student',
      },
    ]);
    await service.gridFor([COURT, HALL], DATE, undefined, NOW);
    expect(db.calls[0].params).toEqual([
      [COURT.id, HALL.id],
      new Date('2026-11-11T22:00:00Z'),
      new Date('2026-11-12T22:00:00Z'),
    ]);
    expect(grid.mock.calls[0][0]).toMatchObject({
      date: DATE,
      zone: TEST_CONFIG.facilityTimezone,
      now: NOW,
      rules: DEFAULT_RULES,
      occupancies: [
        {
          id: 'o1',
          resourceId: COURT.id,
          start,
          end,
          kind: 'booking',
          userId: 'u1',
          holderName: 'Ion',
          holderRole: 'student',
        },
      ],
    });
  });

  it('no resources: no occupancy query', async () => {
    const { service, db } = setup();
    await service.gridFor([], DATE, undefined, NOW);
    expect(db.calls).toHaveLength(0);
    expect(grid.mock.calls[0][0].occupancies).toEqual([]);
  });

  it('anonymous callers get zero counters and no quota lookups', async () => {
    const { service, quota } = setup();
    await service.gridFor([COURT], DATE, undefined, NOW);
    expect(quota.counters).not.toHaveBeenCalled();
    expect(quota.activeBookings).not.toHaveBeenCalled();
    expect(grid.mock.calls[0][0]).toMatchObject({ quota: { used: 0, refunded: 0 }, activeBookings: 0 });
  });

  it('a student gets the monthly counters of the shown month (BR-01) and the active bookings (BR-02)', async () => {
    const { service, quota } = setup();
    await service.gridFor([COURT], DATE, TEST_USERS.student, NOW);
    expect(quota.counters).toHaveBeenCalledWith(TEST_USERS.student.id, '2026-11-01');
    expect(quota.activeBookings).toHaveBeenCalledWith(TEST_USERS.student.id, NOW);
    expect(grid.mock.calls[0][0]).toMatchObject({ quota: { used: 2, refunded: 1 }, activeBookings: 1 });
  });

  it('own bookings of the day are loaded for students and externals, not for teachers', async () => {
    const { service, quota } = setup();
    await service.gridFor([COURT], DATE, TEST_USERS.student, NOW);
    expect(grid.mock.calls[0][0].ownBookings).toEqual([OWN]);
    await service.gridFor([COURT], DATE, TEST_USERS.teacher, NOW);
    expect(grid.mock.calls[1][0].ownBookings).toEqual([]);
    expect(quota.bookingsBetween).toHaveBeenCalledTimes(1);
  });

  it('a teacher has no monthly quota but the active-bookings limit still applies', async () => {
    const { service, quota } = setup();
    await service.gridFor([COURT], DATE, TEST_USERS.teacher, NOW);
    expect(quota.counters).not.toHaveBeenCalled();
    expect(grid.mock.calls[0][0]).toMatchObject({ quota: { used: 0, refunded: 0 }, activeBookings: 1 });
  });
});
