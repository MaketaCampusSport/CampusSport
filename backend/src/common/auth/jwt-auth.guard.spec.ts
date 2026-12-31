import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { TEST_JWT_SECRET, TEST_USERS } from '../../testing/test-app';
import { IGNORE_BEARER_KEY, IS_PUBLIC_KEY, ROLES_KEY } from './decorators';
import { bearerToken, JwtAuthGuard } from './jwt-auth.guard';

const jwt = new JwtService({ secret: TEST_JWT_SECRET });
const student = TEST_USERS.student;

function context(headers: Record<string, string>, meta: Record<string, unknown> = {}, type = 'http') {
  const req: { headers: Record<string, string>; user?: unknown } = { headers };
  const handler = () => undefined;
  Reflect.defineMetadata(IS_PUBLIC_KEY, meta[IS_PUBLIC_KEY], handler);
  Reflect.defineMetadata(IGNORE_BEARER_KEY, meta[IGNORE_BEARER_KEY], handler);
  Reflect.defineMetadata(ROLES_KEY, meta[ROLES_KEY], handler);
  const ctx = {
    getType: () => type,
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

function setup() {
  const users = { load: jest.fn(async (id: string) => (id === student.id ? student : null)) };
  return { guard: new JwtAuthGuard(new Reflector(), jwt, users), users };
}

const sign = (payload: object, secret = TEST_JWT_SECRET) =>
  jwt.signAsync(payload, { secret, expiresIn: 300 });

describe('bearerToken', () => {
  it.each([
    [{}, undefined],
    [{ authorization: 'Bearer abc' }, 'abc'],
    [{ authorization: 'bearer abc' }, 'abc'],
    [{ authorization: 'Basic abc' }, undefined],
    [{ authorization: 'Bearer' }, undefined],
    [{ authorization: 'Bearer ' }, undefined],
  ])('%j → %s', (headers, expected) => {
    expect(bearerToken({ headers } as never)).toBe(expected);
  });
});

describe('JwtAuthGuard', () => {
  it('a valid access token loads the caller onto the request', async () => {
    const { guard } = setup();
    const token = await sign({ sub: student.id, role: 'student', typ: 'access' });
    const { ctx, req } = context({ authorization: `Bearer ${token}` });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.user).toBe(student);
  });

  it('a refresh-typed token is not accepted as an access token', async () => {
    const { guard, users } = setup();
    const token = await sign({ sub: student.id, role: 'student', typ: 'refresh' });
    const { ctx } = context({ authorization: `Bearer ${token}` });
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(users.load).not.toHaveBeenCalled();
  });

  it('a token without a subject is rejected', async () => {
    const { guard } = setup();
    const token = await sign({ role: 'student', typ: 'access' });
    await expect(guard.canActivate(context({ authorization: `Bearer ${token}` }).ctx)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('a token signed with another secret is rejected', async () => {
    const { guard } = setup();
    const token = await sign({ sub: student.id, role: 'student', typ: 'access' }, 'not-the-secret');
    await expect(guard.canActivate(context({ authorization: `Bearer ${token}` }).ctx)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('a token for a deleted user is rejected', async () => {
    const { guard } = setup();
    const token = await sign({ sub: '00000000-0000-4000-8000-000000000000', role: 'student', typ: 'access' });
    await expect(guard.canActivate(context({ authorization: `Bearer ${token}` }).ctx)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('a public route passes without a token, but not with an expired one: the client must renew it', async () => {
    const { guard } = setup();
    await expect(guard.canActivate(context({}, { [IS_PUBLIC_KEY]: true }).ctx)).resolves.toBe(true);
    const claims = { sub: student.id, role: 'student', typ: 'access' };
    const expired = await jwt.signAsync(claims, { expiresIn: -10 });
    const { ctx } = context({ authorization: `Bearer ${expired}` }, { [IS_PUBLIC_KEY]: true });
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('a sign-in route ignores a bad token', async () => {
    const { guard } = setup();
    const meta = { [IS_PUBLIC_KEY]: true, [IGNORE_BEARER_KEY]: true };
    const bad = context({ authorization: 'Bearer garbage' }, meta);
    await expect(guard.canActivate(bad.ctx)).resolves.toBe(true);
    expect(bad.req.user).toBeUndefined();
  });

  it('a database error is not taken for a bad token', async () => {
    const { guard, users } = setup();
    users.load.mockRejectedValueOnce(new Error('connection lost'));
    const token = await sign({ sub: student.id, role: 'student', typ: 'access' });
    const { ctx } = context({ authorization: `Bearer ${token}` });
    await expect(guard.canActivate(ctx)).rejects.toThrow('connection lost');
  });

  it('a public route still identifies a signed-in caller', async () => {
    const { guard } = setup();
    const token = await sign({ sub: student.id, role: 'student', typ: 'access' });
    const { ctx, req } = context({ authorization: `Bearer ${token}` }, { [IS_PUBLIC_KEY]: true });
    await guard.canActivate(ctx);
    expect(req.user).toBe(student);
  });

  it('a role the caller does not have is FORBIDDEN', async () => {
    const { guard } = setup();
    const token = await sign({ sub: student.id, role: 'student', typ: 'access' });
    const { ctx } = context({ authorization: `Bearer ${token}` }, { [ROLES_KEY]: ['admin'] });
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('non-HTTP contexts are not guarded', async () => {
    const { guard } = setup();
    await expect(guard.canActivate(context({}, {}, 'rpc').ctx)).resolves.toBe(true);
  });
});
