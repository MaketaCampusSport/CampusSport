import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { KV_STORE } from '../../common/kv/kv-store';
import type { KvStore } from '../../common/kv/kv-store';
import { APP_CONFIG } from '../../config/configuration';
import type { AppConfig } from '../../config/configuration';
import type { Role } from '../../database/enums';

export const REFRESH_COOKIE = 'refresh_token';
const COOKIE_PATH = '/api/v1/auth';

/** A renewed token stays usable this long: other tabs send it at the same moment, or the answer got lost. */
export const REFRESH_GRACE_SECONDS = 60;

interface StoredSession {
  userId: string;
  secretHash: string;
  admin: boolean;
  /** Epoch ms; absolute for admins (8 h), sliding for everyone else (30 days). */
  expiresAt: number;
  /** The session this one was renewed from, still in its grace period. */
  previous?: string;
  /** Already renewed: only the grace period is left. */
  renewed?: boolean;
}

export interface IssuedSession {
  userId: string;
  token: string;
  expiresAt: number;
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('base64url');
}

/**
 * Refresh tokens (SDD 8.1): opaque `<sessionId>.<secret>` in an HttpOnly cookie, stored hashed in Redis,
 * rotated on every use. The old one keeps working for REFRESH_GRACE_SECONDS, so several tabs can renew at once.
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private ttlMs(admin: boolean): number {
    return admin
      ? this.config.jwt.refreshTtlAdminHours * 3_600_000
      : this.config.jwt.refreshTtlMemberDays * 86_400_000;
  }

  async create(
    user: { id: string; role: Role },
    expiresAt?: number,
    previous?: string,
  ): Promise<IssuedSession> {
    const admin = user.role === 'admin';
    const sessionId = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const exp = expiresAt ?? Date.now() + this.ttlMs(admin);
    const ttlSeconds = Math.max(1, Math.ceil((exp - Date.now()) / 1000));
    const stored: StoredSession = {
      userId: user.id,
      secretHash: hashSecret(secret),
      admin,
      expiresAt: exp,
      ...(previous ? { previous } : {}),
    };
    await this.kv.set(`refresh:${sessionId}`, stored, ttlSeconds);
    await this.kv.sadd(`user-sessions:${user.id}`, sessionId, Math.ceil(this.ttlMs(false) / 1000));
    return { userId: user.id, token: `${sessionId}.${secret}`, expiresAt: exp };
  }

  /** Issues a new token for the presented one; `null` if invalid, expired or renewed too long ago. */
  async rotate(
    token: string | undefined,
    role: (userId: string) => Promise<Role | null>,
  ): Promise<IssuedSession | null> {
    const parsed = this.parse(token);
    if (!parsed) return null;
    const key = `refresh:${parsed.sessionId}`;
    const stored = await this.kv.get<StoredSession>(key);
    if (!stored || !this.matches(stored, parsed.secret)) return null;
    const left = Math.ceil((stored.expiresAt - Date.now()) / 1000);
    const currentRole = left > 0 ? await role(stored.userId) : null;
    if (!currentRole) {
      await this.kv.del(key);
      return null;
    }
    // Only the first renewal starts the grace period; using the old token again does not extend it.
    if (!stored.renewed) {
      await this.kv.set(key, { ...stored, renewed: true }, Math.min(left, REFRESH_GRACE_SECONDS));
      // It stays in the user's index until the next renewal, so revokeAll() closes it too.
      if (stored.previous) await this.kv.srem(`user-sessions:${stored.userId}`, stored.previous);
    }
    return this.create(
      { id: stored.userId, role: currentRole },
      stored.admin ? stored.expiresAt : undefined,
      parsed.sessionId,
    );
  }

  /**
   * Best effort: it runs after the database change (logout, suspension, deletion) has committed, and the
   * guard re-reads the user on every request, so a Redis outage must not turn those into a 500.
   */
  async revoke(token: string | undefined): Promise<void> {
    const parsed = this.parse(token);
    if (!parsed) return;
    try {
      const stored = await this.kv.take<StoredSession>(`refresh:${parsed.sessionId}`);
      if (!stored) return;
      await this.kv.srem(`user-sessions:${stored.userId}`, parsed.sessionId);
      if (stored.previous) await this.kv.del(`refresh:${stored.previous}`);
    } catch (err) {
      this.logger.warn(`Could not revoke a refresh session: ${(err as Error).message}`);
    }
  }

  /** Best effort, see revoke(). */
  async revokeAll(userId: string): Promise<void> {
    try {
      const ids = await this.kv.smembers(`user-sessions:${userId}`);
      await this.kv.del(...ids.map((id) => `refresh:${id}`), `user-sessions:${userId}`);
    } catch (err) {
      this.logger.warn(`Could not revoke the sessions of user ${userId}: ${(err as Error).message}`);
    }
  }

  cookieOptions(expiresAt?: number): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'strict',
      path: COOKIE_PATH,
      ...(expiresAt ? { expires: new Date(expiresAt) } : {}),
    };
  }

  setCookie(res: Response, session: IssuedSession): void {
    res.cookie(REFRESH_COOKIE, session.token, this.cookieOptions(session.expiresAt));
  }

  clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  private parse(token: string | undefined): { sessionId: string; secret: string } | null {
    if (!token) return null;
    const [sessionId, secret] = token.split('.');
    return sessionId && secret ? { sessionId, secret } : null;
  }

  private matches(stored: StoredSession, secret: string): boolean {
    const a = Buffer.from(stored.secretHash);
    const b = Buffer.from(hashSecret(secret));
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
