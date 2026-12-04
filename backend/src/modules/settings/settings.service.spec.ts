import type { Setting } from '../../database/entities';
import { DEFAULT_RULES, RULE_KEYS, rulesFromRows, SettingsService } from './settings.service';

const ADMIN = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b';

function row(key: string, value: unknown, updatedAt: string, updatedBy: string | null = ADMIN) {
  return { key, value, updatedAt: new Date(updatedAt), updatedBy } as Setting;
}

describe('rulesFromRows (SDD 2.1)', () => {
  it('no rows: the schema defaults and no author', () => {
    expect(rulesFromRows([])).toEqual({ rules: DEFAULT_RULES, updatedBy: null, updatedAt: null });
  });

  it('stored values override the defaults key by key', () => {
    const { rules } = rulesFromRows([
      row('monthly_quota', 6, '2026-10-01T10:00:00Z'),
      row('monthly_quota_per_sport', { basketball: 2 }, '2026-10-01T10:00:00Z'),
    ]);
    expect(rules).toEqual({ ...DEFAULT_RULES, monthly_quota: 6, monthly_quota_per_sport: { basketball: 2 } });
  });

  it('ignores keys that are not rules', () => {
    const { rules, updatedAt } = rulesFromRows([row('legacy_key', 99, '2026-12-01T00:00:00Z')]);
    expect(rules).not.toHaveProperty('legacy_key');
    expect(updatedAt).toBeNull();
  });

  it('reports the author and time of the most recent change', () => {
    const other = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    const snapshot = rulesFromRows([
      row('monthly_quota', 5, '2026-10-01T10:00:00Z', other),
      row('cancel_free_hours', 3, '2026-11-20T08:30:00Z', ADMIN),
      row('max_active_bookings', 3, '2026-11-01T00:00:00Z', other),
    ]);
    expect(snapshot.updatedBy).toBe(ADMIN);
    expect(snapshot.updatedAt).toEqual(new Date('2026-11-20T08:30:00Z'));
  });

  it('never mutates DEFAULT_RULES, including the nested per-sport map', () => {
    const before = structuredClone(DEFAULT_RULES);
    const { rules } = rulesFromRows([row('monthly_quota', 9, '2026-10-01T10:00:00Z')]);
    rules.monthly_quota_per_sport.tennis = 1;
    expect(DEFAULT_RULES).toEqual(before);
    expect(rulesFromRows([]).rules.monthly_quota_per_sport).toEqual({});
  });

  it('RULE_KEYS lists every rule', () => {
    expect([...RULE_KEYS].sort()).toEqual(Object.keys(DEFAULT_RULES).sort());
  });
});

describe('SettingsService', () => {
  const rows = [row('monthly_quota', 5, '2026-10-01T10:00:00Z')];

  it('reads the rules from its repository', async () => {
    const repo = { find: jest.fn(async () => rows) };
    const rules = await new SettingsService(repo as never).rules();
    expect(rules.monthly_quota).toBe(5);
    expect(repo.find).toHaveBeenCalledTimes(1);
  });

  it('reads through the given transaction when there is one', async () => {
    const repo = { find: jest.fn(async () => []) };
    const txRepo = { find: jest.fn(async () => rows) };
    const em = { getRepository: jest.fn(() => txRepo) };
    const snapshot = await new SettingsService(repo as never).snapshot(em as never);
    expect(snapshot.rules.monthly_quota).toBe(5);
    expect(repo.find).not.toHaveBeenCalled();
  });
});
