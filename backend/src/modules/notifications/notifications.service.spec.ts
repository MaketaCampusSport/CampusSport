import webpush from 'web-push';
import { scriptedDb, updated } from '../../testing/scripted-db';
import type { SqlHandler } from '../../testing/scripted-db';
import { TEST_CONFIG, TEST_USERS } from '../../testing/test-app';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

const student = TEST_USERS.student;
const PREFS = { push: true, email: false, sms: true, language: 'en' as const };

function setup(handlers: SqlHandler[] = []) {
  const db = scriptedDb(handlers);
  return { db, service: new NotificationsService(db.dataSource as never, TEST_CONFIG) };
}

describe('NotificationsService (FR-34, FR-37)', () => {
  it('registerPush stores the keys as JSON and answers in the facility time zone', async () => {
    const created = new Date('2026-11-12T10:00:00Z');
    const keys = { p256dh: 'BPk', auth: 'aut' };
    const { service, db } = setup([
      [
        /INSERT INTO push_subscriptions/,
        () => [{ id: 'p1', endpoint: 'https://push/1', keys, created_at: created }],
      ],
    ]);
    const result = await service.registerPush(student, { endpoint: 'https://push/1', keys });
    expect(db.calls[0].sql).toContain('ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id');
    expect(db.calls[0].params).toEqual([student.id, 'https://push/1', JSON.stringify(keys)]);
    expect(result).toEqual({
      id: 'p1',
      endpoint: 'https://push/1',
      keys,
      created_at: '2026-11-12T12:00:00+02:00',
    });
  });

  it('pushKey is null with missing or wrong VAPID settings, which never stop the server', () => {
    const { publicKey, privateKey } = webpush.generateVAPIDKeys();
    const subject = 'mailto:admin@usv.ro';
    const key = (vapid: { publicKey: string; privateKey: string; subject: string }) => {
      const config = { ...TEST_CONFIG, vapid };
      expect(new PushService(config).enabled).toBe(
        new NotificationsService({} as never, config).pushKey().public_key !== null,
      );
      return new NotificationsService({} as never, config).pushKey().public_key;
    };
    expect(key({ publicKey, privateKey, subject })).toBe(publicKey);
    expect(key({ publicKey, privateKey: '', subject })).toBeNull();
    expect(key({ publicKey: privateKey, privateKey: publicKey, subject })).toBeNull();
    expect(key({ publicKey, privateKey, subject: 'admin@usv.ro' })).toBeNull();
  });

  it('deletePush removes only the caller’s own device', async () => {
    const { service, db } = setup([[/DELETE FROM push_subscriptions/, () => updated([1])]]);
    await expect(service.deletePush(student, 'p1')).resolves.toBeUndefined();
    expect(db.calls[0].params).toEqual(['p1', student.id]);
  });

  it('deletePush is NOT_FOUND for another user’s or an unknown device', async () => {
    const { service } = setup([[/DELETE FROM push_subscriptions/, () => updated([])]]);
    await expect(service.deletePush(student, 'p1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('getPreferences returns the stored value', async () => {
    const { service } = setup([
      [/SELECT notification_preferences/, () => [{ notification_preferences: PREFS }]],
    ]);
    await expect(service.getPreferences(student)).resolves.toEqual(PREFS);
  });

  it('getPreferences is NOT_FOUND for a deleted account', async () => {
    const { service } = setup();
    await expect(service.getPreferences(student)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('updatePreferences defaults the language to Romanian', async () => {
    const { service, db } = setup([
      [
        /UPDATE users SET notification_preferences/,
        ([, json]) => updated([{ notification_preferences: JSON.parse(json as string) }]),
      ],
    ]);
    const result = await service.updatePreferences(student, { push: false, email: true, sms: false });
    expect(result).toEqual({ push: false, email: true, sms: false, language: 'ro' });
    expect(db.calls[0].params[0]).toBe(student.id);
  });

  it('updatePreferences is NOT_FOUND when no row was updated', async () => {
    const { service } = setup([[/UPDATE users/, () => updated([])]]);
    await expect(service.updatePreferences(student, PREFS)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
