import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { formatDelta, formatNumber, formatPercent, initials } from './format';

beforeEach(async () => {
  await i18n.changeLanguage('ro');
});
afterAll(async () => {
  await i18n.changeLanguage('ro');
});

describe('formatNumber / formatPercent', () => {
  it('folosește separatorii limbii curente', async () => {
    expect(formatNumber(12345.6)).toBe('12.345,6');
    await i18n.changeLanguage('en');
    expect(formatNumber(12345.6)).toBe('12,345.6');
  });

  it('procente fără zecimale inutile', () => {
    expect(formatPercent(68)).toBe('68%');
    expect(formatPercent(4.1, 1)).toBe('4,1%');
    expect(formatPercent(4, 1)).toBe('4%');
    expect(formatPercent(4.16)).toBe('4%');
  });
});

describe('formatDelta', () => {
  it('semnul plus, minusul tipografic (U+2212) și zero fără semn', () => {
    expect(formatDelta(6)).toBe('+6%');
    expect(formatDelta(-1.2, 1)).toBe('−1,2%');
    expect(formatDelta(0)).toBe('0%');
  });

  it('o valoare care se rotunjește la zero păstrează semnul valorii', () => {
    expect(formatDelta(-0.2)).toBe('−0%');
  });
});

describe('initials', () => {
  it.each([
    ['Ion Popescu', 'IP'],
    ['  maria   ionescu ', 'MI'],
    ['Ana Maria Rusu', 'AM'],
    ['Cher', 'C'],
    ['', ''],
    ['ștefan țurcanu', 'ȘȚ'],
  ])('%j → %j', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});
