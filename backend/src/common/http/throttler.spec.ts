import { UserThrottlerGuard } from './throttler';

/** Calls the protected getTracker without building the Nest module around the guard. */
function tracker(req: { headers: Record<string, string>; ip?: string }): Promise<string> {
  const guard = Object.create(UserThrottlerGuard.prototype) as { getTracker(r: unknown): Promise<string> };
  return guard.getTracker(req);
}

const jwtWith = (payload: unknown) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;

describe('UserThrottlerGuard.getTracker (SDD 8.1)', () => {
  it('tracks a signed-in caller by user id', async () => {
    await expect(
      tracker({ headers: { authorization: `Bearer ${jwtWith({ sub: 'u1' })}` }, ip: '10.0.0.1' }),
    ).resolves.toBe('user:u1');
  });

  it('tracks an anonymous caller by IP', async () => {
    await expect(tracker({ headers: {}, ip: '10.0.0.1' })).resolves.toBe('ip:10.0.0.1');
  });

  it('falls back to the IP for a malformed token', async () => {
    await expect(tracker({ headers: { authorization: 'Bearer not-a-jwt' }, ip: '10.0.0.1' })).resolves.toBe(
      'ip:10.0.0.1',
    );
    await expect(
      tracker({ headers: { authorization: `Bearer ${jwtWith({ sub: 42 })}` }, ip: '10.0.0.1' }),
    ).resolves.toBe('ip:10.0.0.1');
  });

  it('uses "unknown" when the request has no IP', async () => {
    await expect(tracker({ headers: {} })).resolves.toBe('ip:unknown');
  });

  // Current behaviour, pinned on purpose: the payload is decoded WITHOUT verifying the signature, so a
  // caller can send a fresh made-up `sub` on every request and never hit a per-user or per-IP limit.
  it('does not verify the signature before trusting `sub`', async () => {
    const forged = `Bearer ${jwtWith({ sub: 'anything-the-caller-wants' })}`;
    await expect(tracker({ headers: { authorization: forged }, ip: '10.0.0.1' })).resolves.toBe(
      'user:anything-the-caller-wants',
    );
  });
});
