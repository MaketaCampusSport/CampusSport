import { ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModuleOptions } from '@nestjs/throttler';
import type { AccessTokenPayload } from '../auth/auth.types';
import { bearerToken } from '../auth/jwt-auth.guard';

const MINUTE = 60_000;
/** Requests per minute of one signed-in user. */
const USER_LIMIT = 300;
/** Per address without a valid token. High on purpose: everyone on the campus WiFi has the same address. */
const IP_LIMIT = 3_000;

type ThrottledRequest = Record<string, any> & { throttleUser?: string };

const requestOf = (context: ExecutionContext) => context.switchToHttp().getRequest<ThrottledRequest>();
const ipTracker = (req: ThrottledRequest) => `ip:${req.ip ?? 'unknown'}`;

/** The email a sign-in route is about, or `null`. Guards run before validation, so the body can be anything. */
function accountOf(req: ThrottledRequest): string | null {
  const email: unknown = req.body?.email;
  return typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : null;
}

/**
 * Sign-in routes (register, login, passwords), on top of each other:
 * - 5 per minute for one email from one address, so a password cannot be guessed;
 * - 100 per minute per address, so a whole class on the same WiFi can sign in together.
 * The caller's own token does not count here: it would let one account try the passwords of others.
 */
export const SIGN_IN_THROTTLE = {
  default: { limit: 100, ttl: MINUTE, getTracker: ipTracker },
  account: { limit: 5, ttl: MINUTE },
};

/** Default limit for every route; stricter limits are set per route with @Throttle (e.g. bookings: 10/min). */
export const THROTTLER_OPTIONS: ThrottlerModuleOptions = {
  throttlers: [
    {
      name: 'default',
      ttl: MINUTE,
      limit: (context) => (requestOf(context).throttleUser ? USER_LIMIT : IP_LIMIT),
    },
    {
      name: 'account',
      ttl: MINUTE,
      // Without @Throttle(SIGN_IN_THROTTLE) a route has no limit per account.
      limit: Number.MAX_SAFE_INTEGER,
      skipIf: (context) => !accountOf(requestOf(context)),
      getTracker: (req) => `account:${accountOf(req)}|${ipTracker(req)}`,
    },
  ],
};

/** Per-user tracking when a valid bearer token is present (SDD 8.1: "10 rezervări/minut per utilizator"), else per IP. */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  @Inject(JwtService)
  private readonly jwt: JwtService;

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = requestOf(context);
    req.throttleUser = await this.signedInUser(req);
    return super.canActivate(context);
  }

  protected override async getTracker(req: ThrottledRequest): Promise<string> {
    return req.throttleUser ? `user:${req.throttleUser}` : ipTracker(req);
  }

  /**
   * The signature is always checked: a made-up `sub` would give every request a limit of its own.
   * An expired token still says who is calling, so the user does not fall back to the shared address.
   */
  private async signedInUser(req: ThrottledRequest): Promise<string | undefined> {
    const token = bearerToken(req as { headers: Record<string, string | undefined> });
    if (!token) return undefined;
    try {
      const payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, { ignoreExpiration: true });
      return payload.typ === 'access' && typeof payload.sub === 'string' ? payload.sub : undefined;
    } catch {
      return undefined;
    }
  }
}
