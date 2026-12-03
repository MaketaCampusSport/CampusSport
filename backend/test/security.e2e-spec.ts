import { createHmac } from 'node:crypto';
import { DateTime } from 'luxon';
import { EXAMPLE_PASSWORD, EXAMPLE_RESOURCES, EXAMPLE_USERS } from '../src/database/seeds/example-data';
import { createE2eApp, E2eContext } from './e2e-setup';

// Security tests (lab category 2.1.3) against the whole app and a real PostgreSQL.
// helmet and CORS are configured in main.ts, outside this pipeline: they are manual cases in testing/testiny.
// /auth/login and /auth/register allow 5 calls per minute each, so the login calls here are counted:
// 2 (SQL injection) + 1 (cookie) before the rate-limit test, which runs last.

const TZ = 'Europe/Chisinau';
const U = EXAMPLE_USERS;
const SQL_PAYLOADS = ["' OR 1=1--", "'; DROP TABLE users; --", "1' UNION SELECT password_hash FROM users--"];
const XSS = '<script>alert(1)</script><img src=x onerror=alert(1)>';

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
/** An HS256 token signed with `secret`, built by hand so the test controls every part. */
function forgeToken(payload: object, secret: string, alg = 'HS256'): string {
  const body = `${b64({ alg, typ: 'JWT' })}.${b64(payload)}`;
  const signature = alg === 'none' ? '' : createHmac('sha256', secret).update(body).digest('base64url');
  return `Bearer ${body}.${signature}`;
}

function nextWeekday(offset: number): DateTime {
  let d = DateTime.now().setZone(TZ).plus({ days: offset }).startOf('day');
  while (d.weekday > 5) d = d.plus({ days: 1 });
  return d;
}

describe('Security (e2e, real PostgreSQL)', () => {
  let t: E2eContext;
  let student: string;
  let teacher: string;
  let admin: string;

  beforeAll(async () => {
    t = await createE2eApp();
    student = t.bearer(U.student.id, 'student');
    teacher = t.bearer(U.teacher.id, 'teacher');
    admin = t.bearer(U.admin.id, 'admin');
  });
  afterAll(() => t?.close());

  const userCount = async () => Number((await t.db.query(`SELECT count(*) FROM users`)).rows[0].count);

  describe('SQL injection', () => {
    it('login: an injection string as email or password never signs in', async () => {
      const before = await userCount();
      const asEmail = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email: SQL_PAYLOADS[0], password: 'x' });
      expect(asEmail.status).toBe(422);
      expect(asEmail.body.code).toBe('VALIDATION_FAILED');

      const asPassword = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email: U.student.email, password: "' OR '1'='1" });
      expect(asPassword.status).toBe(401);
      expect(asPassword.body.code).toBe('INVALID_CREDENTIALS');
      expect(asPassword.body.access_token).toBeUndefined();
      expect(await userCount()).toBe(before);
    });

    it.each(SQL_PAYLOADS)('query and path parameters treat %p as data', async (payload) => {
      const before = await userCount();
      const q = encodeURIComponent(payload);
      const responses = await Promise.all([
        t.http().get(`/api/v1/resources?sport=${q}`),
        t.http().get(`/api/v1/resources/${q}`),
        t.http().get(`/api/v1/availability?sport=${q}&date=${q}`),
        t.http().get(`/api/v1/bookings/${q}`).set('Authorization', student),
        t.http().get(`/api/v1/admin/users?q=${q}&search=${q}`).set('Authorization', admin),
      ]);
      for (const res of responses) {
        expect(res.status).toBeLessThan(500);
        expect(JSON.stringify(res.body)).not.toMatch(/password_hash|syntax error|pg_|SELECT /i);
      }
      // A filter that matched everything would list all four sports' resources.
      expect([404, 422]).toContain(responses[0].status);
      expect([404, 422]).toContain(responses[1].status);
      expect(responses[3].status).toBe(404);
      expect(await userCount()).toBe(before);
    });
  });

  describe('Cross-site scripting', () => {
    it('a script in a name is stored and returned as JSON data, never as HTML', async () => {
      const email = `xss.${Date.now()}@example.edu`;
      const created = await t
        .http()
        .post('/api/v1/auth/register')
        .send({ full_name: XSS, email, password: 'parola-xss-1', role: 'student' })
        .expect(201);
      expect(created.headers['content-type']).toMatch(/^application\/json/);
      expect(created.body.user.full_name).toBe(XSS);

      const list = await t.http().get('/api/v1/admin/users').set('Authorization', admin).expect(200);
      expect(list.headers['content-type']).toMatch(/^application\/json/);
    });

    it('an upload that only claims to be an image is refused', async () => {
      const res = await t
        .http()
        .post('/api/v1/me/avatar')
        .set('Authorization', student)
        .attach('file', Buffer.from(`<svg onload="alert(1)">${XSS}</svg>`), {
          filename: 'photo.png',
          contentType: 'image/png',
        });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('IMAGE_INVALID');
    });
  });

  describe('Authentication and tokens', () => {
    it('protected routes need a token', async () => {
      for (const path of [
        '/api/v1/me',
        '/api/v1/me/bookings',
        '/api/v1/admin/users',
        '/api/v1/admin/settings',
      ]) {
        const res = await t.http().get(path);
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('UNAUTHENTICATED');
      }
    });

    it('forged, unsigned, tampered and expired tokens are refused', async () => {
      const now = Math.floor(Date.now() / 1000);
      const claims = { sub: U.admin.id, role: 'admin', typ: 'access', iat: now, exp: now + 600 };
      const [header, , signature] = student.slice('Bearer '.length).split('.');
      const tokens = {
        'wrong secret': forgeToken(claims, 'not-the-secret'),
        'alg none': forgeToken(claims, '', 'none'),
        'student token with the payload swapped for an admin one': `Bearer ${header}.${b64(claims)}.${signature}`,
        expired: forgeToken({ ...claims, iat: now - 7200, exp: now - 3600 }, 'e2e-access-secret'),
        'not a JWT': 'Bearer abc.def',
      };
      for (const [name, token] of Object.entries(tokens)) {
        const res = await t.http().get('/api/v1/admin/users').set('Authorization', token);
        expect([name, res.status]).toEqual([name, 401]);
      }
    });

    it('the refresh cookie is HttpOnly, SameSite=Strict and limited to the auth path', async () => {
      const login = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email: U.student.email, password: EXAMPLE_PASSWORD })
        .expect(200);
      const cookies = ([] as string[]).concat(login.headers['set-cookie'] ?? []);
      const refresh = cookies.find((c) => c.startsWith('refresh_token='));
      expect(refresh).toMatch(/HttpOnly/i);
      expect(refresh).toMatch(/SameSite=Strict/i);
      expect(refresh).toMatch(/Path=\/api\/v1\/auth/i);
      expect(JSON.stringify(login.body)).not.toMatch(/password|scrypt/i);
      const cookieValue = refresh!.split(';')[0].split('=')[1];
      expect(JSON.stringify(login.body)).not.toContain(cookieValue);

      // CSRF: a cross-site request carries no cookie, so refresh has nothing to authenticate it.
      const noCookie = await t.http().post('/api/v1/auth/refresh');
      expect(noCookie.status).toBe(401);
    });

    it('the development sign-in is not reachable outside development', async () => {
      await t.http().get('/api/v1/auth/dev/users').expect(404);
      await t.http().post('/api/v1/auth/dev/login').send({ user_id: U.admin.id }).expect(404);
    });
  });

  describe('Authorization', () => {
    it('members cannot use admin routes', async () => {
      for (const caller of [student, teacher]) {
        await t.http().get('/api/v1/admin/users').set('Authorization', caller).expect(403);
        await t.http().get('/api/v1/admin/bookings').set('Authorization', caller).expect(403);
        await t
          .http()
          .patch(`/api/v1/admin/users/${U.student.id}`)
          .set('Authorization', caller)
          .send({ role: 'admin' })
          .expect(403);
      }
    });

    it("another member's booking answers 404 for read, cancel and calendar", async () => {
      const start = nextWeekday(3).set({ hour: 10 }).toISO({ suppressMilliseconds: true })!;
      const booking = await t
        .http()
        .post('/api/v1/bookings')
        .set('Authorization', teacher)
        .send({ resource_id: EXAMPLE_RESOURCES.basketballCourt.id, start })
        .expect(201);
      const id = booking.body.id;
      await t.http().get(`/api/v1/bookings/${id}`).set('Authorization', student).expect(404);
      await t.http().get(`/api/v1/bookings/${id}/calendar.ics`).set('Authorization', student).expect(404);
      await t.http().delete(`/api/v1/bookings/${id}`).set('Authorization', student).expect(404);
      const mine = await t.http().get(`/api/v1/bookings/${id}`).set('Authorization', teacher).expect(200);
      expect(mine.body.status).toBe('active');
    });

    it('registration cannot choose a privileged role or extra fields', async () => {
      const res = await t
        .http()
        .post('/api/v1/auth/register')
        .send({
          full_name: 'Mallory',
          email: `mallory.${Date.now()}@example.edu`,
          password: 'parola-rea-1',
          role: 'admin',
          status: 'active',
        });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('Rate limiting', () => {
    it('repeated wrong passwords are cut off with 429 within six attempts', async () => {
      const statuses: number[] = [];
      let last: { status: number; body: { code?: string } } | undefined;
      for (let i = 0; i < 6 && last?.status !== 429; i++) {
        last = await t
          .http()
          .post('/api/v1/auth/login')
          .send({ email: U.admin.email, password: `guess-${i}` });
        statuses.push(last.status);
      }
      expect(statuses.every((s) => s === 401 || s === 429)).toBe(true);
      expect(last?.status).toBe(429);
      expect(last?.body.code).toBe('RATE_LIMITED');

      // The right password is refused too while the limit is active.
      const correct = await t
        .http()
        .post('/api/v1/auth/login')
        .send({ email: U.admin.email, password: EXAMPLE_PASSWORD });
      expect(correct.status).toBe(429);
    });
  });
});
