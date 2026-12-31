import { EXAMPLE_BOOKING, EXAMPLE_RESOURCES, EXAMPLE_USERS } from '../../database/seeds/example-data';
import type { NotifyJob } from '../jobs/queues';
import { scriptedDb } from '../../testing/scripted-db';
import { TEST_CONFIG } from '../../testing/test-app';
import { renderMessage } from './messages';
import { NotificationDeliveryService } from './notification-delivery.service';

const TZ = TEST_CONFIG.facilityTimezone;
const START = new Date(EXAMPLE_BOOKING.start);
const END = new Date(EXAMPLE_BOOKING.end);
const NOW = new Date('2026-11-12T10:00:00+02:00');
const COURT = EXAMPLE_RESOURCES.basketballCourt;

const baseUser = {
  id: EXAMPLE_USERS.student.id,
  email: EXAMPLE_USERS.student.email,
  phone: '+37360000000' as string | null,
  notification_preferences: { push: false, email: false, sms: false, language: 'ro' },
};

function setup(
  opts: {
    user?: Partial<typeof baseUser> | null;
    prefs?: object;
    booking?: object | null;
    subs?: object[];
    alternatives?: object[];
    smsEnabled?: boolean;
  } = {},
) {
  const user =
    opts.user === null
      ? null
      : {
          ...baseUser,
          ...opts.user,
          notification_preferences: { ...baseUser.notification_preferences, ...opts.prefs },
        };
  const booking =
    opts.booking === null
      ? null
      : {
          id: EXAMPLE_BOOKING.id,
          resource_id: COURT.id,
          resource_name: COURT.name,
          start: START,
          end: END,
          status: 'active',
          ...opts.booking,
        };
  const db = scriptedDb([
    [/FROM users WHERE id/, () => (user ? [user] : [])],
    [/WHERE o\.id = \$1/, () => (booking ? [booking] : [])],
    [/FROM resources r JOIN resource_sports/, () => opts.alternatives ?? []],
    [/FROM push_subscriptions/, () => opts.subs ?? []],
    [/INSERT INTO notifications/, (params) => [{ id: `row-${String(params[4])}` }]],
  ]);
  const push = { send: jest.fn(async () => ({ outcome: 'delivered' })) };
  const mail = { send: jest.fn(async () => undefined) };
  const sms = { enabled: opts.smsEnabled ?? true, send: jest.fn(async () => undefined) };
  const service = new NotificationDeliveryService(
    db.dataSource as never,
    push as never,
    mail as never,
    sms as never,
    TEST_CONFIG,
  );
  const inserts = () => db.sql(/INSERT INTO notifications/).map((c) => c.params);
  return { service, db, push, mail, sms, inserts };
}

const job = (overrides: Partial<NotifyJob> = {}): NotifyJob => ({
  type: 'booking-confirmed',
  userId: baseUser.id,
  occupancyId: EXAMPLE_BOOKING.id,
  data: {},
  ...overrides,
});

describe('NotificationDeliveryService, remaining branches (FR-34 – FR-37)', () => {
  it('nothing is sent to a deleted user', async () => {
    const { service, inserts } = setup({ user: null });
    await expect(service.deliver(job(), NOW)).resolves.toEqual([]);
    expect(inserts()).toHaveLength(0);
  });

  it('nothing is sent when the booking no longer exists', async () => {
    const { service, inserts } = setup({ booking: null, prefs: { push: true } });
    await expect(service.deliver(job({ type: 'booking-cancelled', critical: true }), NOW)).resolves.toEqual(
      [],
    );
    expect(inserts()).toHaveLength(0);
  });

  it('push with no registered device is recorded as failed', async () => {
    const { service, push, inserts } = setup({ prefs: { push: true } });
    const results = await service.deliver(job(), NOW);
    expect(results).toEqual([{ channel: 'push', delivered: false, error: 'no push subscription' }]);
    expect(push.send).not.toHaveBeenCalled();
    expect(inserts()[0][7]).toBeNull(); // delivered_at
    expect(inserts()[0][8]).toBe('no push subscription');
  });

  it('push counts as delivered when at least one device received it', async () => {
    const subs = [
      { id: 's1', endpoint: 'https://push/1', keys: {} },
      { id: 's2', endpoint: 'https://push/2', keys: {} },
    ];
    const { service, push } = setup({ prefs: { push: true }, subs });
    push.send.mockResolvedValueOnce({ outcome: 'failed', error: 'timeout' } as never);
    await expect(service.deliver(job(), NOW)).resolves.toEqual([{ channel: 'push', delivered: true }]);
  });

  it('an email failure is recorded with its error and does not stop other channels', async () => {
    const { service, mail, sms, inserts } = setup({ prefs: { email: true, sms: true } });
    mail.send.mockRejectedValueOnce(Object.assign(new Error('SMTP 550'), { responseCode: 550 }));
    const results = await service.deliver(job(), NOW);
    expect(results).toEqual([
      { channel: 'email', delivered: false, error: 'SMTP 550' },
      { channel: 'sms', delivered: true },
    ]);
    expect(sms.send).toHaveBeenCalled();
    expect(inserts().map((p) => [p[4], p[8]])).toEqual([
      ['email', 'SMTP 550'],
      ['sms', null],
    ]);
  });

  it('a temporary email failure asks for another try, which sends only the email and updates its row', async () => {
    const subs = [{ id: 's1', endpoint: 'https://push/1', keys: {} }];
    const { service, db, push, mail, inserts } = setup({ prefs: { push: true, email: true }, subs });
    mail.send.mockRejectedValueOnce(Object.assign(new Error('try later'), { responseCode: 451 }));
    await expect(service.deliver(job(), NOW)).resolves.toEqual([
      { channel: 'push', delivered: true },
      { channel: 'email', delivered: false, error: 'try later', retryId: 'row-email' },
    ]);

    const again = await service.deliver(job({ retry: { email: 'row-email' } }), NOW);
    expect(again).toEqual([{ channel: 'email', delivered: true }]);
    expect(push.send).toHaveBeenCalledTimes(1);
    expect(mail.send).toHaveBeenCalledTimes(2);
    expect(inserts()).toHaveLength(2);
    const [update] = db.sql(/UPDATE notifications/);
    expect(update.params).toEqual(['row-email', NOW, expect.any(Date), null]);
  });

  it('a push service that does not answer is tried again', async () => {
    const subs = [{ id: 's1', endpoint: 'https://push/1', keys: {} }];
    const { service, push } = setup({ prefs: { push: true }, subs });
    push.send.mockResolvedValueOnce({ outcome: 'failed', error: 'timeout', temporary: true } as never);
    const [result] = await service.deliver(job(), NOW);
    expect(result.retryId).toBe('row-push');
  });

  it('without an SMS provider nothing goes by SMS and nothing is recorded', async () => {
    const { service, sms, inserts } = setup({ prefs: { sms: true }, smsEnabled: false });
    const results = await service.deliver(job({ type: 'booking-cancelled', critical: true }), NOW);
    expect(results.map((r) => r.channel)).toEqual(['push', 'email']);
    expect(sms.send).not.toHaveBeenCalled();
    expect(inserts().map((p) => p[4])).toEqual(['push', 'email']);
  });

  it('an offer that is over is not announced any more', async () => {
    const { service, push } = setup({ booking: null, prefs: { push: true } });
    const data = { start: START.toISOString(), expires_at: NOW.toISOString(), resource_name: COURT.name };
    await expect(service.deliver(job({ type: 'waitlist-offer', data }), NOW)).resolves.toEqual([]);
    expect(push.send).not.toHaveBeenCalled();
  });

  it('the email links to the PWA and has a CampusSport subject', async () => {
    const { service, mail } = setup({ prefs: { email: true } });
    await service.deliver(job(), NOW);
    expect(mail.send).toHaveBeenCalledWith({
      to: baseUser.email,
      subject: 'CampusSport: Rezervare confirmată',
      text: expect.stringContaining(`${TEST_CONFIG.pwaUrl}/bookings`),
    });
  });

  it('no SMS without a phone number, even when preferred', async () => {
    const { service, sms } = setup({ user: { phone: null }, prefs: { sms: true } });
    await expect(service.deliver(job(), NOW)).resolves.toEqual([]);
    expect(sms.send).not.toHaveBeenCalled();
  });

  it('a critical notice that reached a device by push does not also go by SMS', async () => {
    const { service, sms } = setup({ subs: [{ id: 's1', endpoint: 'https://push/1', keys: {} }] });
    const results = await service.deliver(
      job({ type: 'booking-cancelled', critical: true, data: { cancel_source: 'maintenance' } }),
      NOW,
    );
    expect(results.map((r) => r.channel)).toEqual(['push', 'email']);
    expect(sms.send).not.toHaveBeenCalled();
  });

  it('SMS texts are cut to 320 characters', async () => {
    const { service, sms } = setup({ booking: null, prefs: { sms: true } });
    await service.deliver(
      { type: 'announcement', userId: baseUser.id, data: { message_ro: 'x'.repeat(500) } },
      NOW,
    );
    const text = (sms.send.mock.calls[0] as unknown as [{ text: string }])[0].text;
    expect(text).toHaveLength(320);
    expect(text.startsWith('CampusSport: xxx')).toBe(true);
  });

  it('uses the user’s language', async () => {
    const { service, mail } = setup({ prefs: { email: true, language: 'en' } });
    await service.deliver(job(), NOW);
    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'CampusSport: Booking confirmed' }),
    );
  });

  it('a cancellation with no compatible resources skips the occupancy lookup', async () => {
    const { service, db } = setup({ prefs: { email: true } });
    await service.deliver(job({ type: 'booking-cancelled', data: { cancel_source: 'admin' } }), NOW);
    expect(db.sql(/FROM resources r JOIN resource_sports/)).toHaveLength(1);
    expect(db.sql(/FROM occupancy\s+WHERE resource_id = ANY/)).toHaveLength(0);
  });

  it('stores the rendered message and the job data in the payload', async () => {
    const { service, inserts } = setup({ prefs: { email: true } });
    await service.deliver(job({ blockId: 'blk', data: { extra: 1 } }), NOW);
    const [userId, occupancyId, blockId, type, channel, payload, sentAt] = inserts()[0];
    expect([userId, occupancyId, blockId, type, channel, sentAt]).toEqual([
      baseUser.id,
      EXAMPLE_BOOKING.id,
      'blk',
      'booking-confirmed',
      'email',
      NOW,
    ]);
    expect(JSON.parse(payload as string)).toEqual({
      title: 'Rezervare confirmată',
      body: expect.any(String),
      url: '/bookings',
      data: { extra: 1 },
    });
  });
});

describe('renderMessage, fallbacks', () => {
  const booking = { resourceName: COURT.name, start: START, end: END };

  it('an unknown cancel source is explained as a staff decision', () => {
    const m = renderMessage(
      { type: 'booking-cancelled', data: { cancel_source: 'mystery' } },
      booking,
      'en',
      TZ,
    );
    expect(m.body).toContain('due to a decision of the staff');
    expect(m.body).not.toContain('Alternatives');
  });

  it('a reminder without hours_before says "in one hour"', () => {
    expect(renderMessage({ type: 'booking-reminder', data: {} }, booking, 'en', TZ).body).toMatch(
      /^In one hour: /,
    );
  });

  it('an announcement without English text falls back to Romanian, and to empty', () => {
    expect(renderMessage({ type: 'announcement', data: { message_ro: 'Salut' } }, null, 'en', TZ).body).toBe(
      'Salut',
    );
    expect(renderMessage({ type: 'announcement', data: {} }, null, 'ro', TZ).body).toBe('');
  });

  it('the waitlist offer links to the waitlist entry', () => {
    const m = renderMessage(
      {
        type: 'waitlist-offer',
        data: { start: START.toISOString(), resource_name: COURT.name, waitlist_id: 'w9' },
      },
      null,
      'en',
      TZ,
    );
    expect(m.url).toBe('/waitlist/w9');
    expect(m.body).toContain('The first to confirm gets the spot.');
  });
});
