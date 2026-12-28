import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppException } from '../../common/errors/app.exception';
import type { KvStore } from '../../common/kv/kv-store';

export const EMAIL_CODE_TTL_SECONDS = 600;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** Codes one address can receive in EMAIL_CODE_TTL_SECONDS, whoever asks for them. */
export const EMAIL_CODE_MAX_EMAILS = 5;

const hashCode = (id: string, code: string) =>
  createHash('sha256').update(`${id}:${code}`).digest('base64url');

/**
 * 6-digit codes sent by email, kept hashed in Redis next to the data they confirm.
 * A code belongs to one random id, so a code requested by someone else for the same address is useless here.
 */
export class EmailCodes<T> {
  constructor(
    private readonly kv: KvStore,
    /** Redis key prefix, e.g. `registration`. */
    private readonly prefix: string,
  ) {}

  /** Counts one more email to this address; RATE_LIMITED after EMAIL_CODE_MAX_EMAILS. */
  async countEmail(email: string): Promise<void> {
    const sent = await this.kv.incr(`${this.prefix}-emails:${email}`, EMAIL_CODE_TTL_SECONDS);
    if (sent > EMAIL_CODE_MAX_EMAILS) {
      throw new AppException('RATE_LIMITED', {
        message_ro: 'Ai cerut prea multe coduri. Mai încearcă peste 10 minute.',
        message_en: 'You asked for too many codes. Please try again in 10 minutes.',
      });
    }
  }

  async issue(data: T): Promise<{ id: string; code: string }> {
    const id = randomUUID();
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    await this.kv.set(`${this.prefix}:${id}`, { data, codeHash: hashCode(id, code) }, EMAIL_CODE_TTL_SECONDS);
    return { id, code };
  }

  /** The data confirmed by the code, once. Every try counts; after the limit a new code is needed. */
  async redeem(id: string, code: string): Promise<T> {
    const key = `${this.prefix}:${id}`;
    const attemptsKey = `${this.prefix}-attempts:${id}`;
    const pending = await this.kv.get<{ data: T; codeHash: string }>(key);
    if (!pending) throw new AppException('OTP_INVALID');
    const attempts = await this.kv.incr(attemptsKey, EMAIL_CODE_TTL_SECONDS);
    const expected = Buffer.from(pending.codeHash);
    const actual = Buffer.from(hashCode(id, code));
    const matches = expected.length === actual.length && timingSafeEqual(expected, actual);
    if (attempts > EMAIL_CODE_MAX_ATTEMPTS || !matches) {
      if (attempts >= EMAIL_CODE_MAX_ATTEMPTS) await this.kv.del(key);
      throw new AppException('OTP_INVALID');
    }
    // take() is atomic: of two requests with the right code, only one goes on.
    if (!(await this.kv.take(key))) throw new AppException('OTP_INVALID');
    await this.kv.del(attemptsKey);
    return pending.data;
  }
}
