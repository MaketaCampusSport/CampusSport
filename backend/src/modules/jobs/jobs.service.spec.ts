import { Logger } from '@nestjs/common';
import { JobsService } from './jobs.service';

function queue(name: string) {
  const listeners: Record<string, (err: Error) => void> = {};
  return {
    name,
    add: jest.fn(async () => ({})),
    on: jest.fn((event: string, fn: (err: Error) => void) => {
      listeners[event] = fn;
    }),
    emit: (event: string, err: Error) => listeners[event]?.(err),
  };
}

function setup() {
  const notifications = queue('notifications');
  const waitlist = queue('waitlist');
  const bookings = queue('bookings');
  const jobs = new JobsService(notifications as never, waitlist as never, bookings as never);
  return { jobs, notifications, waitlist, bookings };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('JobsService', () => {
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('notify retries for about 20 minutes with exponential backoff and keeps bounded history', () => {
    const { jobs, notifications } = setup();
    jobs.notify({ type: 'booking-confirmed', userId: 'u1', occupancyId: 'b1', data: {} });
    expect(notifications.add).toHaveBeenCalledWith(
      'booking-confirmed',
      { type: 'booking-confirmed', userId: 'u1', occupancyId: 'b1', data: {} },
      {
        removeOnComplete: 1000,
        removeOnFail: 5000,
        attempts: 8,
        backoff: { type: 'exponential', delay: 10_000 },
      },
    );
  });

  it('notify options can override the defaults', () => {
    const { jobs, notifications } = setup();
    jobs.notify({ type: 'booking-reminder', userId: 'u1', data: {} }, { delay: 1000, attempts: 1 });
    expect(notifications.add).toHaveBeenCalledWith(
      'booking-reminder',
      expect.anything(),
      expect.objectContaining({ delay: 1000, attempts: 1 }),
    );
  });

  it('slotFreed goes to the waitlist queue', () => {
    const { jobs, waitlist } = setup();
    const job = { resourceId: 'r1', start: '2026-11-12T18:00:00+02:00', end: '2026-11-12T19:00:00+02:00' };
    jobs.slotFreed(job);
    expect(waitlist.add).toHaveBeenCalledWith('slot-freed', job, expect.objectContaining({ attempts: 3 }));
  });

  it('delayed jobs use ids without ":" (BullMQ 6) and a delay up to the given time', () => {
    jest.useFakeTimers({ now: new Date('2026-11-12T10:00:00Z') });
    const { jobs, waitlist, bookings } = setup();
    jobs.offerExpires({ waitlistId: 'w1' }, new Date('2026-11-12T10:10:00Z'));
    jobs.noShowCheck({ bookingId: 'b1' }, new Date('2026-11-12T10:00:30Z'));
    expect(waitlist.add).toHaveBeenCalledWith(
      'offer-expired',
      { waitlistId: 'w1' },
      expect.objectContaining({ delay: 600_000, jobId: 'offer-expired_w1' }),
    );
    expect(bookings.add).toHaveBeenCalledWith(
      'no-show-check',
      { bookingId: 'b1' },
      expect.objectContaining({ delay: 30_000, jobId: 'no-show_b1' }),
    );
    for (const q of [waitlist, bookings]) {
      const opts = (q.add.mock.calls[0] as unknown as [string, unknown, { jobId: string }])[2];
      expect(opts.jobId).not.toContain(':');
    }
  });

  it('a time already in the past runs the job at once (delay 0)', () => {
    const { jobs, bookings } = setup();
    jobs.noShowCheck({ bookingId: 'b1' }, new Date(Date.now() - 60_000));
    expect(bookings.add).toHaveBeenCalledWith(
      'no-show-check',
      expect.anything(),
      expect.objectContaining({ delay: 0 }),
    );
  });

  it('a failing enqueue is logged, never thrown', async () => {
    const { jobs, notifications } = setup();
    notifications.add.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(() => jobs.notify({ type: 'announcement', userId: 'u1', data: {} })).not.toThrow();
    await flush();
    expect(error).toHaveBeenCalledWith('Could not enqueue notifications/announcement: ECONNREFUSED');
  });

  it('an enqueue that hangs gives up after 2 s', async () => {
    jest.useFakeTimers();
    const { jobs, waitlist } = setup();
    waitlist.add.mockReturnValueOnce(new Promise(() => undefined));
    jobs.slotFreed({ resourceId: 'r1', start: 's', end: 'e' });
    await jest.advanceTimersByTimeAsync(1_999);
    expect(error).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(error).toHaveBeenCalledWith('Could not enqueue waitlist/slot-freed: timed out after 2000 ms');
  });

  it('warns once about Redis being unreachable, whatever queue reports it', () => {
    const { notifications, waitlist, bookings } = setup();
    notifications.emit('error', new Error('connect ECONNREFUSED'));
    waitlist.emit('error', new Error('connect ECONNREFUSED'));
    bookings.emit('error', Object.assign(new Error(''), { name: 'AggregateError' }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('connect ECONNREFUSED');
  });
});
