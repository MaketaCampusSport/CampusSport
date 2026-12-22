import { EXAMPLE_RESOURCES } from '../../database/seeds/example-data';
import { TEST_USERS } from '../../testing/test-app';
import { DEFAULT_RULES } from '../settings/settings.service';
import { bookingHorizon, checkBookingRules, quotaView, RuleInput } from './booking-rules';

const TZ = 'Europe/Chisinau';
/** Wednesday 2026-11-11 10:00 local; the spec example slot is Thursday 18:00–19:00. */
const NOW = new Date('2026-11-11T10:00:00+02:00');
const SLOT = { start: new Date('2026-11-12T18:00:00+02:00'), end: new Date('2026-11-12T19:00:00+02:00') };
const court = { active: true, externalAccess: 'leftover' as const, externalAccessWindows: null };

function input(overrides: Partial<RuleInput> = {}): RuleInput {
  return {
    user: TEST_USERS.student,
    resource: court,
    slot: SLOT,
    now: NOW,
    rules: DEFAULT_RULES,
    zone: TZ,
    quota: { used: 1, refunded: 0 },
    activeBookings: 0,
    ...overrides,
  };
}

describe('quotaView', () => {
  it('matches the Quota example (limit 7, used 3, refunded 1 -> remaining 5)', () => {
    expect(quotaView({ used: 3, refunded: 1 }, 7)).toEqual({
      limit: 7,
      used: 3,
      refunded: 1,
      remaining: 5,
      over_quota_last_24h_only: false,
    });
  });
  it('never goes below zero', () => {
    expect(quotaView({ used: 9, refunded: 0 }, 7)).toMatchObject({
      remaining: 0,
      over_quota_last_24h_only: true,
    });
  });
});

describe('bookingHorizon (BR-03)', () => {
  it('7 days students, 14 days teachers/admins, 24 h externals', () => {
    const day = 86_400_000;
    expect(bookingHorizon('student', NOW, DEFAULT_RULES).getTime() - NOW.getTime()).toBe(7 * day);
    expect(bookingHorizon('teacher', NOW, DEFAULT_RULES).getTime() - NOW.getTime()).toBe(14 * day);
    expect(bookingHorizon('admin', NOW, DEFAULT_RULES).getTime() - NOW.getTime()).toBe(14 * day);
    expect(bookingHorizon('external', NOW, DEFAULT_RULES).getTime() - NOW.getTime()).toBe(day);
  });
});

describe('checkBookingRules (SDD 7.1)', () => {
  it('accepts the spec example booking', () => {
    expect(checkBookingRules(input())).toBeNull();
  });

  it('ACCOUNT_SUSPENDED first', () => {
    expect(
      checkBookingRules(input({ user: TEST_USERS.suspended, resource: { ...court, active: false } })),
    ).toBe('ACCOUNT_SUSPENDED');
  });

  it('RESOURCE_INACTIVE', () => {
    expect(checkBookingRules(input({ resource: { ...court, active: false } }))).toBe('RESOURCE_INACTIVE');
  });

  it('INVALID_SLOT for a slot that already started', () => {
    expect(checkBookingRules(input({ now: new Date('2026-11-12T18:00:00+02:00') }))).toBe('INVALID_SLOT');
  });

  it('WINDOW_EXCEEDED beyond 7 days for students, but fine for teachers', () => {
    const in10Days = {
      start: new Date('2026-11-21T18:00:00+02:00'),
      end: new Date('2026-11-21T19:00:00+02:00'),
    };
    expect(checkBookingRules(input({ slot: in10Days }))).toBe('WINDOW_EXCEEDED');
    expect(checkBookingRules(input({ slot: in10Days, user: TEST_USERS.teacher }))).toBeNull();
  });

  it('externals: 24 h window and resource access policy', () => {
    const soon = { start: new Date('2026-11-11T18:00:00+02:00'), end: new Date('2026-11-11T19:00:00+02:00') };
    const ext = TEST_USERS.external;
    expect(checkBookingRules(input({ user: ext, slot: SLOT }))).toBe('WINDOW_EXCEEDED');
    expect(checkBookingRules(input({ user: ext, slot: soon }))).toBeNull();
    expect(
      checkBookingRules(input({ user: ext, slot: soon, resource: { ...court, externalAccess: 'never' } })),
    ).toBe('EXTERNAL_ACCESS_DENIED');
    const hall = EXAMPLE_RESOURCES.sportsHall; // window: Saturday 09–18 only
    const windowed = {
      active: true,
      externalAccess: 'window' as const,
      externalAccessWindows: hall.external_access_windows,
    };
    expect(checkBookingRules(input({ user: ext, slot: soon, resource: windowed }))).toBe(
      'EXTERNAL_ACCESS_DENIED',
    );
    const saturdayNow = new Date('2026-11-14T08:00:00+02:00');
    const saturdaySlot = {
      start: new Date('2026-11-14T10:00:00+02:00'),
      end: new Date('2026-11-14T11:30:00+02:00'),
    };
    expect(
      checkBookingRules(input({ user: ext, now: saturdayNow, slot: saturdaySlot, resource: windowed })),
    ).toBeNull();
  });

  it('QUOTA_EXHAUSTED for students, except last-minute slots (FR-28)', () => {
    const exhausted = { used: 7, refunded: 0 };
    expect(checkBookingRules(input({ quota: exhausted }))).toBe('QUOTA_EXHAUSTED');
    const tomorrowMorningNow = new Date('2026-11-12T08:00:00+02:00');
    expect(checkBookingRules(input({ quota: exhausted, now: tomorrowMorningNow }))).toBeNull();
    expect(checkBookingRules(input({ quota: { used: 7, refunded: 1 } }))).toBeNull();
    expect(checkBookingRules(input({ quota: exhausted, user: TEST_USERS.teacher }))).toBeNull();
  });

  it('with the quota used up, a student takes last-minute slots one at a time; an external takes none', () => {
    const exhausted = { used: 7, refunded: 0 };
    const now = new Date('2026-11-12T08:00:00+02:00');
    const twoHours = { start: SLOT.start, end: new Date('2026-11-12T20:00:00+02:00') };
    expect(checkBookingRules(input({ quota: exhausted, now }))).toBeNull();
    expect(checkBookingRules(input({ quota: exhausted, now, slot: twoHours, slotCount: 2 }))).toBe(
      'QUOTA_EXHAUSTED',
    );
    expect(checkBookingRules(input({ quota: exhausted, now, user: TEST_USERS.external }))).toBe(
      'QUOTA_EXHAUSTED',
    );
    expect(
      checkBookingRules(input({ quota: { used: 6, refunded: 0 }, now, user: TEST_USERS.external })),
    ).toBeNull();
  });

  it('ACTIVE_LIMIT_REACHED (BR-02): 3 for students and externals, 5 for teachers, none for admins', () => {
    const now = new Date('2026-11-12T08:00:00+02:00');
    const at = (user: RuleInput['user'], activeBookings: number) =>
      checkBookingRules(input({ user, activeBookings, now }));
    expect(at(TEST_USERS.student, 2)).toBeNull();
    expect(at(TEST_USERS.student, 3)).toBe('ACTIVE_LIMIT_REACHED');
    expect(at(TEST_USERS.external, 2)).toBeNull();
    expect(at(TEST_USERS.external, 3)).toBe('ACTIVE_LIMIT_REACHED');
    expect(at(TEST_USERS.teacher, 4)).toBeNull();
    expect(at(TEST_USERS.teacher, 5)).toBe('ACTIVE_LIMIT_REACHED');
    expect(at(TEST_USERS.admin, 50)).toBeNull();
  });

  it('DURATION_EXCEEDED: at most 3 hours in a row for students and externals, 6 for teachers', () => {
    const now = new Date('2026-11-12T08:00:00+02:00');
    const hours = (user: RuleInput['user'], n: number) =>
      checkBookingRules(
        input({
          user,
          now,
          slotCount: n,
          slot: { start: SLOT.start, end: new Date(SLOT.start.getTime() + n * 3_600_000) },
        }),
      );
    expect(hours(TEST_USERS.student, 3)).toBeNull();
    expect(hours(TEST_USERS.student, 4)).toBe('DURATION_EXCEEDED');
    expect(hours(TEST_USERS.external, 3)).toBeNull();
    expect(hours(TEST_USERS.external, 4)).toBe('DURATION_EXCEEDED');
    expect(hours(TEST_USERS.teacher, 6)).toBeNull();
    expect(hours(TEST_USERS.teacher, 7)).toBe('DURATION_EXCEEDED');
  });

  it('a single slot is allowed even when it is longer than the hours limit', () => {
    const rules = { ...DEFAULT_RULES, max_consecutive_hours: 1 };
    const slot = { start: SLOT.start, end: new Date('2026-11-12T19:30:00+02:00') };
    expect(checkBookingRules(input({ rules, slot }))).toBeNull();
    expect(checkBookingRules(input({ rules, slot, slotCount: 2 }))).toBe('DURATION_EXCEEDED');
  });
});
