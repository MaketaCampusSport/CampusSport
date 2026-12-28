import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppException } from '../../common/errors/app.exception';
import { KV_STORE } from '../../common/kv/kv-store';
import type { KvStore } from '../../common/kv/kv-store';
import type { User } from '../../database/entities';
import { MailService } from '../messaging/messaging.service';
import { PasswordForgotDto, PasswordResetDto, PasswordResetStartedResponse } from './dto/auth.dto';
import { EMAIL_CODE_TTL_SECONDS, EmailCodes } from './email-codes';
import { hashPassword } from './password';
import { SessionsService } from './sessions.service';
import { UsersService } from './users.service';

/** `userId` is null when no account has that address; such a reset can never be confirmed. */
interface PendingReset {
  userId: string | null;
  email: string;
}

/** Forgotten password (FR-01), for every role: a code by email, then the new password together with the code. */
@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly codes: EmailCodes<PendingReset>;

  constructor(
    private readonly users: UsersService,
    private readonly sessions: SessionsService,
    private readonly mail: MailService,
    @Inject(KV_STORE) kv: KvStore,
  ) {
    this.codes = new EmailCodes(kv, 'password-reset');
  }

  /** The same answer for known and unknown addresses, so nobody can find out who has an account. */
  async start(dto: PasswordForgotDto): Promise<PasswordResetStartedResponse> {
    await this.codes.countEmail(dto.email);
    const user = await this.users.findByEmail(dto.email);
    const { id, code } = await this.codes.issue({ userId: user?.id ?? null, email: dto.email });
    // Not awaited: a slower answer, or an SMTP error, would also tell that the account exists.
    if (user) void this.sendCode(dto.email, code);
    return { reset_id: id, expires_in: EMAIL_CODE_TTL_SECONDS };
  }

  /** Sets the new password and signs the account out everywhere; the caller opens a new session. */
  async reset(dto: PasswordResetDto): Promise<User> {
    const { userId, email } = await this.codes.redeem(dto.reset_id, dto.code);
    const user = userId ? await this.users.findByEmail(email) : null;
    // Deleted, or its address was changed by an administrator after the code was sent.
    if (!user || user.id !== userId) throw new AppException('OTP_INVALID');
    await this.users.resetPassword(user.id, await hashPassword(dto.password));
    await this.sessions.revokeAll(user.id);
    return user;
  }

  private async sendCode(to: string, code: string): Promise<void> {
    const minutes = EMAIL_CODE_TTL_SECONDS / 60;
    try {
      await this.mail.send({
        to,
        subject: `CampusSport: codul pentru parola nouă este ${code}`,
        text:
          `Codul pentru schimbarea parolei contului tău CampusSport este ${code}. Este valabil ${minutes} minute.\n` +
          `Dacă nu ai cerut tu o parolă nouă, ignoră mesajul: parola rămâne neschimbată. Nu da codul nimănui.\n\n` +
          `Your CampusSport password reset code is ${code}. It is valid for ${minutes} minutes.\n` +
          `If you did not ask for a new password, ignore this message: your password stays the same. ` +
          `Do not share the code with anyone.`,
      });
    } catch (err) {
      this.logger.error(`Password reset email failed: ${(err as Error).message}`);
    }
  }
}
