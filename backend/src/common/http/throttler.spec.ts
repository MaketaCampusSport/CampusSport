import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Throttle } from '@nestjs/throttler';
import { createTestApp, TEST_USERS, TestApp } from '../../testing/test-app';
import { IgnoreBearer, Public } from '../auth/decorators';
import { SIGN_IN_THROTTLE } from './throttler';

@Public()
@Controller('probe')
class ProbeController {
  @Get('open')
  open() {
    return { ok: true };
  }

  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  @IgnoreBearer()
  @Get('two')
  two() {
    return { ok: true };
  }

  @Throttle(SIGN_IN_THROTTLE)
  @IgnoreBearer()
  @HttpCode(200)
  @Post('sign-in')
  signIn(@Body() body: unknown) {
    return body;
  }
}

describe('UserThrottlerGuard (SDD 8.1)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp({ controllers: [ProbeController] });
  });
  afterEach(() => t.close());

  const two = (authorization?: string) => {
    const req = t.http().get('/api/v1/probe/two');
    return authorization ? req.set('Authorization', authorization) : req;
  };
  const signIn = (email: unknown, authorization?: string) => {
    const req = t.http().post('/api/v1/probe/sign-in');
    return (authorization ? req.set('Authorization', authorization) : req).send({ email });
  };
  const forged = (sub: string) => new JwtService({ secret: 'not-the-secret' }).sign({ sub, typ: 'access' });

  it('each signed-in user has a limit of their own, apart from the address', async () => {
    for (const caller of ['student', 'teacher'] as const) {
      const token = await t.bearer(caller);
      await two(token).expect(200);
      await two(token).expect(200);
      await two(token).expect(429);
    }
    await two().expect(200);
  });

  it('an expired token still counts for its user', async () => {
    const claims = { sub: TEST_USERS.student.id, role: 'student', typ: 'access' };
    const expired = `Bearer ${await t.get(JwtService).signAsync(claims, { expiresIn: -10 })}`;
    await two(expired).expect(200);
    await two(await t.bearer('student')).expect(200);
    await two(expired).expect(429);
  });

  it('made-up tokens share the limit of the address', async () => {
    await two(`Bearer ${forged('u1')}`).expect(200);
    await two(`Bearer ${forged('u2')}`).expect(200);
    await two(`Bearer ${forged('u3')}`).expect(429);
    await two('Bearer not-a-jwt').expect(429);
  });

  it('a user has 300 requests per minute, an address 3000', async () => {
    const user = await t
      .http()
      .get('/api/v1/probe/open')
      .set('Authorization', await t.bearer('student'));
    expect(user.headers['x-ratelimit-limit']).toBe('300');
    const anonymous = await t.http().get('/api/v1/probe/open');
    expect(anonymous.headers['x-ratelimit-limit']).toBe('3000');
  });

  it('sign-in: five tries per account, whatever its spelling; others on the same WiFi are not affected', async () => {
    for (let i = 0; i < 5; i++) await signIn('ion@example.edu').expect(200);
    const refused = await signIn(' ION@example.edu ').expect(429);
    expect(refused.body.code).toBe('RATE_LIMITED');
    expect(refused.headers['retry-after']).toBeDefined();
    for (let i = 0; i < 20; i++) await signIn(`student${i}@example.edu`).expect(200);
  });

  it('sign-in: a token, real or not, gives no extra tries', async () => {
    for (let i = 0; i < 5; i++) await signIn('ion@example.edu', `Bearer ${forged(`u${i}`)}`).expect(200);
    await signIn('ion@example.edu', await t.bearer('teacher')).expect(429);
  });

  it('sign-in: 100 per minute from one address, also without a usable email', async () => {
    for (let i = 0; i < 100; i++) await signIn(i % 2 ? 42 : undefined).expect(200);
    await signIn('ion@example.edu').expect(429);
  });
});
