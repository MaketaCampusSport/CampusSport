import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import '@/i18n';
import type { AuditEntry } from '@/api/generated';
import AuditPage from '@/features/admin/audit/AuditPage';
import { db } from '@/mocks/db';
import { resetMocks, useMockServer } from './msw';
import { renderWithProviders } from './render';
import { signInAs } from './session';

useMockServer();
beforeEach(() => resetMocks());

const entry = (id: string, over: Partial<AuditEntry>): AuditEntry => ({
  id,
  actor_id: null,
  action: 'user.delete',
  entity: 'user',
  entity_id: null,
  before: null,
  after: null,
  at: new Date().toISOString(),
  ...over,
});

describe('Jurnalul de audit (FR-45)', () => {
  it('afișează și intrările fără autor: acțiunile sistemului și conturile șterse de titulari', async () => {
    await signInAs('admin');
    db.audit.unshift(
      entry('au-system', { action: 'user.auto_suspend', after: { reason: '3 neprezentări' } }),
      entry('au-self', { after: { self_service: true } }),
    );
    renderWithProviders(<AuditPage />);

    const system = (await screen.findByText('Cont suspendat automat')).closest('tr')!;
    expect(within(system).getByText('Sistem')).toBeInTheDocument();
    const self = screen.getByText('Titularul contului').closest('tr')!;
    expect(within(self).getByText('Cont șters')).toBeInTheDocument();
  });

  it('evenimentele nu apar ca blocări, nici cele înregistrate înainte ca jurnalul să le deosebească', async () => {
    await signInAs('admin');
    const occupancy = { entity: 'occupancy', entity_id: 'x' };
    db.audit = [
      entry('new', { ...occupancy, action: 'event.create', after: { kind: 'event', reason: 'Gala' } }),
      entry('old', { ...occupancy, action: 'block.create', after: { kind: 'event', reason: 'Cupa' } }),
      entry('off', { ...occupancy, action: 'event.delete', before: { kind: 'event', reason: 'Turneu' } }),
      entry('block', { ...occupancy, action: 'block.create', after: { kind: 'emergency', reason: 'Avarie' } }),
    ];
    renderWithProviders(<AuditPage />);
    const action = async (name: string) => within((await screen.findByText(new RegExp(name))).closest('tr')!);
    expect((await action('Gala')).getByText('Eveniment creat')).toBeInTheDocument();
    expect((await action('Cupa')).getByText('Eveniment creat')).toBeInTheDocument();
    expect((await action('Turneu')).getByText('Eveniment anulat')).toBeInTheDocument();
    expect((await action('Avarie')).getByText('Blocare creată')).toBeInTheDocument();
  });
});
