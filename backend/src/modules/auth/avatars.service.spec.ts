import { scriptedDb } from '../../testing/scripted-db';
import { userEntity } from '../../testing/fixtures';
import { TEST_USERS } from '../../testing/test-app';
import { AVATAR_MAX_BYTES, AvatarsService } from './avatars.service';
import type { User } from '../../database/entities';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const studentId = TEST_USERS.student.id;

function setup(user: User | null = userEntity('student')) {
  const repo = {
    existsBy: jest.fn(async () => Boolean(user)),
    findOneBy: jest.fn(async () => user),
    update: jest.fn(async () => ({ affected: 1 })),
  };
  const db = scriptedDb([], { User: repo });
  const users = { toResponse: jest.fn((u: User) => ({ id: u.id })) };
  const audit = { record: jest.fn(async () => undefined) };
  const service = new AvatarsService(db.dataSource as never, users as never, audit as never);
  return { service, db, repo, audit };
}

describe('AvatarsService.set', () => {
  it('stores the bytes with the detected type and bumps the version used in avatar_url', async () => {
    const { service, db, repo, audit } = setup();
    await expect(service.set(studentId, { buffer: PNG, size: PNG.length })).resolves.toEqual({
      id: studentId,
    });
    const [userId, type, data, at] = db.calls[0].params;
    expect([userId, type, data]).toEqual([studentId, 'image/png', PNG]);
    expect(db.calls[0].sql).toContain('ON CONFLICT (user_id) DO UPDATE');
    expect(repo.update).toHaveBeenCalledWith({ id: studentId }, { avatarUpdatedAt: at });
    expect(audit.record).not.toHaveBeenCalled(); // self-service is not audited
  });

  it('an administrator changing someone’s photo is audited, without the bytes', async () => {
    const { service, audit } = setup();
    await service.set(studentId, { buffer: PNG, size: PNG.length }, TEST_USERS.admin);
    expect(audit.record).toHaveBeenCalledWith(
      {
        actorId: TEST_USERS.admin.id,
        action: 'user.avatar.set',
        entity: 'user',
        entityId: studentId,
        after: { content_type: 'image/png', bytes: PNG.length },
      },
      expect.anything(),
    );
  });

  it('IMAGE_INVALID above 2 MB, even when the bytes are a real image', async () => {
    const { service, db } = setup();
    await expect(service.set(studentId, { buffer: PNG, size: AVATAR_MAX_BYTES + 1 })).rejects.toMatchObject({
      code: 'IMAGE_INVALID',
    });
    expect(db.calls).toHaveLength(0);
  });

  it('exactly 2 MB is accepted', async () => {
    const { service } = setup();
    await expect(service.set(studentId, { buffer: PNG, size: AVATAR_MAX_BYTES })).resolves.toBeDefined();
  });

  it('NOT_FOUND for an unknown user, before anything is written', async () => {
    const { service, db } = setup(null);
    await expect(service.set(studentId, { buffer: PNG, size: PNG.length })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(db.calls).toHaveLength(0);
  });
});

describe('AvatarsService.remove / get', () => {
  it('deletes the photo and clears the version', async () => {
    const { service, db, repo } = setup(userEntity('student', { avatarUpdatedAt: new Date() }));
    await service.remove(studentId);
    expect(db.calls[0]).toEqual({ sql: 'DELETE FROM user_avatars WHERE user_id = $1', params: [studentId] });
    expect(repo.update).toHaveBeenCalledWith({ id: studentId }, { avatarUpdatedAt: null });
  });

  it('an administrator removing an existing photo is audited', async () => {
    const { service, audit } = setup(userEntity('student', { avatarUpdatedAt: new Date() }));
    await service.remove(studentId, TEST_USERS.admin);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'user.avatar.delete', entityId: studentId }),
      expect.anything(),
    );
  });

  it('removing a photo that did not exist is not audited', async () => {
    const { service, audit } = setup();
    await service.remove(studentId, TEST_USERS.admin);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('remove is NOT_FOUND for an unknown user', async () => {
    const { service } = setup(null);
    await expect(service.remove(studentId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('get returns the stored photo, or NOT_FOUND', async () => {
    const at = new Date('2026-11-01T10:00:00Z');
    const withPhoto = scriptedDb([
      [/FROM user_avatars/, () => [{ content_type: 'image/png', data: PNG, updated_at: at }]],
    ]);
    const service = new AvatarsService(withPhoto.dataSource as never, {} as never, {} as never);
    await expect(service.get(studentId)).resolves.toEqual({
      contentType: 'image/png',
      data: PNG,
      updatedAt: at,
    });
    await expect(setup().service.get(studentId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
