import { QueryFailedError } from 'typeorm';
import type { User } from '../../database/entities';
import { userEntity } from '../../testing/fixtures';
import { scriptedDb, updated } from '../../testing/scripted-db';
import type { SqlHandler } from '../../testing/scripted-db';
import { TEST_CONFIG, TEST_USERS } from '../../testing/test-app';
import { normalizeEmail, UsersService } from './users.service';

// scrypt is slow and not what these tests are about.
jest.mock('./password', () => ({ hashPassword: jest.fn(async (p: string) => `hashed:${p}`) }));

const NEW_ID = '7c1d2e3f-4a5b-4c6d-8e7f-901234567890';

/** In-memory `Repository<User>` with the methods UsersService uses. */
function usersRepo(initial: User[]) {
  const rows = new Map(initial.map((u) => [u.id, { ...u }]));
  const find = (where: Partial<User>): User | null => {
    const found = [...rows.values()].find((u) =>
      Object.entries(where).every(([k, v]) => u[k as keyof User] === v),
    );
    return found ? { ...found } : null;
  };
  const repo = {
    rows,
    findOneBy: jest.fn(async (where: Partial<User>) => find(where)),
    existsBy: jest.fn(async (where: Partial<User>) => Boolean(find(where))),
    create: jest.fn((input: Partial<User>) => ({ ...input })),
    save: jest.fn(async (input: Partial<User>) => {
      const user = { ...userEntity('student'), ...input, id: NEW_ID } as User;
      rows.set(user.id, user);
      return user;
    }),
    update: jest.fn(async ({ id }: { id: string }, changes: Partial<User>) => {
      const user = rows.get(id);
      if (user) rows.set(id, { ...user, ...changes });
      return { affected: user ? 1 : 0 };
    }),
    findAndCount: jest.fn(async () => [[...rows.values()], rows.size]),
  };
  return repo;
}

function setup(options: { users?: User[]; handlers?: SqlHandler[] } = {}) {
  const repo = usersRepo(
    options.users ?? [userEntity('student'), userEntity('admin'), userEntity('external')],
  );
  const db = scriptedDb(options.handlers ?? [], { User: repo });
  const audit = { record: jest.fn(async () => undefined) };
  const service = new UsersService(repo as never, db.dataSource as never, audit as never, TEST_CONFIG);
  return { service, repo, db, audit };
}

const admin = TEST_USERS.admin;
const studentId = TEST_USERS.student.id;

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Ion.Popescu@Student.Example.EDU ')).toBe('ion.popescu@student.example.edu');
  });
});

describe('UsersService.createWithPassword (FR-01)', () => {
  const input = {
    fullName: '  Ana Rusu ',
    email: ' Ana.Rusu@Example.edu',
    passwordHash: 'hashed:parola123',
    phone: null,
    role: 'student' as const,
  };

  it('normalizes name and email and marks the email as verified', async () => {
    const { service, repo } = setup();
    const user = await service.createWithPassword(input);
    expect(user.id).toBe(NEW_ID);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        fullName: 'Ana Rusu',
        email: 'ana.rusu@example.edu',
        role: 'student',
        ssoSubject: null,
        passwordHash: 'hashed:parola123',
        emailVerifiedAt: expect.any(Date),
      }),
    );
  });

  it('an external needs a phone number, which is stored', async () => {
    const { service, repo } = setup();
    const external = { ...input, email: 'ana@gmail.com', role: 'external' as const };
    await expect(service.createWithPassword(external)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(repo.save).not.toHaveBeenCalled();
    await service.createWithPassword({ ...external, phone: '+40740000001' });
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'external', phone: '+40740000001' }),
    );
  });

  it('rejects an email that is already used, in any letter case', async () => {
    const { service, repo } = setup();
    await expect(
      service.createWithPassword({ ...input, email: TEST_USERS.student.email.toUpperCase() }),
    ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_USED' });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('maps a unique violation from a concurrent registration to EMAIL_ALREADY_USED', async () => {
    const { service, repo } = setup();
    repo.save.mockRejectedValueOnce(
      new QueryFailedError('INSERT', [], Object.assign(new Error('dup'), { code: '23505' })),
    );
    await expect(service.createWithPassword(input)).rejects.toMatchObject({ code: 'EMAIL_ALREADY_USED' });
  });

  it('rethrows other database errors unchanged', async () => {
    const { service, repo } = setup();
    const boom = new Error('connection lost');
    repo.save.mockRejectedValueOnce(boom);
    await expect(service.createWithPassword(input)).rejects.toBe(boom);
  });
});

describe('UsersService.list', () => {
  it('searches name or email with LIKE wildcards escaped', async () => {
    const { service, repo } = setup();
    await service.list({ q: ' 50%_a\\b ', role: 'student', page: 1, page_size: 20 } as never);
    const where = (repo.findAndCount.mock.calls[0] as unknown as [{ where: unknown[] }])[0].where;
    expect(where).toHaveLength(2);
    const [byName, byEmail] = where as {
      role: string;
      fullName?: { value: string };
      email?: { value: string };
    }[];
    expect(byName.role).toBe('student');
    expect(byName.fullName!.value).toBe('%50\\%\\_a\\\\b%');
    expect(byEmail.email!.value).toBe('%50\\%\\_a\\\\b%');
  });

  it('filters without OR when there is no search term', async () => {
    const { service, repo } = setup();
    const page = await service.list({ status: 'active', q: '   ', page: 1, page_size: 20 } as never);
    const options = (repo.findAndCount.mock.calls[0] as unknown as [{ where: unknown; skip: number }])[0];
    expect(options.where).toEqual({ status: 'active' });
    expect(page.total).toBe(3);
    expect(page.items[0]).toHaveProperty('full_name');
  });
});

describe('UsersService.suspend / reactivate (FR-06)', () => {
  it('refuses an end date that is not in the future', async () => {
    const { service, repo } = setup();
    await expect(
      service.suspend(admin, studentId, new Date(Date.now() - 1000), 'no-show'),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      body: { details: { fields: { until: expect.any(Array) } } },
    });
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('answers NOT_FOUND for an unknown user', async () => {
    const { service } = setup();
    await expect(
      service.suspend(admin, NEW_ID, new Date(Date.now() + 86_400_000), 'x'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('suspends and audits the previous and new state in the same transaction', async () => {
    const { service, audit, db } = setup();
    const until = new Date(Date.now() + 7 * 86_400_000);
    const result = await service.suspend(admin, studentId, until, 'repeated no-shows');
    expect(result.status).toBe('suspended');
    expect(audit.record).toHaveBeenCalledWith(
      {
        actorId: admin.id,
        action: 'user.suspend',
        entity: 'user',
        entityId: studentId,
        before: { status: 'active', suspended_until: null },
        after: { status: 'suspended', suspended_until: until.toISOString(), reason: 'repeated no-shows' },
      },
      db.em,
    );
  });

  it('reactivates a suspended user and clears the end date', async () => {
    const until = new Date('2099-01-01T00:00:00Z');
    const { service, audit } = setup({
      users: [userEntity('student', { status: 'suspended', suspendedUntil: until })],
    });
    const result = await service.reactivate(admin, studentId);
    expect(result).toMatchObject({ status: 'active', suspended_until: null });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.reactivate',
        before: { status: 'suspended', suspended_until: until },
        after: { status: 'active', suspended_until: null },
      }),
      expect.anything(),
    );
  });

  it('reactivate answers NOT_FOUND for an unknown user', async () => {
    const { service } = setup();
    await expect(service.reactivate(admin, NEW_ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('UsersService account deletion (NFR-11)', () => {
  const START = new Date('2026-12-10T18:00:00+02:00');
  const END = new Date('2026-12-10T19:00:00+02:00');
  const cancelledRow = { id: 'b1', resource_id: 'r1', start: START, end: END };

  function deletionDb(acted: unknown[] = []) {
    return setup({
      handlers: [
        [/SELECT 1 FROM audit_log/, () => acted],
        [/SET status = 'cancelled'/, () => updated([cancelledRow])],
        [/UPDATE occupancy|DELETE FROM users/, () => updated([])],
      ],
    });
  }

  it('an administrator cannot delete their own account through DELETE /me', async () => {
    const { service, db } = deletionDb();
    await expect(service.deleteSelf(admin)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(db.calls).toHaveLength(0);
  });

  it('cancels future bookings, anonymizes the history, deletes the user, then audits', async () => {
    const { service, db, audit } = deletionDb();
    const cancelled = await service.deleteSelf(TEST_USERS.student);

    const statements = db.calls.map((c) => c.sql.replace(/\s+/g, ' ').trim());
    expect(statements).toEqual([
      expect.stringContaining("UPDATE occupancy SET status = 'cancelled'"),
      expect.stringContaining('UPDATE occupancy SET user_id = NULL'),
      expect.stringContaining('UPDATE occupancy SET created_by = NULL'),
      expect.stringContaining('DELETE FROM users'),
    ]);
    for (const call of db.calls) expect(call.params[0]).toBe(studentId);
    expect(db.calls[0].params).toEqual([studentId, 'user']);
    // The cancelled bookings no longer point at the deleted user.
    expect(cancelled).toEqual([{ id: 'b1', userId: null, resourceId: 'r1', start: START, end: END }]);
    expect(audit.record).toHaveBeenCalledWith(
      {
        actorId: null,
        after: { self_service: true },
        action: 'user.delete',
        entity: 'user',
        entityId: studentId,
      },
      db.em,
    );
  });

  it('an administrator cannot delete themselves from the users page either', async () => {
    const { service } = deletionDb();
    await expect(service.deleteByAdmin(admin, admin.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('deleteByAdmin answers NOT_FOUND for an unknown user', async () => {
    const { service } = deletionDb();
    await expect(service.deleteByAdmin(admin, NEW_ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses to delete an account referenced by the audit log', async () => {
    const { service, db } = deletionDb([{ '?column?': 1 }]);
    await expect(service.deleteByAdmin(admin, studentId)).rejects.toMatchObject({ code: 'USER_HAS_HISTORY' });
    expect(db.sql(/DELETE FROM users/)).toHaveLength(0);
  });

  it('deletes another account with cancel source admin and the old identity in the audit', async () => {
    const { service, db, audit } = deletionDb();
    await service.deleteByAdmin(admin, studentId);
    expect(db.sql(/SET status = 'cancelled'/)[0].params).toEqual([studentId, 'admin']);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: admin.id,
        action: 'user.delete',
        before: { full_name: 'Ion Popescu', email: TEST_USERS.student.email, role: 'student' },
        after: { self_service: false },
      }),
      db.em,
    );
  });
});

describe('UsersService.createByAdmin (FR-05)', () => {
  const input = {
    full_name: 'Elena Ceban',
    email: ' Elena.Ceban@Mail.md ',
    phone: '+37369000000',
    role: 'external' as const,
    password: 'parola123',
  };

  it('requires a phone for the external role', async () => {
    const { service, repo } = setup();
    await expect(service.createByAdmin(admin, { ...input, phone: undefined })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      body: { details: { fields: { phone: expect.any(Array) } } },
    });
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('a member account does not need a phone', async () => {
    const { service } = setup();
    const user = await service.createByAdmin(admin, { ...input, role: 'teacher', phone: undefined });
    expect(user.id).toBe(NEW_ID);
  });

  it('rejects a used email', async () => {
    const { service } = setup();
    await expect(
      service.createByAdmin(admin, { ...input, email: TEST_USERS.student.email }),
    ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_USED' });
  });

  it('maps a concurrent duplicate (23505) to EMAIL_ALREADY_USED', async () => {
    const { service, repo } = setup();
    repo.save.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(service.createByAdmin(admin, input)).rejects.toMatchObject({ code: 'EMAIL_ALREADY_USED' });
  });

  it('creates the account with a hashed password and audits it without the password', async () => {
    const { service, repo, audit } = setup();
    await service.createByAdmin(admin, input);
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'elena.ceban@mail.md', passwordHash: 'hashed:parola123' }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      {
        actorId: admin.id,
        action: 'user.create',
        entity: 'user',
        entityId: NEW_ID,
        after: {
          full_name: 'Elena Ceban',
          email: 'elena.ceban@mail.md',
          phone: '+37369000000',
          role: 'external',
        },
      },
      expect.anything(),
    );
  });
});

describe('UsersService.updateByAdmin (FR-05)', () => {
  it('answers NOT_FOUND for an unknown user', async () => {
    const { service } = setup();
    await expect(service.updateByAdmin(admin, NEW_ID, { full_name: 'X' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('an administrator cannot drop their own admin role', async () => {
    const { service, repo } = setup();
    await expect(service.updateByAdmin(admin, admin.id, { role: 'teacher' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('an administrator can edit their own name and keep the admin role', async () => {
    const { service } = setup();
    const { user, signOut } = await service.updateByAdmin(admin, admin.id, {
      full_name: 'Andrei R.',
      role: 'admin',
    });
    expect(user.full_name).toBe('Andrei R.');
    expect(signOut).toBe(false);
  });

  it('nothing changed: no update and no audit entry', async () => {
    const { service, repo, audit } = setup();
    const student = userEntity('student');
    const { signOut } = await service.updateByAdmin(admin, studentId, {
      full_name: student.fullName,
      email: student.email.toUpperCase(),
      role: 'student',
    });
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
    expect(signOut).toBe(false);
  });

  it('rejects an email that belongs to someone else', async () => {
    const { service } = setup();
    await expect(
      service.updateByAdmin(admin, studentId, { email: TEST_USERS.admin.email }),
    ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_USED' });
  });

  it('requires a phone when the role becomes external', async () => {
    const { service } = setup({ users: [userEntity('student', { phone: null })] });
    await expect(service.updateByAdmin(admin, studentId, { role: 'external' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('refuses to clear the phone of an external user', async () => {
    const { service } = setup();
    await expect(
      service.updateByAdmin(admin, TEST_USERS.external.id, { phone: null } as never),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('a name change audits only the changed field and keeps the sessions', async () => {
    const { service, audit } = setup();
    const { signOut } = await service.updateByAdmin(admin, studentId, { full_name: 'Ion P.' });
    expect(signOut).toBe(false);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ before: { full_name: 'Ion Popescu' }, after: { full_name: 'Ion P.' } }),
      expect.anything(),
    );
  });

  it.each([
    ['role', { role: 'teacher' as const }],
    ['email', { email: 'ion.nou@student.example.edu' }],
    ['password', { password: 'parolanoua1' }],
  ])('a %s change signs the user out', async (_field, input) => {
    const { service } = setup();
    const { signOut } = await service.updateByAdmin(admin, studentId, input);
    expect(signOut).toBe(true);
  });

  it('a password change is audited as a flag, never as the hash', async () => {
    const { service, repo, audit } = setup();
    await service.updateByAdmin(admin, studentId, { password: 'parolanoua1' });
    expect(repo.update).toHaveBeenCalledWith({ id: studentId }, { passwordHash: 'hashed:parolanoua1' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ before: {}, after: { password_changed: true } }),
      expect.anything(),
    );
  });

  it('maps a concurrent duplicate email (23505) on update', async () => {
    const { service, repo } = setup();
    repo.update.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(
      service.updateByAdmin(admin, studentId, { email: 'ion.nou@student.example.edu' }),
    ).rejects.toMatchObject({ code: 'EMAIL_ALREADY_USED' });
  });
});
