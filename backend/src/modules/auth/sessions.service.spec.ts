import { MemoryKvStore } from '../../common/kv/kv-store';
import { loadConfig } from '../../config/configuration';
import { TEST_CONFIG, TEST_JWT_SECRET } from '../../testing/test-app';
import { userEntity } from '../../testing/fixtures';
import { REFRESH_COOKIE, SessionsService } from './sessions.service';

const student = userEntity('student');

describe('SessionsService cookies (SDD 8.1)', () => {
  const sessions = new SessionsService(new MemoryKvStore(), TEST_CONFIG);

  it('HttpOnly, SameSite strict, scoped to the auth routes', () => {
    expect(sessions.cookieOptions()).toEqual({
      httpOnly: true,
      secure: TEST_CONFIG.cookieSecure,
      sameSite: 'strict',
      path: '/api/v1/auth',
    });
  });

  it('carries the expiry of the session when there is one', () => {
    const at = Date.parse('2026-12-12T10:00:00Z');
    expect(sessions.cookieOptions(at).expires).toEqual(new Date(at));
  });

  it('Secure follows the configuration', () => {
    const secure = new SessionsService(
      new MemoryKvStore(),
      loadConfig({ NODE_ENV: 'test', JWT_ACCESS_SECRET: TEST_JWT_SECRET, COOKIE_SECURE: 'true' }),
    );
    expect(secure.cookieOptions().secure).toBe(true);
  });

  it('setCookie writes the token; clearCookie clears it with the same scope', () => {
    const res = { cookie: jest.fn(), clearCookie: jest.fn() };
    const issued = { userId: student.id, token: 'sid.secret', expiresAt: Date.parse('2026-12-12T10:00:00Z') };
    sessions.setCookie(res as never, issued);
    expect(res.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE,
      'sid.secret',
      expect.objectContaining({ expires: new Date(issued.expiresAt) }),
    );
    sessions.clearCookie(res as never);
    expect(res.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE,
      expect.objectContaining({ path: '/api/v1/auth' }),
    );
    expect((res.clearCookie.mock.calls[0] as unknown as [string, object])[1]).not.toHaveProperty('expires');
  });
});

describe('SessionsService storage', () => {
  it('stores only a hash of the secret, never the token itself', async () => {
    const kv = new MemoryKvStore();
    const s = await new SessionsService(kv, TEST_CONFIG).create(student);
    const [sessionId, secret] = s.token.split('.');
    const stored = await kv.get<{ secretHash: string; userId: string }>(`refresh:${sessionId}`);
    expect(stored).toMatchObject({ userId: student.id });
    expect(stored!.secretHash).not.toBe(secret);
    expect(JSON.stringify(stored)).not.toContain(secret);
  });

  it('a session that ends in the past still gets a TTL of at least one second', async () => {
    const kv = new MemoryKvStore();
    const set = jest.spyOn(kv, 'set');
    await new SessionsService(kv, TEST_CONFIG).create(student, Date.now() - 60_000);
    expect(set.mock.calls[0][2]).toBe(1);
  });

  it('revoke removes the session and its entry in the user index', async () => {
    const kv = new MemoryKvStore();
    const sessions = new SessionsService(kv, TEST_CONFIG);
    const s = await sessions.create(student);
    const [sessionId] = s.token.split('.');
    await sessions.revoke(s.token);
    expect(await kv.get(`refresh:${sessionId}`)).toBeNull();
    expect(await kv.smembers(`user-sessions:${student.id}`)).not.toContain(sessionId);
    expect(await sessions.rotate(s.token, async () => 'student')).toBeNull();
  });

  it.each([undefined, '', 'no-dot', '.secret', 'sid.'])('ignores a malformed token %p', async (token) => {
    const kv = new MemoryKvStore();
    const read = [jest.spyOn(kv, 'take'), jest.spyOn(kv, 'get')];
    const sessions = new SessionsService(kv, TEST_CONFIG);
    await sessions.revoke(token);
    await expect(sessions.rotate(token, async () => 'student')).resolves.toBeNull();
    for (const spy of read) expect(spy).not.toHaveBeenCalled();
  });
});
