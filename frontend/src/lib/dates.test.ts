import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import {
  cap,
  currentLocale,
  fmtDayTime,
  fmtLongDay,
  fmtShortDay,
  fromDateKey,
  fromLocalInput,
  fromMonthKey,
  minutesToTime,
  timeToMinutes,
  toDateKey,
  toLocalInput,
  toMonthKey,
} from './dates';

// Aceste funcții lucrează în ora locală a dispozitivului; testele construiesc datele tot în ora locală,
// deci rezultatul nu depinde de fusul mașinii care rulează testele.
const thursday = new Date(2026, 10, 12, 14, 5);

beforeEach(async () => {
  await i18n.changeLanguage('ro');
});
afterAll(async () => {
  await i18n.changeLanguage('ro');
});

describe('chei de zi și de lună', () => {
  it('toDateKey / fromDateKey dus-întors', () => {
    expect(toDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    const d = fromDateKey('2026-02-28');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 1, 28, 0]);
  });

  it('toMonthKey / fromMonthKey dus-întors', () => {
    expect(toMonthKey(thursday)).toBe('2026-11');
    const d = fromMonthKey('2026-12');
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 1]);
  });

  it('valoarea pentru <input type="datetime-local">', () => {
    expect(toLocalInput(thursday)).toBe('2026-11-12T14:05');
    expect(fromLocalInput('2026-11-12T14:05').getTime()).toBe(thursday.getTime());
  });
});

describe('ore ca minute', () => {
  it.each([
    ['00:00', 0],
    ['08:00', 480],
    ['22:30', 1350],
    ['7:5', 425],
  ])('timeToMinutes(%s) = %d', (hhmm, minutes) => {
    expect(timeToMinutes(hhmm)).toBe(minutes);
  });

  it('minutesToTime completează cu zerouri, dus-întors', () => {
    expect(minutesToTime(425)).toBe('07:05');
    expect(minutesToTime(0)).toBe('00:00');
    for (const m of [0, 59, 60, 485, 1439]) expect(timeToMinutes(minutesToTime(m))).toBe(m);
  });
});

describe('formatare localizată', () => {
  it('cap pune majusculă la început și lasă textul gol neschimbat', () => {
    expect(cap('joi')).toBe('Joi');
    expect(cap('')).toBe('');
  });

  it('în română', () => {
    expect(currentLocale().code).toBe('ro');
    expect(fmtLongDay(thursday)).toBe('Joi, 12 noiembrie 2026');
    expect(fmtShortDay(thursday)).toBe('Joi 12 noi'); // date-fns ro: „noi.”, fără punct
    expect(fmtDayTime(thursday)).toBe('Joi 12 noi · 14:05');
  });

  it('în engleză', async () => {
    await i18n.changeLanguage('en');
    expect(currentLocale().code).toBe('en-US');
    expect(fmtLongDay(thursday)).toBe('Thursday, 12 November 2026');
    expect(fmtShortDay(thursday)).toBe('Thu 12 Nov');
  });
});
