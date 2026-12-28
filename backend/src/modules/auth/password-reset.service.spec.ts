import { MemoryKvStore } from '../../common/kv/kv-store';
import { userEntity } from '../../testing/fixtures';
import { EMAIL_CODE_MAX_ATTEMPTS, EMAIL_CODE_MAX_EMAILS, EMAIL_CODE_TTL_SECONDS } from './email-codes';
import { PasswordResetService } from './password-reset.service';

// scrypt is slow and not what these tests are about.
jest.mock('./password', () => ({ hashPassword: jest.fn(async (p: string) => `hashed:${p}`) }));

const USER = userEntity('admin');
const PASSWORD = 'parola-noua';

function setup() {
  let now = Date.parse('2026-12-28T10:00:00Z');
  const users = {
    findByEmail: jest.fn(async (email: string) => (email === USER.email ? USER : null)),
    resetPassword: jest.fn().mockResolvedValue(undefined),
  };
  const sessions = { revokeAll: jest.fn().mockResolvedValue(undefined) };
  const mail = { send: jest.fn().mockResolvedValue(undefined) };
  const kv = new MemoryKvStore(() => now);
  const service = new PasswordResetService(users as never, sessions as never, mail as never, kv);
  const code = () => /\b\d{6}\b/.exec(mail.send.mock.calls.at(-1)[0].text)![0];
  const wrong = () => (code() === '000000' ? '000001' : '000000');
  return { service, users, sessions, mail, code, wrong, advance: (s: number) => (now += s * 1000) };
}
const INVALID = { code: 'OTP_INVALID' };

describe('PasswordResetService', () => {
  it('emails a code, then changes the password once and signs the account out everywhere', async () => {
    const { service, users, sessions, mail, code } = setup();
    const { reset_id, expires_in } = await service.start({ email: USER.email });
    expect(expires_in).toBe(EMAIL_CODE_TTL_SECONDS);
    expect(mail.send).toHaveBeenCalledWith(expect.objectContaining({ to: USER.email }));
    expect(users.resetPassword).not.toHaveBeenCalled();

    const dto = { reset_id, code: code(), password: PASSWORD };
    await expect(service.reset(dto)).resolves.toBe(USER);
    expect(users.resetPassword).toHaveBeenCalledWith(USER.id, `hashed:${PASSWORD}`);
    expect(sessions.revokeAll).toHaveBeenCalledWith(USER.id);
    await expect(service.reset(dto)).rejects.toMatchObject(INVALID);
    expect(users.resetPassword).toHaveBeenCalledTimes(1);
  });

  it('answers the same for an unknown address, without an email', async () => {
    const { service, users, mail } = setup();
    const started = await service.start({ email: 'nimeni@usm.ro' });
    expect(started).toEqual({ reset_id: expect.any(String), expires_in: EMAIL_CODE_TTL_SECONDS });
    expect(mail.send).not.toHaveBeenCalled();
    await expect(
      service.reset({ reset_id: started.reset_id, code: '123456', password: PASSWORD }),
    ).rejects.toMatchObject(INVALID);
    expect(users.resetPassword).not.toHaveBeenCalled();
  });

  it('does not wait for the mail server and hides its errors', async () => {
    const slow = setup();
    slow.mail.send.mockReturnValue(new Promise(() => {}));
    await expect(slow.service.start({ email: USER.email })).resolves.toBeDefined();
    const broken = setup();
    broken.mail.send.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(broken.service.start({ email: USER.email })).resolves.toBeDefined();
  });

  it(`a wrong code can be corrected, but not after ${EMAIL_CODE_MAX_ATTEMPTS} tries`, async () => {
    const { service, users, code, wrong } = setup();
    const first = await service.start({ email: USER.email });
    await expect(
      service.reset({ reset_id: first.reset_id, code: wrong(), password: PASSWORD }),
    ).rejects.toMatchObject(INVALID);
    await service.reset({ reset_id: first.reset_id, code: code(), password: PASSWORD });

    const { reset_id } = await service.start({ email: USER.email });
    for (let i = 0; i < EMAIL_CODE_MAX_ATTEMPTS; i++) {
      await expect(service.reset({ reset_id, code: wrong(), password: PASSWORD })).rejects.toMatchObject(
        INVALID,
      );
    }
    await expect(service.reset({ reset_id, code: code(), password: PASSWORD })).rejects.toMatchObject(
      INVALID,
    );
    expect(users.resetPassword).toHaveBeenCalledTimes(1);
  });

  it('the code expires after 10 minutes', async () => {
    const { service, code, advance } = setup();
    const { reset_id } = await service.start({ email: USER.email });
    advance(EMAIL_CODE_TTL_SECONDS + 1);
    await expect(service.reset({ reset_id, code: code(), password: PASSWORD })).rejects.toMatchObject(
      INVALID,
    );
  });

  it('the code is useless once the address belongs to another account or to none', async () => {
    for (const later of [null, userEntity('teacher')]) {
      const { service, users, code } = setup();
      const { reset_id } = await service.start({ email: USER.email });
      users.findByEmail.mockResolvedValue(later);
      await expect(service.reset({ reset_id, code: code(), password: PASSWORD })).rejects.toMatchObject(
        INVALID,
      );
      expect(users.resetPassword).not.toHaveBeenCalled();
    }
  });

  it(`limits known and unknown addresses alike: ${EMAIL_CODE_MAX_EMAILS} codes in 10 minutes`, async () => {
    for (const email of [USER.email, 'nimeni@usm.ro']) {
      const { service, advance } = setup();
      for (let i = 0; i < EMAIL_CODE_MAX_EMAILS; i++) await service.start({ email });
      await expect(service.start({ email })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
      advance(EMAIL_CODE_TTL_SECONDS + 1);
      await expect(service.start({ email })).resolves.toBeDefined();
    }
  });
});
