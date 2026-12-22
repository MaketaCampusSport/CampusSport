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
});
