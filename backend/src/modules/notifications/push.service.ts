import { Inject, Injectable, Logger } from '@nestjs/common';
import webpush from 'web-push';
import { APP_CONFIG } from '../../config/configuration';
import type { AppConfig } from '../../config/configuration';

export type PushOutcome = 'delivered' | 'gone' | 'failed';

/** Why push is off with these keys, or `null` when they work. */
export function vapidProblem({ publicKey, privateKey, subject }: AppConfig['vapid']): string | null {
  if (!publicKey || !privateKey) return 'VAPID keys missing';
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/** Web Push with VAPID (FR-34); off, with a message in the log, until valid VAPID keys are configured. */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  readonly enabled: boolean;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const problem = vapidProblem(config.vapid);
    this.enabled = !problem;
    if (problem) this.logger.warn(`Push notifications are disabled: ${problem}`);
  }

  async send(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: object,
  ): Promise<{ outcome: PushOutcome; error?: string; temporary?: boolean }> {
    if (!this.enabled) return { outcome: 'failed', error: 'push disabled' };
    try {
      await webpush.sendNotification(subscription, JSON.stringify(payload), { TTL: 3600, urgency: 'high' });
      return { outcome: 'delivered' };
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return { outcome: 'gone', error: `endpoint expired (${status})` };
      // No answer, too many requests or a server error: the same message can go through later.
      const temporary = !status || status === 429 || status >= 500;
      return { outcome: 'failed', error: (err as Error).message, ...(temporary ? { temporary } : {}) };
    }
  }
}
