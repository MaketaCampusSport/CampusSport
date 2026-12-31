import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage, translations } from '@/i18n';
import PrivacyPage, { PRIVACY_CONTACT } from '@/features/auth/PrivacyPage';

const open = () =>
  render(
    <MemoryRouter initialEntries={['/privacy']}>
      <PrivacyPage />
    </MemoryRouter>,
  );

afterEach(() => setLanguage('ro'));

describe('Politica de confidențialitate (GDPR)', () => {
  it('arată toate secțiunile și adresa de contact, fără cont', async () => {
    const { container } = open();
    const sections = Object.values(translations.ro.privacy.sections);
    for (const { title, items } of sections) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
      for (const item of items) expect(screen.getByText(item)).toBeInTheDocument();
    }
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(sections.length);
    expect(screen.getByRole('link', { name: PRIVACY_CONTACT })).toHaveAttribute('href', `mailto:${PRIVACY_CONTACT}`);
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it('se citește și în engleză, cu aceleași puncte', async () => {
    open();
    await userEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(await screen.findByRole('heading', { name: 'Privacy policy' })).toBeInTheDocument();
    for (const [id, { items }] of Object.entries(translations.ro.privacy.sections)) {
      expect(translations.en.privacy.sections[id as 'data'].items).toHaveLength(items.length);
    }
  });
});
