import { delay, http, HttpResponse } from 'msw';
import { API_BASE, MOCK_LATENCY } from '@/api/config';
import type { PasswordForgot, PasswordLogin, PasswordRegistration, PasswordReset, RegistrationVerify, User } from '@/api/generated';
import { accountTypeFor } from '@/features/auth/emailRole';
import { imageInvalid, readAvatar, setAvatar } from './avatars';
import { currentUser, MOCK_PASSWORD, MOCK_USERS, sessionFor, setCurrentUser } from './session';

const url = (p: string) => `${API_BASE}${p}`;
/** Codul „primit pe email” în demo. */
const DEMO_CODE = '123456';
/** Înregistrările care așteaptă codul. */
const pendingRegistrations = new Map<string, PasswordRegistration>();
/** Parolele uitate care așteaptă codul: `reset_id` → contul, sau `null` pentru o adresă fără cont. */
const pendingResets = new Map<string, string | null>();

/** Parolele conturilor create în demo; conturile demo predefinite folosesc MOCK_PASSWORD. */
const registeredPasswords = new Map<string, string>();
const passwordOf = (userId: string) => registeredPasswords.get(userId) ?? MOCK_PASSWORD;

async function lag(): Promise<void> {
  if (MOCK_LATENCY > 0) await delay(MOCK_LATENCY * (0.6 + Math.random() * 0.8));
}

export function apiError(status: number, code: string, ro: string, en: string) {
  return HttpResponse.json({ code, message_ro: ro, message_en: en }, { status });
}

export const unauthenticated = () =>
  apiError(401, 'UNAUTHENTICATED', 'Autentifică-te pentru a continua.', 'Sign in to continue.');

const invalidCredentials = () =>
  apiError(401, 'INVALID_CREDENTIALS', 'Emailul sau parola nu sunt corecte.', 'The email or password is not correct.');
const otpInvalid = () => apiError(401, 'OTP_INVALID', 'Cod incorect sau expirat.', 'Wrong or expired code.');

/** Autentificare (contractul din assets/livrabil05/openapi.yaml + rutele de dezvoltare /auth/dev/*). */
export const authHandlers = [
  http.get(url('/me'), async () => {
    await lag();
    const user = currentUser();
    return user ? HttpResponse.json(user) : unauthenticated();
  }),
  http.post(url('/me/avatar'), async ({ request }) => {
    await lag();
    const user = currentUser();
    if (!user) return unauthenticated();
    const image = await readAvatar(request);
    if (!image) return imageInvalid();
    setAvatar(user, image);
    return HttpResponse.json(user);
  }),
  http.delete(url('/me/avatar'), async () => {
    await lag();
    const user = currentUser();
    if (!user) return unauthenticated();
    setAvatar(user, null);
    return HttpResponse.json(user);
  }),
  http.post(url('/auth/refresh'), async () => {
    const user = currentUser();
    if (!user) return unauthenticated();
    setCurrentUser(user);
    return HttpResponse.json(sessionFor(user));
  }),
  http.post(url('/auth/logout'), async () => {
    setCurrentUser(null);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(url('/auth/login'), async ({ request }) => {
    await lag();
    const { email, password } = (await request.json()) as PasswordLogin;
    const user = MOCK_USERS.find((u) => u.email === email.trim().toLowerCase());
    if (!user || passwordOf(user.id) !== password) return invalidCredentials();
    setCurrentUser(user);
    return HttpResponse.json(sessionFor(user));
  }),
  http.post(url('/auth/register'), async ({ request }) => {
    await lag();
    const body = (await request.json()) as PasswordRegistration;
    const email = body.email.trim().toLowerCase();
    if (MOCK_USERS.some((u) => u.email === email)) {
      return apiError(409, 'EMAIL_ALREADY_USED', 'Există deja un cont cu acest email.', 'An account with this email already exists.');
    }
    const role = accountTypeFor(email);
    if (body.password.length < 8 || !role || 'role' in body || (role === 'external' && !body.phone)) {
      return apiError(422, 'VALIDATION_FAILED', 'Datele nu sunt valide.', 'The data is not valid.');
    }
    const registrationId = crypto.randomUUID();
    pendingRegistrations.set(registrationId, { ...body, email });
    return HttpResponse.json({ registration_id: registrationId, expires_in: 600 }, { status: 202 });
  }),
  http.post(url('/auth/register/verify'), async ({ request }) => {
    await lag();
    const { registration_id, code } = (await request.json()) as RegistrationVerify;
    const body = pendingRegistrations.get(registration_id);
    if (!body || code !== DEMO_CODE) return otpInvalid();
    pendingRegistrations.delete(registration_id);
    const user: User = {
      id: `u-registered-${MOCK_USERS.length + 1}`,
      full_name: body.full_name.trim(),
      email: body.email,
      phone: body.phone ?? null,
      role: accountTypeFor(body.email)!,
      status: 'active',
    };
    MOCK_USERS.push(user);
    registeredPasswords.set(user.id, body.password);
    setCurrentUser(user);
    return HttpResponse.json(sessionFor(user), { status: 201 });
  }),
  http.post(url('/auth/password/forgot'), async ({ request }) => {
    await lag();
    const { email } = (await request.json()) as PasswordForgot;
    const resetId = crypto.randomUUID();
    pendingResets.set(resetId, MOCK_USERS.find((u) => u.email === email.trim().toLowerCase())?.id ?? null);
    return HttpResponse.json({ reset_id: resetId, expires_in: 600 }, { status: 202 });
  }),
  http.post(url('/auth/password/reset'), async ({ request }) => {
    await lag();
    const { reset_id, code, password } = (await request.json()) as PasswordReset;
    if (password.length < 8) return apiError(422, 'VALIDATION_FAILED', 'Datele nu sunt valide.', 'The data is not valid.');
    const user = MOCK_USERS.find((u) => u.id === pendingResets.get(reset_id));
    if (!user || code !== DEMO_CODE) return otpInvalid();
    pendingResets.delete(reset_id);
    registeredPasswords.set(user.id, password);
    setCurrentUser(user);
    return HttpResponse.json(sessionFor(user));
  }),
  // DEZACTIVAT (autentificare cu email și parolă): 2FA pentru administratori și OTP pentru externi.
  // http.post(url('/auth/2fa/verify'), async ({ request }) => {
  //   await lag();
  //   const { code } = (await request.json()) as { challenge_id: string; code: string };
  //   if (code !== DEMO_CODE) return otpInvalid();
  //   const admin = MOCK_USERS.find((u) => u.role === 'admin')!;
  //   setCurrentUser(admin);
  //   return HttpResponse.json(sessionFor(admin));
  // }),
  // http.post(url('/auth/external/register'), async () => {
  //   await lag();
  //   return HttpResponse.json({ expires_in: 600 }, { status: 202 });
  // }),
  // http.post(url('/auth/external/login'), async () => {
  //   await lag();
  //   return HttpResponse.json({ expires_in: 600 }, { status: 202 });
  // }),
  // http.post(url('/auth/external/verify'), async ({ request }) => {
  //   await lag();
  //   const body = (await request.json()) as { email: string; email_code: string; phone_code?: string };
  //   if (body.email_code !== DEMO_CODE || (body.phone_code !== undefined && body.phone_code !== DEMO_CODE)) {
  //     return otpInvalid();
  //   }
  //   const external = MOCK_USERS.find((u) => u.role === 'external')!;
  //   const user = { ...external, email: body.email.trim().toLowerCase() };
  //   setCurrentUser(external);
  //   return HttpResponse.json(sessionFor(user));
  // }),
  http.get(url('/auth/dev/users'), async () =>
    HttpResponse.json(MOCK_USERS.map((u) => ({ email: u.email, full_name: u.full_name, role: u.role }))),
  ),
  http.post(url('/auth/dev/login'), async ({ request }) => {
    await lag();
    const { email } = (await request.json()) as { email: string };
    const user = MOCK_USERS.find((u) => u.email === email);
    if (!user) return apiError(404, 'NOT_FOUND', 'Nu există.', 'Not found.');
    setCurrentUser(user);
    return HttpResponse.json(sessionFor(user));
  }),
];
