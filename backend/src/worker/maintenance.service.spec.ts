import { DEFAULT_RULES } from '../modules/settings/settings.service';
import { scriptedDb, updated } from '../testing/scripted-db';
import type { SqlHandler } from '../testing/scripted-db';
import { TEST_CONFIG, TEST_USERS } from '../testing/test-app';
import { MaintenanceService } from './maintenance.service';

const NOW = new Date('2026-11-12T18:30:00+02:00');
const START = new Date('2026-11-12T18:00:00+02:00');

function setup(handlers: SqlHandler[] = []) {
  const db = scriptedDb(handlers);
  const settings = { rules: jest.fn(async () => DEFAULT_RULES) };
  const audit = { record: jest.fn(async () => undefined) };
  const waitlist = { expireOffer: jest.fn(async () => undefined) };
  const service = new MaintenanceService(
    db.dataSource as never,
    settings as never,
    audit as never,
    waitlist as never,
    TEST_CONFIG,
  );
  return { service, db, audit, waitlist };
}

describe('MaintenanceService.checkNoShow, remaining branches (BR-06)', () => {
  it('false when the booking was checked in, cancelled or is not due yet', async () => {
    const { service, db } = setup([[/SET status = 'no_show'/, () => updated([])]]);
    await expect(service.checkNoShow('b1', NOW)).resolves.toBe(false);
    expect(db.calls[0].params).toEqual(['b1', DEFAULT_RULES.checkin_minutes_after, NOW]);
    expect(db.calls).toHaveLength(1);
  });

  it('an anonymized booking (deleted account) is marked without counting anything', async () => {
    const { service, db, audit } = setup([
      [/SET status = 'no_show'/, () => updated([{ user_id: null, start: START }])],
    ]);
    await expect(service.checkNoShow('b1', NOW)).resolves.toBe(true);
    expect(db.calls).toHaveLength(1);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('counts the no-shows of the booking month in the facility time zone', async () => {
    // 1 December 00:30 in Chisinau is still 30 November in UTC.
    const decemberStart = new Date('2026-11-30T22:30:00Z');
    const { service, db } = setup([
      [/SET status = 'no_show'/, () => updated([{ user_id: TEST_USERS.student.id, start: decemberStart }])],
      [/count\(\*\)/, () => [{ n: '1' }]],
    ]);
    await service.checkNoShow('b1', NOW);
    expect(db.sql(/count\(\*\)/)[0].params).toEqual([
      TEST_USERS.student.id,
      new Date('2026-11-30T22:00:00Z'),
      new Date('2026-12-31T22:00:00Z'),
    ]);
  });

  it('an administrator is never suspended, so nothing is audited', async () => {
    const { service, db, audit } = setup([
      [/SET status = 'no_show'/, () => updated([{ user_id: TEST_USERS.admin.id, start: START }])],
      [/count\(\*\)/, () => [{ n: String(DEFAULT_RULES.no_show_threshold) }]],
      [/UPDATE users/, () => updated([])],
    ]);
    await expect(service.checkNoShow('b1', NOW)).resolves.toBe(true);
    expect(db.sql(/UPDATE users/)[0].sql).toContain("role <> 'admin'");
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('MaintenanceService.scanNoShows', () => {
  it('looks for bookings older than the check-in grace period and counts only those marked', async () => {
    const { service, db } = setup([
      [/SELECT id FROM occupancy/, () => [{ id: 'b1' }, { id: 'b2' }, { id: 'b3' }]],
      [
        /SET status = 'no_show'/,
        ([id]) => (id === 'b2' ? updated([]) : updated([{ user_id: null, start: START }])),
      ],
    ]);
    await expect(service.scanNoShows(NOW)).resolves.toBe(2);
    const cutoff = new Date(NOW.getTime() - DEFAULT_RULES.checkin_minutes_after * 60_000);
    expect(db.sql(/SELECT id FROM occupancy/)[0].params).toEqual([cutoff]);
  });

  it('nothing due: no booking is touched', async () => {
    const { service, db } = setup();
    await expect(service.scanNoShows(NOW)).resolves.toBe(0);
    expect(db.sql(/no_show'/)).toHaveLength(0);
  });
});

describe('MaintenanceService.completeBookings', () => {
  it('returns how many checked-in bookings ended', async () => {
    const { service, db } = setup([[/SET status = 'completed'/, () => updated([1, 1, 1])]]);
    await expect(service.completeBookings(NOW)).resolves.toBe(3);
    expect(db.calls[0].sql).toContain('checked_in_at IS NOT NULL');
    expect(db.calls[0].params).toEqual([NOW]);
  });

  it('zero when nothing ended', async () => {
    const { service } = setup([[/SET status = 'completed'/, () => updated([])]]);
    await expect(service.completeBookings(NOW)).resolves.toBe(0);
  });
});

describe('MaintenanceService.ensurePartitions', () => {
  const months = (db: ReturnType<typeof setup>['db']) => db.calls.map((c) => c.params[0]);

  it('creates this month and the next two', async () => {
    const { service, db } = setup();
    await service.ensurePartitions(new Date('2026-11-12T10:00:00Z'));
    expect(months(db)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
    expect(db.calls[0].sql).toContain('create_monthly_partitions($1::date)');
  });

  it('uses the facility month: 22:30 UTC on 30 November is already December', async () => {
    const { service, db } = setup();
    await service.ensurePartitions(new Date('2026-11-30T22:30:00Z'));
    expect(months(db)).toEqual(['2026-12-01', '2027-01-01', '2027-02-01']);
  });
});

describe('MaintenanceService.expireOffers', () => {
  it('expires every offer that is past its deadline', async () => {
    const { service, db, waitlist } = setup([[/FROM waitlist/, () => [{ id: 'w1' }, { id: 'w2' }]]]);
    await expect(service.expireOffers(NOW)).resolves.toBe(2);
    expect(db.calls[0].params).toEqual([NOW]);
    expect(waitlist.expireOffer.mock.calls).toEqual([
      ['w1', NOW],
      ['w2', NOW],
    ]);
  });

  it('nothing to expire', async () => {
    const { service, waitlist } = setup();
    await expect(service.expireOffers(NOW)).resolves.toBe(0);
    expect(waitlist.expireOffer).not.toHaveBeenCalled();
  });
});
