import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { createTransport, Transporter } from 'nodemailer';
import { APP_CONFIG } from '../../config/configuration';
import type { AppConfig } from '../../config/configuration';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface SmsMessage {
  to: string;
  text: string;
}

/** Reserved domains (RFC 2606) used by the example accounts; a real server would only collect bounces. */
const RESERVED_DOMAIN = /[@.](example|test|invalid|localhost|example\.(com|net|org|edu))$/i;

/**
 * Email over SMTP (nodemailer): Mailpit in development and demos, a real server when `SMTP_USER` is set.
 * A real server always gets an encrypted connection, so the password never travels in clear text.
 */
@Injectable()
export class MailService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Mail');
  private readonly transporter: Transporter;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    const { host, port, user, password } = config.mail;
    const secure = port === 465;
    this.transporter = createTransport({
      host,
      port,
      secure,
      // Registration waits for the message, so an unreachable server must fail quickly.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      ...(user ? { auth: { user, pass: password }, requireTLS: !secure } : {}),
    });
  }

  /** Reports wrong SMTP settings at startup, not at the first registration. The application still starts. */
  onApplicationBootstrap(): void {
    const { host, port, user } = this.config.mail;
    if (!user) return;
    this.transporter.verify().then(
      () => this.logger.log(`Signed in to ${host}:${port}`),
      (err: Error) => this.logger.error(`Cannot sign in to ${host}:${port}: ${err.message}`),
    );
  }

  async send(message: EmailMessage): Promise<void> {
    if (this.config.mail.user && RESERVED_DOMAIN.test(message.to))
      throw new Error(`${message.to} is an example address`);
    try {
      await this.transporter.sendMail({ from: this.config.mail.from, ...message });
    } catch (err) {
      // Without Mailpit in development, the message (e.g. an OTP code) would be lost; print it instead.
      if (this.config.env !== 'production')
        this.logger.warn(
          `[dev] SMTP failed (${(err as Error).message}); email to ${message.to}: ${message.subject}\n${message.text}`,
        );
      throw err;
    }
  }
}

/**
 * SMS through a provider's REST API (FR-36). The provider is still undecided (SRS 9.7),
 * so the only driver for now logs the message.
 */
@Injectable()
export class SmsService {
  private readonly logger = new Logger('SMS');

  async send(message: SmsMessage): Promise<void> {
    this.logger.log(`[log driver] to ${message.to}: ${message.text}`);
  }
}
