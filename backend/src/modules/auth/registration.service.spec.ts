import { MemoryKvStore } from '../../common/kv/kv-store';
import { userEntity } from '../../testing/fixtures';
import { TEST_CONFIG } from '../../testing/test-app';
import { EMAIL_CODE_MAX_ATTEMPTS, EMAIL_CODE_MAX_EMAILS, EMAIL_CODE_TTL_SECONDS } from './email-codes';
import { RegistrationService } from './registration.service';

// scrypt is slow and not what these tests are about.
jest.mock('./password', () => ({ hashPassword: jest.fn(async (p: string) => `hashed:${p}`) }));

const DTO = { full_name: 'Maria Ionescu', email: 'maria@usm.ro', password: 'parola123' };

function setup(env: 'test' | 'production' = 'test') {
  let now = Date.parse('2026-12-23T10:00:00Z');
  const users = {
    findByEmail: jest.fn().mockResolvedValue(null),
    createWithPassword: jest.fn().mockResolvedValue(userEntity('teacher')),
  };
  const mail = { send: jest.fn().mockResolvedValue(undefined) };
  const service = new RegistrationService(users as never, mail as never, new MemoryKvStore(() => now), {
    ...TEST_CONFIG,
    env,
  });
  /** The code in the last email. */
  const code = () => /\b\d{6}\b/.exec(mail.send.mock.calls.at(-1)[0].text)![0];
  const wrong = () => (code() === '000000' ? '000001' : '000000');
  return { service, users, mail, code, wrong, advance: (s: number) => (now += s * 1000) };
}

describe('RegistrationService', () => {
  it('emails a code and creates the account only after it is confirmed', async () => {
    const { service, users, mail, code } = setup();
    const started = await service.start(DTO);
    expect(started).toEqual({ registration_id: expect.any(String), expires_in: EMAIL_CODE_TTL_SECONDS });
    expect(mail.send).toHaveBeenCalledWith(expect.objectContaining({ to: 'maria@usm.ro' }));
    expect(users.createWithPassword).not.toHaveBeenCalled();

    await service.verify({ registration_id: started.registration_id, code: code() });
    expect(users.createWithPassword).toHaveBeenCalledWith({
      fullName: 'Maria Ionescu',
      email: 'maria@usm.ro',
      phone: null,
      passwordHash: 'hashed:parola123',
      role: 'teacher',
    });
  });

  it.each([
    ['ion@student.usv.ro', undefined, 'student'],
    ['ana@gmail.com', '+40740000001', 'external'],
  ])('%s gets the role of its domain', async (email, phone, role) => {
    const { service, users, code } = setup();
    const { registration_id } = await service.start({ ...DTO, email, phone });
    await service.verify({ registration_id, code: code() });
    expect(users.createWithPassword).toHaveBeenCalledWith(
      expect.objectContaining({ email, role, phone: phone ?? null }),
    );
  });

  it('sends nothing for a used email or an external without a phone', async () => {
    const { service, users, mail } = setup();
    await expect(service.start({ ...DTO, email: 'ana@gmail.com' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    users.findByEmail.mockResolvedValue(userEntity('teacher'));
    await expect(service.start(DTO)).rejects.toMatchObject({ code: 'EMAIL_ALREADY_USED' });
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('a wrong code can be corrected, a used one cannot be reused', async () => {
    const { service, users, code, wrong } = setup();
    const { registration_id } = await service.start(DTO);
    await expect(service.verify({ registration_id, code: wrong() })).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
    await service.verify({ registration_id, code: code() });
    await expect(service.verify({ registration_id, code: code() })).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
    expect(users.createWithPassword).toHaveBeenCalledTimes(1);
  });

  it(`discards the code after ${EMAIL_CODE_MAX_ATTEMPTS} wrong tries`, async () => {
    const { service, users, code, wrong } = setup();
    const { registration_id } = await service.start(DTO);
    for (let i = 0; i < EMAIL_CODE_MAX_ATTEMPTS; i++) {
      await expect(service.verify({ registration_id, code: wrong() })).rejects.toMatchObject({
        code: 'OTP_INVALID',
      });
    }
    await expect(service.verify({ registration_id, code: code() })).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
    expect(users.createWithPassword).not.toHaveBeenCalled();
  });

  it('the code expires after 10 minutes', async () => {
    const { service, code, advance } = setup();
    const { registration_id } = await service.start(DTO);
    advance(EMAIL_CODE_TTL_SECONDS + 1);
    await expect(service.verify({ registration_id, code: code() })).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
  });

  it("a code asked for by someone else does not confirm this person's registration", async () => {
    const { service, users, code } = setup();
    const mine = await service.start(DTO);
    const mineCode = code();
    await service.start({ ...DTO, password: 'parola-atacator' });
    if (code() !== mineCode) {
      await expect(
        service.verify({ registration_id: mine.registration_id, code: code() }),
      ).rejects.toMatchObject({ code: 'OTP_INVALID' });
    }
    await service.verify({ registration_id: mine.registration_id, code: mineCode });
    expect(users.createWithPassword).toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: 'hashed:parola123' }),
    );
  });

  it(`sends at most ${EMAIL_CODE_MAX_EMAILS} codes to one address in 10 minutes`, async () => {
    const { service, mail, advance } = setup();
    for (let i = 0; i < EMAIL_CODE_MAX_EMAILS; i++) await service.start(DTO);
    await expect(service.start(DTO)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(mail.send).toHaveBeenCalledTimes(EMAIL_CODE_MAX_EMAILS);
    advance(EMAIL_CODE_TTL_SECONDS + 1);
    await expect(service.start(DTO)).resolves.toBeDefined();
  });

  it('an SMTP failure is an error in production only', async () => {
    const dev = setup();
    dev.mail.send.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(dev.service.start(DTO)).resolves.toBeDefined();
    const prod = setup('production');
    prod.mail.send.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(prod.service.start(DTO)).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});
