import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { KV_STORE } from '../../common/kv/kv-store';
import type { KvStore } from '../../common/kv/kv-store';
import { APP_CONFIG } from '../../config/configuration';
import type { AppConfig } from '../../config/configuration';
import type { User } from '../../database/entities';
import { MailService } from '../messaging/messaging.service';
import { PasswordRegistrationDto, RegistrationStartedResponse, RegistrationVerifyDto } from './dto/auth.dto';
import { roleForEmail } from './email-role';
import { hashPassword } from './password';
import { phoneRequired, UsersService } from './users.service';

export const REGISTRATION_TTL_SECONDS = 600;
export const REGISTRATION_MAX_ATTEMPTS = 5;
/** Codes one address can receive in REGISTRATION_TTL_SECONDS, whoever asks for them. */
export const REGISTRATION_MAX_EMAILS = 5;

interface PendingRegistration {
  fullName: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  codeHash: string;
}

const hashCode = (id: string, code: string) =>
  createHash('sha256').update(`${id}:${code}`).digest('base64url');

/**
 * Self-service registration (FR-01, FR-02) in two steps: the address must prove itself with an emailed code
 * before the account exists, because the email domain decides the role. Until then the data waits in Redis.
 * The code belongs to one `registration_id`, so a code requested by someone else for the same address is useless
 * here: it cannot confirm an account with that person's password.
 */
@Injectable()
export class RegistrationService {
  private readonly logger = new Logger(RegistrationService.name);

  constructor(
    private readonly users: UsersService,
    private readonly mail: MailService,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Asking for a new code is the same call again; it starts a new registration with its own id. */
  async start(dto: PasswordRegistrationDto): Promise<RegistrationStartedResponse> {
    const phone = dto.phone ?? null;
    if (roleForEmail(dto.email) === 'external' && !phone) throw phoneRequired();
    if (await this.users.findByEmail(dto.email)) throw new AppException('EMAIL_ALREADY_USED');
    const sent = await this.kv.incr(`registration-emails:${dto.email}`, REGISTRATION_TTL_SECONDS);
    if (sent > REGISTRATION_MAX_EMAILS) {
      throw new AppException('RATE_LIMITED', {
        message_ro: 'Ai cerut prea multe coduri. Mai încearcă peste 10 minute.',
        message_en: 'You asked for too many codes. Please try again in 10 minutes.',
      });
    }

    const id = randomUUID();
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const pending: PendingRegistration = {
      fullName: dto.full_name,
      email: dto.email,
      phone,
      passwordHash: await hashPassword(dto.password),
      codeHash: hashCode(id, code),
    };
    await this.kv.set(`registration:${id}`, pending, REGISTRATION_TTL_SECONDS);
    await this.sendCode(dto.email, code);
    return { registration_id: id, expires_in: REGISTRATION_TTL_SECONDS };
  }

  /** Creates the account once the code matches. Every try counts; after the limit a new code is needed. */
  async verify(dto: RegistrationVerifyDto): Promise<User> {
    const key = `registration:${dto.registration_id}`;
    const attemptsKey = `registration-attempts:${dto.registration_id}`;
    const pending = await this.kv.get<PendingRegistration>(key);
    if (!pending) throw new AppException('OTP_INVALID');
    const attempts = await this.kv.incr(attemptsKey, REGISTRATION_TTL_SECONDS);
    const expected = Buffer.from(pending.codeHash);
    const actual = Buffer.from(hashCode(dto.registration_id, dto.code));
    const matches = expected.length === actual.length && timingSafeEqual(expected, actual);
    if (attempts > REGISTRATION_MAX_ATTEMPTS || !matches) {
      if (attempts >= REGISTRATION_MAX_ATTEMPTS) await this.kv.del(key);
      throw new AppException('OTP_INVALID');
    }
    // take() is atomic: of two requests with the right code, only one creates the account.
    if (!(await this.kv.take(key))) throw new AppException('OTP_INVALID');
    await this.kv.del(attemptsKey);
    return this.users.createWithPassword({
      fullName: pending.fullName,
      email: pending.email,
      phone: pending.phone,
      passwordHash: pending.passwordHash,
      role: roleForEmail(pending.email),
    });
  }

  private async sendCode(to: string, code: string): Promise<void> {
    const minutes = REGISTRATION_TTL_SECONDS / 60;
    try {
      await this.mail.send({
        to,
        subject: `CampusSport: codul tău este ${code}`,
        text:
          `Codul de confirmare pentru contul tău CampusSport este ${code}. Este valabil ${minutes} minute.\n` +
          `Dacă nu ai cerut tu acest cont, ignoră mesajul.\n\n` +
          `Your CampusSport confirmation code is ${code}. It is valid for ${minutes} minutes.\n` +
          `If you did not ask for this account, ignore this message.`,
      });
    } catch (err) {
      // Outside production MailService has already printed the message, so registration works without SMTP.
      if (this.config.env !== 'production') return;
      this.logger.error(`Registration email failed: ${(err as Error).message}`);
      throw new AppException('INTERNAL_ERROR', {
        message_ro: 'Nu am putut trimite codul pe email. Te rugăm să încerci din nou.',
        message_en: 'We could not send the code by email. Please try again.',
      });
    }
  }
}
