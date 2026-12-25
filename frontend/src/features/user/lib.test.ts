import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bookingCode,
  dayKey,
  fmtDayLong,
  fmtDayTitle,
  opensAt,
  fmtDayNumber,
  fmtMonth,
  fmtTimeRange,
  fmtWeekdayShort,
  isUpcoming,
  langOf,
  nextDays,
  sportGradient,
  sportImage,
  sportName,
} from './lib';

afterEach(() => vi.useRealTimers());

/** Doar ceasul (Date), fără timere: nimic altceva din test nu depinde de ele. */
const at = (iso: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
};

describe('nextDays (zilele căutării, în fusul bazei)', () => {
  it('pornește de azi în Chișinău, chiar dacă în UTC e încă ieri', () => {
    at('2026-11-11T22:30:00Z'); // 00:30 pe 12 noiembrie la Chișinău
    expect(nextDays(3).map((d) => d.key)).toEqual(['2026-11-12', '2026-11-13', '2026-11-14']);
  });

  it('trece corect peste schimbarea orei (25 octombrie 2026) și peste lună', () => {
    at('2026-10-24T21:30:00Z'); // 00:30 pe 25 octombrie
    const days = nextDays(8);
    expect(days.map((d) => d.key)).toEqual([
      '2026-10-25',
      '2026-10-26',
      '2026-10-27',
      '2026-10-28',
      '2026-10-29',
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
    ]);
    // Ora de referință cade în ziua cheii, în fusul bazei.
    for (const d of days) expect(dayKey(d.noon)).toBe(d.key);
  });

  it('zero zile: listă goală', () => {
    expect(nextDays(0)).toEqual([]);
  });
});

describe('formatarea în fusul bazei', () => {
  const thursday = '2026-11-12T16:00:00Z'; // 18:00 la Chișinău

  it('ziua săptămânii, scurtă, fără punct și cu majuscule', () => {
    expect(fmtWeekdayShort(thursday, 'ro')).toBe('JOI');
    expect(fmtWeekdayShort(thursday, 'en')).toBe('THU');
  });

  it('luna și ziua lungă în limba aleasă', () => {
    expect(fmtMonth(thursday, 'ro')).toBe('noiembrie');
    expect(fmtMonth(thursday, 'en')).toBe('November');
    expect(fmtDayLong(thursday, 'ro')).toMatch(/^joi, 12 nov/);
    expect(fmtDayLong(thursday, 'en')).toMatch(/^Thursday,? 12 Nov/);
    // La început de rând: doar prima literă mare, luna rămâne cu literă mică.
    expect(fmtDayTitle(thursday, 'ro')).toMatch(/^Joi, 12 nov/);
  });

  it('numărul zilei e al Chișinăului, nu al UTC', () => {
    expect(fmtDayNumber('2026-11-11T22:30:00Z')).toBe('12');
  });

  it('intervalul orar', () => {
    expect(fmtTimeRange('2026-11-12T16:00:00Z', '2026-11-12T17:30:00Z')).toBe('18:00 – 19:30');
  });

  it.each([
    [undefined, 'ro'],
    ['ro', 'ro'],
    ['en', 'en'],
    ['en-GB', 'en'],
    ['de', 'ro'],
  ])('langOf(%s) = %s', (input, expected) => {
    expect(langOf(input)).toBe(expected);
  });
});

describe('sporturi', () => {
  it('numele în limba aleasă, cu română ca rezervă', () => {
    expect(sportName({ name_ro: 'Baschet', name_en: 'Basketball' }, 'en')).toBe('Basketball');
    expect(sportName({ name_ro: 'Baschet', name_en: '' }, 'en')).toBe('Baschet');
    expect(sportName({ name_ro: 'Baschet', name_en: 'Basketball' }, 'ro')).toBe('Baschet');
    expect(sportName(undefined, 'ro')).toBe('');
  });

  it('imaginea și gradientul după icon, cu valori implicite', () => {
    expect(sportImage('soccer')).toBe(sportImage('football'));
    expect(sportImage('curling')).toBeUndefined();
    expect(sportImage(undefined)).toBeUndefined();
    expect(sportGradient('tennis')).toBe('from-blue-700 to-slate-900');
    expect(sportGradient('curling')).toBe('from-slate-700 to-slate-950');
    expect(sportGradient(undefined)).toBe('from-slate-700 to-slate-950');
  });
});

describe('rezervări', () => {
  it('opensAt: fereastra se numără în ore, deci ultima zi se deschide pe parcurs', () => {
    const terms = { booking_window_hours: 168, cancel_free_hours: 2, checkin_minutes_before: 10, checkin_minutes_after: 15, waitlist_offer_minutes: 10 };
    const now = Date.parse('2026-12-25T19:08:00+02:00');
    expect(opensAt('2027-01-01T21:00:00+02:00', terms, now)).toBe('2026-12-25T19:00:00.000Z');
    expect(opensAt('2027-01-01T19:00:00+02:00', terms, now)).toBeNull();
  });

  it('codul scurt: primele 8 caractere, cu majuscule', () => {
    expect(bookingCode({ id: '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c' })).toBe('#3F2A1B0C');
  });

  it('o rezervare activă e viitoare până la ora de sfârșit', () => {
    at('2026-11-12T16:30:00Z');
    expect(isUpcoming({ status: 'active', end: '2026-11-12T17:00:00Z' })).toBe(true);
    expect(isUpcoming({ status: 'active', end: '2026-11-12T16:30:00Z' })).toBe(false);
    expect(isUpcoming({ status: 'cancelled', end: '2026-11-13T17:00:00Z' })).toBe(false);
  });
});
