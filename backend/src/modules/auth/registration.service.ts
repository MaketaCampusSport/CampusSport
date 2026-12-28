import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { KV_STORE } from '../../common/kv/kv-store';
import type { KvStore } from '../../common/kv/kv-store';
import { APP_CONFIG } from '../../config/configuration';
import type { AppConfig } from '../../config/configuration';
import type { User } from '../../database/entities';
import { MailService } from '../messaging/messaging.service';
import { PasswordRegistrationDto, RegistrationStartedResponse, RegistrationVerifyDto } from './dto/auth.dto';
import { EMAIL_CODE_TTL_SECONDS, EmailCodes } from './email-codes';
import { roleForEmail } from './email-role';
import { hashPassword } from './password';
import { phoneRequired, UsersService } from './users.service';

interface PendingRegistration {
  fullName: string;
  email: string;
  phone: string | null;
  passwordHash: string;
}

/**
 * Self-service registration (FR-01, FR-02) in two steps: the address must prove itself with an emailed code
 * before the account exists, because the email domain decides the role. Until then the data waits in Redis.
 * The code belongs to one `registration_id`: a code requested by someone else for the same address cannot confirm
 * an account with that person's password (see EmailCodes).
 */
@Injectable()
export class RegistrationService {
  private readonly logger = new Logger(RegistrationService.name);
  private readonly codes: EmailCodes<PendingRegistration>;

  constructor(
    private readonly users: UsersService,
    private readonly mail: MailService,
    @Inject(KV_STORE) kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.codes = new EmailCodes(kv, 'registration');
  }

  /** Asking for a new code is the same call again; it starts a new registration with its own id. */
  async start(dto: PasswordRegistrationDto): Promise<RegistrationStartedResponse> {
    const phone = dto.phone ?? null;
    if (roleForEmail(dto.email) === 'external' && !phone) throw phoneRequired();
    if (await this.users.findByEmail(dto.email)) throw new AppException('EMAIL_ALREADY_USED');
    await this.codes.countEmail(dto.email);
    const { id, code } = await this.codes.issue({
      fullName: dto.full_name,
      email: dto.email,
      phone,
      passwordHash: await hashPassword(dto.password),
    });
    await this.sendCode(dto.email, code);
    return { registration_id: id, expires_in: EMAIL_CODE_TTL_SECONDS };
  }

  /** Creates the account once the code matches. */
  async verify(dto: RegistrationVerifyDto): Promise<User> {
    const pending = await this.codes.redeem(dto.registration_id, dto.code);
    return this.users.createWithPassword({
      fullName: pending.fullName,
      email: pending.email,
      phone: pending.phone,
      passwordHash: pending.passwordHash,
      role: roleForEmail(pending.email),
    });
  }

  private async sendCode(to: string, code: string): Promise<void> {
    const minutes = EMAIL_CODE_TTL_SECONDS / 60;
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
