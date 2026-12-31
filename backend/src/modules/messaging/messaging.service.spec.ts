import { Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { TEST_CONFIG } from '../../testing/test-app';
import { isTemporaryMailError, MailService } from './messaging.service';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));

const GMAIL = {
  host: 'smtp.gmail.com',
  port: 587,
  user: 'app@gmail.com',
  password: 'secret',
  from: 'App <app@gmail.com>',
};
const MAILPIT = { host: 'mailpit', port: 1025, user: '', password: '', from: 'App <no-reply@app.example>' };
const MESSAGE = { to: 'ana@student.usv.ro', subject: 'S', text: 'T' };

describe('MailService', () => {
  const transport = { sendMail: jest.fn(), verify: jest.fn() };
  const service = (mail: typeof GMAIL) => new MailService({ ...TEST_CONFIG, mail });
  const options = () => jest.mocked(createTransport).mock.calls[0][0];

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(createTransport).mockReturnValue(transport as never);
    transport.sendMail.mockResolvedValue({});
  });

  it('signs in to a real server and refuses an unencrypted connection', async () => {
    await service(GMAIL).send(MESSAGE);
    expect(options()).toMatchObject({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'app@gmail.com', pass: 'secret' },
    });
    expect(transport.sendMail).toHaveBeenCalledWith({ from: GMAIL.from, ...MESSAGE });
  });

  it('uses TLS from the first byte on port 465', () => {
    service({ ...GMAIL, port: 465 });
    expect(options()).toMatchObject({ secure: true, requireTLS: false });
  });

  it('talks to Mailpit without sign-in, for any address', async () => {
    const mail = service(MAILPIT);
    mail.onApplicationBootstrap();
    await mail.send({ ...MESSAGE, to: 'ion@student.example.edu' });
    expect(options()).not.toHaveProperty('auth');
    expect(transport.verify).not.toHaveBeenCalled();
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
  });

  it.each(['ion@student.example.edu', 'x@univ.example', 'y@campus.test'])(
    'never sends the example address %s through a real server',
    async (to) => {
      await expect(service(GMAIL).send({ ...MESSAGE, to })).rejects.toThrow('example address');
      expect(transport.sendMail).not.toHaveBeenCalled();
    },
  );

  it('reports wrong credentials at startup without the password and keeps running', async () => {
    transport.verify.mockRejectedValue(new Error('Invalid login: 535'));
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    service(GMAIL).onApplicationBootstrap();
    await new Promise(setImmediate);
    expect(error).toHaveBeenCalledWith('Cannot sign in to smtp.gmail.com:587: Invalid login: 535');
    error.mockRestore();
  });

  it.each([
    ['no connection', { code: 'ECONNREFUSED' }, true],
    ['try later', { code: 'EENVELOPE', responseCode: 451 }, true],
    ['refused password', { code: 'EAUTH', responseCode: 535 }, true],
    ['unknown recipient', { code: 'EENVELOPE', responseCode: 550 }, false],
  ])('%s: worth another try? %j -> %s', (_name, props, expected) => {
    expect(isTemporaryMailError(Object.assign(new Error('x'), props))).toBe(expected);
  });

  it('an example address is never tried again', async () => {
    const err = await service(GMAIL)
      .send({ ...MESSAGE, to: 'ion@student.example.edu' })
      .catch((e: unknown) => e);
    expect(isTemporaryMailError(err)).toBe(false);
  });
});
