import { scriptedDb, updated } from '../../testing/scripted-db';
import type { SqlHandler } from '../../testing/scripted-db';
import { QuotaService } from './quota.service';

const USER = '1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9';
const MONTH = '2026-11-01';

function setup(handlers: SqlHandler[] = []) {
  const db = scriptedDb(handlers);
  return { db, quota: new QuotaService(db.dataSource as never) };
}

describe('QuotaService (BR-01, BR-02, FR-27)', () => {
  it('counters default to zero when the month has no row yet', async () => {
    const { quota, db } = setup();
    await expect(quota.counters(USER, MONTH)).resolves.toEqual({ used: 0, refunded: 0 });
    expect(db.calls[0].params).toEqual([USER, MONTH]);
    expect(db.calls[0].sql).not.toContain('FOR UPDATE');
  });

  it('counters return the stored row', async () => {
    const { quota } = setup([[/FROM monthly_quota/, () => [{ used: 3, refunded: 1 }]]]);
    await expect(quota.counters(USER, MONTH)).resolves.toEqual({ used: 3, refunded: 1 });
  });

  it('locks the row inside a booking transaction, on the given entity manager', async () => {
    const { quota, db } = setup();
    const em = { query: jest.fn(async () => []) };
    await quota.counters(USER, MONTH, em as never, true);
    expect(db.calls).toHaveLength(0);
    expect((em.query.mock.calls[0] as unknown as [string])[0]).toMatch(/FOR UPDATE$/);
  });

  it('activeBookings parses the count PostgreSQL returns as text', async () => {
    const now = new Date('2026-11-12T16:00:00+02:00');
    const { quota, db } = setup([[/count\(\*\)/, () => [{ n: '2' }]]]);
    await expect(quota.activeBookings(USER, now)).resolves.toBe(2);
    expect(db.calls[0].params).toEqual([USER, now]);
  });

  it('activeBookings is 0 when no row comes back', async () => {
    const { quota } = setup();
    await expect(quota.activeBookings(USER, new Date())).resolves.toBe(0);
  });

  it('consume upserts one used entry', async () => {
    const { quota, db } = setup();
    await quota.consume(USER, MONTH, db.em as never);
    expect(db.calls[0].sql).toMatch(
      /INSERT INTO monthly_quota[\s\S]*ON CONFLICT \(user_id, month\) DO UPDATE SET used = monthly_quota.used \+ 1/,
    );
    expect(db.calls[0].params).toEqual([USER, MONTH]);
  });

  it('refund is true when a row was updated (TypeORM [rows, count] shape)', async () => {
    const { quota, db } = setup([[/UPDATE monthly_quota/, () => updated([{ '?column?': 1 }])]]);
    await expect(quota.refund(USER, MONTH, db.em as never)).resolves.toBe(true);
    expect(db.calls[0].params).toEqual([USER, MONTH]);
  });

  it('refund is false when nothing is left to give back (refunded < used)', async () => {
    const { quota, db } = setup([[/UPDATE monthly_quota/, () => updated([])]]);
    await expect(quota.refund(USER, MONTH, db.em as never)).resolves.toBe(false);
    expect(db.calls[0].sql).toContain('refunded < used');
  });
});
